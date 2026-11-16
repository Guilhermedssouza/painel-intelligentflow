// Licenças de acesso — lado do cliente (item 4a).
//   POST /licencas/cadastro   PÚBLICO: { licenca, email, senha, nome?, aceitouTermos } → cria a conta com a licença
//   GET  /assinatura          situação da assinatura (liberada mesmo com a assinatura bloqueada)
//   POST /assinatura/resgatar { licenca } → renova (liberada mesmo com a assinatura bloqueada)
// Regras: a licença nunca é gravada nem logada (só o HMAC, e só no banco); licença inválida, usada, revogada, expirada ou
// mal formada recebem a MESMA resposta; uso único atômico (ver reivindicarLicenca); limite de tentativas por IP, por licença
// digitada e, logado, por conta (em memória, um processo só).

import {
  decidirRenovacaoComBonus,
  diaBrasiliaDe,
  situacaoBonus,
  textoBonusAtivado,
  type PlanoParaComparar,
  MENSAGEM_CONTA_SEM_PRAZO,
  MENSAGEM_LICENCA_INVALIDA,
  normalizarLicenca,
  PLANOS_SEM_PRAZO,
  validarCadastroComLicenca,
  VERSAO_TERMOS,
} from '@intelligentflow/core';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { registrarLog } from '../admin/db';
import type { AdminAuth } from '../admin/auth';
import { lerAssinatura } from '../assinatura';
import { contaDaRequisicao, type ComConta } from '../conta';
import { checar, contaDoUsuario, type Db } from '../db';
import { LimiteTaxa, ipDoCliente } from '../links/redirect';
import { log } from '../log';
import { aplicarLicencaEmContaNova, bonusDaLinha, garantirAceite, lerLicencaDisponivel, lerPlanoDaConta, liberarLicenca, reivindicarLicenca, renovarConta, vincularContaNaLicenca } from './db';
import { hashLicenca } from './hash';

export const JANELA_TENTATIVAS_MS = 15 * 60_000;
export const MAX_TENTATIVAS_POR_IP = 10;
export const MAX_TENTATIVAS_POR_LICENCA = 5;
export const MAX_TENTATIVAS_POR_CONTA = 10;
const MENSAGEM_LIMITE = 'Muitas tentativas. Aguarde alguns minutos e tente de novo.';
const MENSAGEM_SEM_CHAVE = 'O resgate de licença não está configurado no servidor.';

/** Contadores de tentativa. Um jogo por app: cadastro público e renovação compartilham o mesmo limite por IP e por licença. */
export function criarLimitesLicenca() {
  return {
    ip: new LimiteTaxa(MAX_TENTATIVAS_POR_IP, JANELA_TENTATIVAS_MS),
    licenca: new LimiteTaxa(MAX_TENTATIVAS_POR_LICENCA, JANELA_TENTATIVAS_MS),
    conta: new LimiteTaxa(MAX_TENTATIVAS_POR_CONTA, JANELA_TENTATIVAS_MS),
  };
}
export type LimitesLicenca = ReturnType<typeof criarLimitesLicenca>;

interface DepsLicenca {
  db: Db;
  chaveLicenca?: string;
  agora: () => number;
  limites: LimitesLicenca;
}

/** Hash da licença digitada para o limite por licença: texto que nem é licença também vira um balde (hash de outro texto). */
function baldeDaLicenca(chave: string, entrada: unknown, canonica: string | null): string {
  return hashLicenca(chave, canonica ?? `entrada-invalida:${String(entrada).slice(0, 100)}`);
}

const genericaInvalida = (c: { json: (b: unknown, s: 400) => Response }) => c.json({ ok: false, erro: MENSAGEM_LICENCA_INVALIDA }, 400);
const muitasTentativas = (c: { json: (b: unknown, s: 429, h: Record<string, string>) => Response }) =>
  c.json({ ok: false, erro: MENSAGEM_LIMITE }, 429, { 'retry-after': String(JANELA_TENTATIVAS_MS / 1000) });

export function rotasLicencaPublica(deps: DepsLicenca & { admin?: AdminAuth; origens: string[] }): Hono {
  const app = new Hono();
  // Escopo só do caminho público: o CORS do painel autenticado é outro e fica no grupo dele.
  app.use('/licencas/*', cors({ origin: deps.origens, allowMethods: ['POST', 'OPTIONS'], allowHeaders: ['content-type'], maxAge: 600 }));

  app.post('/licencas/cadastro', async (c) => {
    c.header('cache-control', 'no-store');
    if (!deps.chaveLicenca || !deps.admin) return c.json({ ok: false, erro: MENSAGEM_SEM_CHAVE }, 503);
    const agora = deps.agora();
    if (!deps.limites.ip.permitir(ipDoCliente((n) => c.req.header(n)), agora)) return muitasTentativas(c);

    const v = validarCadastroComLicenca(await c.req.json().catch(() => null));
    if (!v.ok) return c.json({ ok: false, erro: v.erro }, 400);
    const { email, senha, nome } = v.valor;
    const canonica = normalizarLicenca(v.valor.licenca);
    const hash = baldeDaLicenca(deps.chaveLicenca, v.valor.licenca, canonica);
    if (!deps.limites.licenca.permitir(hash, agora)) return muitasTentativas(c);
    if (!canonica) return genericaInvalida(c);

    const lic = await reivindicarLicenca(deps.db, hash, diaBrasiliaDe(agora), new Date(agora).toISOString(), null);
    if (!lic) return genericaInvalida(c);

    const criado = await deps.admin.criarUsuario({ email, senha, nome, termsVersion: VERSAO_TERMOS });
    if (!criado.ok) {
      // A licença volta a ficar disponível: o cliente não perde o que comprou por causa de um e-mail repetido.
      await liberarLicenca(deps.db, lic.id).catch((e: Error) => log.erro(`[licenca] não consegui devolver a licença ${lic.id}: ${e.message}`));
      if (criado.codigo === 'ja_existe') return c.json({ ok: false, erro: 'Já existe um usuário com este e-mail. Entre com a senha dele ou recupere a senha.' }, 409);
      if (criado.codigo === 'senha_fraca') return c.json({ ok: false, erro: 'O Supabase recusou esta senha por ser fraca. Use outra, maior e mais variada.' }, 400);
      return c.json({ ok: false, erro: 'Não consegui criar a conta agora. Tente de novo em instantes.' }, 502);
    }

    const contaId = await contaDoUsuario(deps.db, criado.id);
    const ERRO_ATIVACAO = 'Sua conta foi criada, mas a ativação do plano não terminou. Fale com o suporte informando o seu e-mail.';
    if (!contaId) {
      log.erro(`[licenca] usuário ${criado.id} criado sem conta (licença ${lic.id} ficou usada)`);
      return c.json({ ok: false, erro: ERRO_ATIVACAO }, 500);
    }
    let avisoBonus: string | null = null;
    try {
      await vincularContaNaLicenca(deps.db, lic.id, contaId);
      const aplicada = await aplicarLicencaEmContaNova(deps.db, contaId, { plano: lic.plan_id, dias: lic.days, bonus: bonusDaLinha(lic) }, agora);
      const { vencimento, bonus } = aplicada;
      avisoBonus = await avisoDoBonus(deps.db, bonus, lic.plan_id).catch(() => null);
      await garantirAceite(deps.db, contaId, criado.id, VERSAO_TERMOS);
      await registrarLog(deps.db, { ator: null, acao: 'resgatar_licenca', contaId, usuarioId: criado.id, detalhe: { licenca_id: lic.id, rotulo: lic.label, plano: lic.plan_id, dias: lic.days, vencimento, bonus, origem: 'cadastro' } }).catch((e: Error) =>
        log.erro(`[licenca] não gravei o log de resgatar_licenca: ${e.message}`),
      );
    } catch (e) {
      log.erro(`[licenca] ativação falhou para a conta ${contaId} (licença ${lic.id}): ${(e as Error).message}`);
      return c.json({ ok: false, erro: ERRO_ATIVACAO }, 500);
    }
    return c.json({ ok: true, email, ...(avisoBonus ? { aviso_bonus: avisoBonus } : {}) });
  });

  return app;
}

interface LinhaPlano {
  id: string;
  name: string | null;
  features: string[] | null;
  max_groups: number | null;
  max_marketplaces: number | null;
  max_dispatches_day: number | null;
  min_interval_min: number | null;
}

/** Poucos planos: lê todos e escolhe aqui (o id do plano é texto, como em planoDaConta). */
async function lerPlanos(db: Db): Promise<LinhaPlano[]> {
  return (checar(await db.from('plans').select('id, name, features, max_groups, max_marketplaces, max_dispatches_day, min_interval_min')) as LinhaPlano[]) ?? [];
}

const paraComparar = (p: LinhaPlano): PlanoParaComparar => ({
  id: p.id,
  nome: p.name ?? p.id,
  features: p.features ?? [],
  max_groups: p.max_groups,
  max_marketplaces: p.max_marketplaces,
  max_dispatches_day: p.max_dispatches_day,
  min_interval_min: p.min_interval_min,
});

async function situacaoParaTela(db: Db, contaId: string, agoraMs: number) {
  const a = await lerAssinatura(db, contaId, agoraMs);
  const planos = await lerPlanos(db);
  // O plano que vale AGORA (item 4c): durante o bônus, o do bônus; depois do último dia, o pago, mesmo que o job não tenha rodado.
  const plano = planos.find((p) => p.id === a.planoEfetivoId) ?? null;
  const bonus = situacaoBonus({ planId: a.planId, paidPlanId: a.paidPlanId, bonusEndsOn: a.bonusEndsOn, bonusUsedAt: a.bonusUsedAt }, diaBrasiliaDe(agoraMs), planos.map(paraComparar));
  return {
    estado: a.situacao.estado,
    vencimento: a.situacao.vencimento,
    sem_prazo: a.situacao.semPrazo,
    dias_depois: a.situacao.diasDepois,
    dias_restantes: a.situacao.diasRestantes,
    plano_id: a.planoEfetivoId,
    plano: plano?.name ?? a.planoEfetivoId,
    /** Bônus ativo hoje (faixa, aviso reforçado e o que se perde), ou null. */
    bonus,
  };
}

/** Texto de confirmação do bônus que acabou de começar (cadastro e colar a chave). Sem nome de plano → sem texto (nunca plano errado). */
async function avisoDoBonus(db: Db, bonus: { plano: string; ate: string } | null, planoPagoId: string): Promise<string | null> {
  if (!bonus) return null;
  const planos = await lerPlanos(db);
  const nome = (id: string) => planos.find((p) => p.id === id)?.name ?? null;
  const pago = nome(planoPagoId);
  const doBonus = nome(bonus.plano);
  return pago && doBonus ? textoBonusAtivado(pago, doBonus, bonus.ate) : null;
}

export function rotasAssinatura(deps: DepsLicenca): Hono<ComConta> {
  const app = new Hono<ComConta>();

  app.get('/assinatura', async (c) => {
    c.header('cache-control', 'no-store');
    return c.json({ ok: true, assinatura: await situacaoParaTela(deps.db, contaDaRequisicao(c), deps.agora()) });
  });

  app.post('/assinatura/resgatar', async (c) => {
    c.header('cache-control', 'no-store');
    if (!deps.chaveLicenca) return c.json({ ok: false, erro: MENSAGEM_SEM_CHAVE }, 503);
    const contaId = contaDaRequisicao(c);
    const agora = deps.agora();
    if (!deps.limites.ip.permitir(ipDoCliente((n) => c.req.header(n)), agora)) return muitasTentativas(c);
    if (!deps.limites.conta.permitir(contaId, agora)) return muitasTentativas(c);

    const corpo = ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const canonica = normalizarLicenca(corpo.licenca);
    const hash = baldeDaLicenca(deps.chaveLicenca, corpo.licenca, canonica);
    if (!deps.limites.licenca.permitir(hash, agora)) return muitasTentativas(c);
    if (!canonica) return genericaInvalida(c);

    // Conta do dono/cortesia não tem prazo: recusa SEM consumir a licença.
    const antes = await lerAssinatura(deps.db, contaId, agora);
    if (antes.planId && PLANOS_SEM_PRAZO.includes(antes.planId)) {
      return c.json({ ok: false, erro: MENSAGEM_CONTA_SEM_PRAZO }, 409);
    }

    // Licença de OUTRO plano antes do vencimento: recusa lendo a licença, SEM reivindicá-la (nada é gasto).
    const hoje = diaBrasiliaDe(agora);
    const disponivel = await lerLicencaDisponivel(deps.db, hash, hoje);
    if (!disponivel) return genericaInvalida(c);
    const conta = await lerPlanoDaConta(deps.db, contaId, agora);
    if (!conta) return c.json({ ok: false, erro: 'Não consegui ler a sua conta agora. A licença não foi usada: tente de novo em instantes.' }, 503);
    const previa = decidirRenovacaoComBonus(conta, disponivel, hoje);
    if (!previa.ok) return c.json({ ok: false, erro: previa.erro }, 409);

    const lic = await reivindicarLicenca(deps.db, hash, hoje, new Date(agora).toISOString(), contaId);
    if (!lic) return genericaInvalida(c);

    // A decisão é refeita dentro da gravação: a conta pode ter mudado entre a leitura de cima e agora (outra licença
    // resgatada ao mesmo tempo). Se a regra agora recusa, a licença é DEVOLVIDA.
    const r = await renovarConta(deps.db, contaId, { plano: lic.plan_id, dias: lic.days, bonus: bonusDaLinha(lic) }, agora).catch((e: Error): { tipo: 'falhou' } => {
      log.erro(`[licenca] renovação falhou na conta ${contaId} (licença ${lic.id}): ${e.message}`);
      return { tipo: 'falhou' };
    });
    if (r.tipo !== 'ok') {
      await liberarLicenca(deps.db, lic.id).catch((e: Error) => log.erro(`[licenca] não consegui devolver a licença ${lic.id}: ${e.message}`));
      if (r.tipo === 'recusada') return c.json({ ok: false, erro: r.erro }, 409);
      return c.json({ ok: false, erro: 'Não consegui aplicar a licença agora. Ela continua disponível: tente de novo em instantes.' }, 503);
    }
    await registrarLog(deps.db, { ator: c.get('userId'), acao: 'resgatar_licenca', contaId, usuarioId: null, detalhe: { licenca_id: lic.id, rotulo: lic.label, plano: lic.plan_id, dias: lic.days, de: r.de, para: r.para, bonus: r.bonus, origem: 'renovacao' } }).catch((e: Error) =>
      log.erro(`[licenca] não gravei o log de resgatar_licenca: ${e.message}`),
    );
    const avisoBonus = await avisoDoBonus(deps.db, r.bonus, lic.plan_id).catch(() => null);
    return c.json({ ok: true, assinatura: await situacaoParaTela(deps.db, contaId, agora), ...(avisoBonus ? { aviso_bonus: avisoBonus } : {}) });
  });

  return app;
}
