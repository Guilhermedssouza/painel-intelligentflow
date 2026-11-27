// Administração da plataforma (só para quem está em platform_admins).
//   GET  /admin/contas             → contas, planos atribuíveis e quem é administrador
//   POST /admin/contas             → cria a conta de outra pessoa: { email, senha, nome?, plano }
//   POST /admin/contas/:id/plano   → troca o plano de uma conta: { plano }
//   POST /admin/contas/:id/suspensao → suspende ou reativa: { suspender, motivo? }
//   POST /admin/contas/:id/excluir → apaga a conta, o login e a instância do WhatsApp na Evolution (irreversível): { confirmacao: <e-mail da conta> }
// Defesas: (1) o middleware confere platform_admins ANTES de qualquer rota; (2) a senha nunca é devolvida, logada nem gravada
// no admin_log; (3) o plano Dono não pode ser atribuído; (4) conta de administrador não muda de plano, não é suspensa
// nem excluída por aqui.

import {
  bonusVencidoSemVoltar,
  calcularAlertas,
  camposAlterados,
  confirmaExclusao,
  diaBrasiliaDe,
  ehFiltroCliente,
  ehOrdemCliente,
  ehPlanoAtribuivel,
  estadoBonus,
  filtrarClientes,
  ordenarClientes,
  planoEfetivo,
  planoPago,
  situacaoAssinatura,
  type LinhaCliente,
  validarConcessaoBonus,
  validarFicha,
  validarNovoUsuario,
  validarSuspensao,
} from '@intelligentflow/core';
import { Hono } from 'hono';
import type { ComConta } from '../conta';
import { contaDoUsuario, type Db } from '../db';
import type { ApiEvolution } from '../whatsapp/evolution';
import type { AdminAuth } from './auth';
import {
  concederBonus,
  contaPorId,
  contasDaPlataforma,
  excluirConta,
  ehAdminDaPlataforma,
  idsDeAdmins,
  instanciaWhatsappDaConta,
  LIMITE_CONTAS,
  membrosDaConta,
  membrosDaPlataforma,
  planosAtribuiveis,
  registrarLog,
  suspenderConta,
  trocarPlano,
} from './db';
import { fichaDaConta, fichasDaPlataforma, historicoDaConta, salvarFicha, usoDasContas } from './clientes';
import { apagarInstanciaDaConta, avisoDaInstancia } from './instancia';
import { log } from '../log';
import { MENSAGEM_MFA_NECESSARIO } from '../sessao';
import { rotasAdminLicencas } from './licencas';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function rotasAdmin(deps: { db: Db; admin?: AdminAuth; exigeAal2?: boolean; evolution?: ApiEvolution; agora?: () => number; chaveLicenca?: string }): Hono<ComConta> {
  const app = new Hono<ComConta>();
  const agora = deps.agora ?? Date.now;

  // Primeiro de tudo: quem não é administrador não chega em nenhuma rota /admin.
  app.use('/admin/*', async (c, next) => {
    if (!(await ehAdminDaPlataforma(deps.db, c.get('userId')))) {
      return c.json({ ok: false, erro: 'Você não tem permissão para acessar esta área.' }, 403);
    }
    // ADMIN_EXIGE_AAL2: depois de provar que é administrador (quem não é continua com o 403 de sempre, sem pista do MFA).
    // O aal vem do mesmo token que o exigirConta validou com getUser (sessao.ts).
    if (deps.exigeAal2 && c.get('aal') !== 'aal2') {
      return c.json({ ok: false, erro: MENSAGEM_MFA_NECESSARIO, mfa_necessario: true }, 403);
    }
    if (!deps.admin) return c.json({ ok: false, erro: 'A administração não está configurada no worker.' }, 503);
    await next();
  });

  /**
   * Lista de clientes. Sem parâmetros devolve todas (como antes, com os campos novos). Parâmetros opcionais:
   *   busca=…   nome, e-mail de login, nome da ficha, e-mail de contato, WhatsApp
   *   plano=…   id do plano que vale agora
   *   filtro=   vencendo_7d | suspensas | em_bonus | bloqueadas
   *   ordem=    vencimento | criada_em | ultimo_acesso
   * Desempenho: contas, membros, administradores, planos, fichas, uso (uma função SQL) e usuários do Auth são lidos UMA vez
   * cada; nada é consultado por linha. Os alertas valem para TODAS as contas, não só as filtradas.
   */
  app.get('/admin/contas', async (c) => {
    const admin = deps.admin!;
    const [contas, membros, admins, planos, usuarios] = await Promise.all([
      contasDaPlataforma(deps.db),
      membrosDaPlataforma(deps.db),
      idsDeAdmins(deps.db),
      planosAtribuiveis(deps.db),
      admin.usuarios(),
    ]);
    // Ficha e uso vêm da migration 0033: se ela ainda não foi aplicada, a lista continua funcionando, sem esses campos.
    let fichas = new Map<string, Awaited<ReturnType<typeof fichaDaConta>>>();
    let uso: Awaited<ReturnType<typeof usoDasContas>> | null = null;
    let aviso: string | undefined;
    try {
      [fichas, uso] = await Promise.all([fichasDaPlataforma(deps.db), usoDasContas(deps.db, agora())]);
    } catch (e) {
      log.erro(`[admin] ficha e uso das contas indisponíveis: ${(e as Error).message}`);
      aviso = 'Ficha e uso das contas indisponíveis agora. A migration 0033 foi aplicada?';
    }
    const porUsuario = new Map(usuarios.map((u) => [u.id, u]));
    const nomePlano = new Map(planos.map((p) => [p.id, p.name]));
    const hoje = diaBrasiliaDe(agora());
    const linhas = contas.map((conta) => {
      const doGrupo = membros.filter((m) => m.account_id === conta.id);
      const dono = doGrupo.find((m) => m.role === 'owner') ?? doGrupo[0];
      const u = dono ? porUsuario.get(dono.user_id) : undefined;
      const bonusConta = { planId: conta.plan_id, paidPlanId: conta.paid_plan_id ?? null, bonusEndsOn: conta.bonus_ends_on ?? null, bonusUsedAt: conta.bonus_used_at ?? null };
      const efetivo = planoEfetivo(bonusConta, hoje) ?? conta.plan_id;
      const pago = planoPago(bonusConta, hoje) ?? conta.plan_id;
      const nomeDe = (id: string) => nomePlano.get(id) ?? (id === 'owner' ? 'Dono' : id);
      const estBonus = estadoBonus(bonusConta, hoje);
      const ficha = fichas.get(conta.id) ?? null;
      return {
        id: conta.id,
        nome: conta.name,
        email: u?.email ?? null,
        // O plano que vale AGORA (no bônus, o do bônus; depois do último dia, o pago, mesmo que o job não tenha rodado).
        plano: efetivo,
        plano_nome: nomeDe(efetivo),
        plano_pago: pago,
        plano_pago_nome: nomeDe(pago),
        bonus: estBonus === 'nenhum' ? null : { estado: estBonus, plano: conta.plan_id, plano_nome: nomeDe(conta.plan_id), ate: conta.bonus_ends_on ?? null, sem_voltar: bonusVencidoSemVoltar(bonusConta, agora()) },
        bonus_usado: !!conta.bonus_used_at,
        criada_em: conta.created_at,
        ultimo_login: u?.ultimoLogin ?? null,
        // Conta de administrador: o painel não oferece troca de plano, suspensão nem exclusão nela.
        administrador: doGrupo.some((m) => admins.has(m.user_id)),
        vencimento: conta.plan_expires_on ?? null,
        assinatura: (({ estado, diasRestantes, semPrazo }) => ({ estado, dias_restantes: diasRestantes, sem_prazo: semPrazo }))(situacaoAssinatura({ planId: efetivo, vencimento: conta.plan_expires_on }, agora())),
        suspensa: !!conta.suspended_at,
        suspensa_em: conta.suspended_at ?? null,
        motivo_suspensao: conta.suspended_reason ?? null,
        // A lista leva a ficha SEM as observações (podem ser longas); o detalhe da conta leva tudo.
        ficha: ficha ? { ...ficha, notas: null } : null,
        ficha_tem_notas: !!ficha?.notas,
        uso: uso ? (uso.get(conta.id) ?? { grupos: 0, disparos_30d: 0, whatsapp_conectado: false }) : null,
      };
    });
    const todas = linhas as LinhaCliente[];
    const alertas = calcularAlertas(todas, agora());
    const q = c.req.query();
    const filtro = ehFiltroCliente(q.filtro) ? q.filtro : null;
    let saida = filtrarClientes(linhas as LinhaCliente[], { busca: q.busca ?? '', plano: q.plano || null, filtro }, hoje) as typeof linhas;
    if (ehOrdemCliente(q.ordem)) saida = ordenarClientes(saida as LinhaCliente[], q.ordem) as typeof linhas;
    return c.json({ ok: true, contas: saida, planos, alertas, total: linhas.length, truncado: contas.length >= LIMITE_CONTAS, ...(aviso ? { aviso } : {}) });
  });

  /** Uma conta: a lista mais a ficha completa (com observações) e o histórico do log de administração. */
  app.get('/admin/contas/:id', async (c) => {
    const contaId = c.req.param('id');
    if (!UUID.test(contaId)) return c.json({ ok: false, erro: 'Conta inválida.' }, 400);
    if (!(await contaPorId(deps.db, contaId))) return c.json({ ok: false, erro: 'Conta não encontrada.' }, 404);
    const [ficha, historico, uso] = await Promise.all([fichaDaConta(deps.db, contaId), historicoDaConta(deps.db, contaId), usoDasContas(deps.db, agora())]);
    return c.json({ ok: true, ficha, historico, uso: uso.get(contaId) ?? { grupos: 0, disparos_30d: 0, whatsapp_conectado: false } });
  });

  /** Salva a ficha. Dado pessoal: o log registra só os NOMES dos campos que mudaram. */
  app.post('/admin/contas/:id/ficha', async (c) => {
    const contaId = c.req.param('id');
    if (!UUID.test(contaId)) return c.json({ ok: false, erro: 'Conta inválida.' }, 400);
    if (!(await contaPorId(deps.db, contaId))) return c.json({ ok: false, erro: 'Conta não encontrada.' }, 404);
    const v = validarFicha(await c.req.json().catch(() => null));
    if (!v.ok) return c.json({ ok: false, erro: v.erro }, 400);
    const antes = await fichaDaConta(deps.db, contaId);
    const mudou = camposAlterados(antes, v.valor);
    await salvarFicha(deps.db, contaId, v.valor, c.get('userId'), new Date(agora()).toISOString());
    if (mudou.length > 0) {
      await registrarLog(deps.db, { ator: c.get('userId'), acao: 'editar_ficha', contaId, usuarioId: null, detalhe: { campos: mudou } }).catch((e: Error) => log.erro(`[admin] não gravei o log de editar_ficha: ${e.message}`));
    }
    return c.json({ ok: true, ficha: v.valor });
  });

  app.post('/admin/contas', async (c) => {
    const admin = deps.admin!;
    const corpo = await c.req.json().catch(() => null);
    const v = validarNovoUsuario(corpo);
    if (!v.ok) return c.json({ ok: false, erro: v.erro }, 400);
    const { email, senha, nome, plano } = v.valor;

    // O plano precisa existir e estar ativo no banco (a lista do core é só o teto do que se pode atribuir).
    if (!(await planosAtribuiveis(deps.db)).some((p) => p.id === plano)) return c.json({ ok: false, erro: 'Plano inválido.' }, 400);

    const criado = await admin.criarUsuario({ email, senha, nome });
    if (!criado.ok) {
      if (criado.codigo === 'ja_existe') return c.json({ ok: false, erro: 'Já existe um usuário com este e-mail.' }, 409);
      if (criado.codigo === 'senha_fraca') return c.json({ ok: false, erro: 'O Supabase recusou esta senha por ser fraca. Use outra, maior e mais variada.' }, 400);
      return c.json({ ok: false, erro: 'O Supabase não conseguiu criar o usuário agora. Tente de novo em instantes.' }, 502);
    }

    // O gatilho do banco (handle_new_user) já criou a conta no plano de teste; agora aplica o plano escolhido.
    const contaId = await contaDoUsuario(deps.db, criado.id);
    if (!contaId) {
      await registrarLog(deps.db, { ator: c.get('userId'), acao: 'criar_conta', contaId: null, usuarioId: criado.id, detalhe: { email, plano, problema: 'conta_nao_encontrada' } }).catch(() => undefined);
      return c.json({ ok: false, erro: 'O usuário foi criado, mas a conta dele não foi encontrada. Veja o Supabase antes de tentar de novo.' }, 500);
    }
    await trocarPlano(deps.db, contaId, plano, agora());
    await registrarLog(deps.db, { ator: c.get('userId'), acao: 'criar_conta', contaId, usuarioId: criado.id, detalhe: { email, plano } }).catch((e: Error) =>
      console.error(`[admin] não gravei o log de criar_conta: ${e.message}`),
    );
    return c.json({ ok: true, conta: { id: contaId, email, nome, plano } });
  });

  app.post('/admin/contas/:id/plano', async (c) => {
    const contaId = c.req.param('id');
    if (!UUID.test(contaId)) return c.json({ ok: false, erro: 'Conta inválida.' }, 400);
    const corpo = ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const plano = corpo.plano;
    if (!ehPlanoAtribuivel(plano)) return c.json({ ok: false, erro: 'Plano inválido.' }, 400);
    if (!(await planosAtribuiveis(deps.db)).some((p) => p.id === plano)) return c.json({ ok: false, erro: 'Plano inválido.' }, 400);

    const conta = await contaPorId(deps.db, contaId);
    if (!conta) return c.json({ ok: false, erro: 'Conta não encontrada.' }, 404);

    // Protege o próprio administrador: um clique errado não tira o plano Dono de quem administra.
    const admins = await idsDeAdmins(deps.db);
    if ((await membrosDaConta(deps.db, contaId)).some((m) => admins.has(m.user_id))) {
      return c.json({ ok: false, erro: 'Esta conta é de um administrador. O plano dela não é trocado por aqui.' }, 409);
    }

    // Troca durante um bônus ENCERRA o bônus (trocarPlano zera `paid_plan_id` e `bonus_ends_on`); o log diz o que foi encerrado.
    const bonusAntes = estadoBonus({ planId: conta.plan_id, paidPlanId: conta.paid_plan_id ?? null, bonusEndsOn: conta.bonus_ends_on ?? null }, diaBrasiliaDe(agora())) !== 'nenhum';
    await trocarPlano(deps.db, contaId, plano, agora());
    await registrarLog(deps.db, {
      ator: c.get('userId'),
      acao: 'trocar_plano',
      contaId,
      usuarioId: null,
      detalhe: { de: conta.plan_id, para: plano, ...(bonusAntes ? { bonus_encerrado: true, plano_pago_antes: conta.paid_plan_id ?? null, bonus_ate: conta.bonus_ends_on ?? null } : {}) },
    }).catch((e: Error) =>
      console.error(`[admin] não gravei o log de trocar_plano: ${e.message}`),
    );
    return c.json({ ok: true, conta: { id: contaId, plano } });
  });

  // Concessão manual de bônus (ex.: presente de 15 dias de Premium). Conta como bônus usado e fica no log.
  app.post('/admin/contas/:id/bonus', async (c) => {
    const contaId = c.req.param('id');
    if (!UUID.test(contaId)) return c.json({ ok: false, erro: 'Conta inválida.' }, 400);
    const conta = await contaPorId(deps.db, contaId);
    if (!conta) return c.json({ ok: false, erro: 'Conta não encontrada.' }, 404);
    const admins = await idsDeAdmins(deps.db);
    if ((await membrosDaConta(deps.db, contaId)).some((m) => admins.has(m.user_id))) {
      return c.json({ ok: false, erro: 'Esta conta é de um administrador. Ela não recebe bônus.' }, 409);
    }
    const hoje = diaBrasiliaDe(agora());
    const v = validarConcessaoBonus(await c.req.json().catch(() => null), { planId: conta.plan_id, paidPlanId: conta.paid_plan_id ?? null, bonusEndsOn: conta.bonus_ends_on ?? null, bonusUsedAt: conta.bonus_used_at ?? null, vencimento: conta.plan_expires_on ?? null }, hoje);
    if (!v.ok) return c.json({ ok: false, erro: v.erro }, 409);
    if (!(await concederBonus(deps.db, contaId, conta.plan_id, v.valor.plano, v.valor.ate, agora()))) {
      return c.json({ ok: false, erro: 'A conta mudou enquanto eu gravava. Nada foi alterado: confira e tente de novo.' }, 409);
    }
    await registrarLog(deps.db, { ator: c.get('userId'), acao: 'conceder_bonus', contaId, usuarioId: null, detalhe: { plano_bonus: v.valor.plano, dias: v.valor.dias, ate: v.valor.ate, plano_pago: conta.plan_id, origem: 'manual' } }).catch((e: Error) =>
      console.error(`[admin] não gravei o log de conceder_bonus: ${e.message}`),
    );
    return c.json({ ok: true, bonus: { plano: v.valor.plano, dias: v.valor.dias, ate: v.valor.ate } });
  });

  /** Conta-alvo de suspender/excluir: existe e não é de administrador. */
  async function alvoProtegido(contaId: string) {
    if (!UUID.test(contaId)) return { erro: 'Conta inválida.', status: 400 as const };
    const conta = await contaPorId(deps.db, contaId);
    if (!conta) return { erro: 'Conta não encontrada.', status: 404 as const };
    const admins = await idsDeAdmins(deps.db);
    const membros = await membrosDaConta(deps.db, contaId);
    if (membros.some((m) => admins.has(m.user_id))) return { erro: 'Esta conta é de um administrador. Ela não é suspensa nem excluída por aqui.', status: 409 as const };
    return { conta, membros };
  }

  app.post('/admin/contas/:id/suspensao', async (c) => {
    const alvo = await alvoProtegido(c.req.param('id'));
    if ('erro' in alvo) return c.json({ ok: false, erro: alvo.erro }, alvo.status);
    const v = validarSuspensao(await c.req.json().catch(() => null));
    if (!v.ok) return c.json({ ok: false, erro: v.erro }, 400);
    await suspenderConta(deps.db, alvo.conta.id, v.suspender, v.motivo, new Date(agora()).toISOString());
    await registrarLog(deps.db, { ator: c.get('userId'), acao: v.suspender ? 'suspender_conta' : 'reativar_conta', contaId: alvo.conta.id, usuarioId: null, detalhe: { motivo: v.motivo } }).catch((e: Error) =>
      console.error(`[admin] não gravei o log de suspensão: ${e.message}`),
    );
    return c.json({ ok: true, conta: { id: alvo.conta.id, suspensa: v.suspender } });
  });

  app.post('/admin/contas/:id/excluir', async (c) => {
    const admin = deps.admin!;
    const alvo = await alvoProtegido(c.req.param('id'));
    if ('erro' in alvo) return c.json({ ok: false, erro: alvo.erro }, alvo.status);
    const corpo = ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const usuarios = await admin.usuarios();
    const dono = alvo.membros.find((m) => m.role === 'owner') ?? alvo.membros[0];
    const email = dono ? (usuarios.find((u) => u.id === dono.user_id)?.email ?? null) : null;
    if (!confirmaExclusao(corpo.confirmacao, email)) return c.json({ ok: false, erro: 'Para excluir, digite exatamente o e-mail da conta.' }, 400);

    // Logins que só pertencem a esta conta são apagados junto (quem também é membro de outra conta fica).
    const todos = await membrosDaPlataforma(deps.db);
    const soDestaConta = alvo.membros.filter((m) => !todos.some((o) => o.user_id === m.user_id && o.account_id !== alvo.conta.id)).map((m) => m.user_id);

    // Instância do WhatsApp na Evolution: sai ANTES da conta (depois, o nome dela já foi apagado em cascata).
    // Se a Evolution falhar, a exclusão segue (os dados do banco não ficam reféns da Evolution) e o erro fica registrado.
    const whatsapp = await apagarInstanciaDaConta(deps.evolution, await instanciaWhatsappDaConta(deps.db, alvo.conta.id));
    if (whatsapp.resultado === 'falhou') console.error(`[admin] instância ${whatsapp.instancia} não apagada na Evolution ao excluir a conta ${alvo.conta.id}: ${whatsapp.erro}`);

    await excluirConta(deps.db, alvo.conta.id);
    const naoApagados: string[] = [];
    for (const u of soDestaConta) if (!(await admin.excluirUsuario(u))) naoApagados.push(u);
    let logGravado = true;
    await registrarLog(deps.db, {
      ator: c.get('userId'),
      acao: 'excluir_conta',
      contaId: null,
      usuarioId: null,
      detalhe: { conta: alvo.conta.id, email, plano: alvo.conta.plan_id, logins_apagados: soDestaConta.length - naoApagados.length, logins_nao_apagados: naoApagados, whatsapp },
    }).catch((e: Error) => {
      logGravado = false;
      console.error(`[admin] não gravei o log de exclusão: ${e.message}`);
    });

    const avisos: string[] = [];
    if (naoApagados.length) avisos.push('O login não foi apagado no Supabase. Apague o usuário em Authentication → Users.');
    const avisoWa = avisoDaInstancia(whatsapp);
    if (avisoWa) avisos.push(avisoWa);
    // Sem o admin_log, este aviso é o único registro do que ficou para trás.
    if (avisos.length && !logGravado) avisos.push('O registro em admin_log também não foi gravado: anote este aviso.');
    if (avisos.length) return c.json({ ok: true, aviso: `A conta foi excluída, mas: ${avisos.join(' ')}` });
    return c.json({ ok: true });
  });

  rotasAdminLicencas(app, { db: deps.db, admin: () => deps.admin!, chaveLicenca: deps.chaveLicenca, agora });

  return app;
}
