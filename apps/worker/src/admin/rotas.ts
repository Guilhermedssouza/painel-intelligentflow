// Administração da plataforma (só para quem está em platform_admins).
//   GET  /admin/contas             → contas, planos atribuíveis e quem é administrador
//   POST /admin/contas             → cria a conta de outra pessoa: { email, senha, nome?, plano }
//   POST /admin/contas/:id/plano   → troca o plano de uma conta: { plano }
// Defesas: (1) o middleware confere platform_admins ANTES de qualquer rota; (2) a senha nunca é devolvida, logada nem gravada
// no admin_log; (3) o plano Dono não pode ser atribuído; (4) conta de administrador não muda de plano por aqui.

import { ehPlanoAtribuivel, validarNovoUsuario } from '@intelligentflow/core';
import { Hono } from 'hono';
import type { ComConta } from '../conta';
import { contaDoUsuario, type Db } from '../db';
import type { AdminAuth } from './auth';
import {
  contaPorId,
  contasDaPlataforma,
  ehAdminDaPlataforma,
  idsDeAdmins,
  membrosDaConta,
  membrosDaPlataforma,
  planosAtribuiveis,
  registrarLog,
  trocarPlano,
} from './db';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function rotasAdmin(deps: { db: Db; admin?: AdminAuth; agora?: () => number }): Hono<ComConta> {
  const app = new Hono<ComConta>();
  const agora = deps.agora ?? Date.now;

  // Primeiro de tudo: quem não é administrador não chega em nenhuma rota /admin.
  app.use('/admin/*', async (c, next) => {
    if (!(await ehAdminDaPlataforma(deps.db, c.get('userId')))) {
      return c.json({ ok: false, erro: 'Você não tem permissão para acessar esta área.' }, 403);
    }
    if (!deps.admin) return c.json({ ok: false, erro: 'A administração não está configurada no worker.' }, 503);
    await next();
  });

  app.get('/admin/contas', async (c) => {
    const admin = deps.admin!;
    const [contas, membros, admins, planos, usuarios] = await Promise.all([
      contasDaPlataforma(deps.db),
      membrosDaPlataforma(deps.db),
      idsDeAdmins(deps.db),
      planosAtribuiveis(deps.db),
      admin.usuarios(),
    ]);
    const porUsuario = new Map(usuarios.map((u) => [u.id, u]));
    const nomePlano = new Map(planos.map((p) => [p.id, p.name]));
    const linhas = contas.map((conta) => {
      const doGrupo = membros.filter((m) => m.account_id === conta.id);
      const dono = doGrupo.find((m) => m.role === 'owner') ?? doGrupo[0];
      const u = dono ? porUsuario.get(dono.user_id) : undefined;
      return {
        id: conta.id,
        nome: conta.name,
        email: u?.email ?? null,
        plano: conta.plan_id,
        plano_nome: nomePlano.get(conta.plan_id) ?? (conta.plan_id === 'owner' ? 'Dono' : conta.plan_id),
        criada_em: conta.created_at,
        ultimo_login: u?.ultimoLogin ?? null,
        // Conta de administrador: o painel não oferece troca de plano nela.
        administrador: doGrupo.some((m) => admins.has(m.user_id)),
      };
    });
    return c.json({ ok: true, contas: linhas, planos });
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

    await trocarPlano(deps.db, contaId, plano, agora());
    await registrarLog(deps.db, { ator: c.get('userId'), acao: 'trocar_plano', contaId, usuarioId: null, detalhe: { de: conta.plan_id, para: plano } }).catch((e: Error) =>
      console.error(`[admin] não gravei o log de trocar_plano: ${e.message}`),
    );
    return c.json({ ok: true, conta: { id: contaId, plano } });
  });

  return app;
}
