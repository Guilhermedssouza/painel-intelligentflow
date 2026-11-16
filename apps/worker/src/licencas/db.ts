// Banco das licenças (service_role; a tabela license_keys não tem acesso do navegador). Nenhuma função daqui devolve o
// hash nem recebe o texto da licença: o hash entra só nas funções que reivindicam e criam.

import { decidirRenovacaoComBonus, diaBrasiliaDe, gravarContaNova, planoPago, prazoReembolso, statusDaLicenca, type BonusDaLicenca, type OrigemPrazo, type PlanoVendavel, type StatusLicenca } from '@intelligentflow/core';
import { checar, type Db } from '../db';

export interface LicencaReivindicada {
  id: string;
  plan_id: PlanoVendavel;
  days: number;
  label: string;
  bonus_plan_id?: string | null;
  bonus_days?: number | null;
}

/** Bônus da licença reivindicada, ou null. */
export const bonusDaLinha = (l: { bonus_plan_id?: string | null; bonus_days?: number | null }): BonusDaLicenca | null =>
  l.bonus_plan_id && l.bonus_days ? { plano: l.bonus_plan_id, dias: l.bonus_days } : null;

export async function criarLicenca(
  db: Db,
  p: { hash: string; plano: PlanoVendavel; dias: number; rotulo: string; validaAte: string; vendidaEm: string; criadaPor: string; bonus: BonusDaLicenca | null },
): Promise<{ id: string }> {
  const r = checar(
    await db
      .from('license_keys')
      .insert({ key_hash: p.hash, plan_id: p.plano, days: p.dias, label: p.rotulo, redeemable_until: p.validaAte, sold_on: p.vendidaEm, bonus_plan_id: p.bonus?.plano ?? null, bonus_days: p.bonus?.dias ?? null, created_by: p.criadaPor })
      .select('id')
      .single(),
  ) as { id: string };
  return { id: r.id };
}

/**
 * USO ÚNICO: UM só `update … where redeemed_at is null and revoked_at is null and redeemable_until >= hoje … returning`.
 * Dois resgates simultâneos da mesma licença: o banco deixa um passar; o outro não acha linha e recebe `null`.
 * (Nunca ler e depois gravar: isso abriria a corrida.) `null` vale para inexistente, usada, revogada e expirada.
 */
export async function reivindicarLicenca(db: Db, hash: string, hoje: string, agoraIso: string, contaId: string | null): Promise<LicencaReivindicada | null> {
  const linhas = checar(
    await db
      .from('license_keys')
      .update({ redeemed_at: agoraIso, redeemed_account_id: contaId })
      .eq('key_hash', hash)
      .is('redeemed_at', null)
      .is('revoked_at', null)
      .gte('redeemable_until', hoje)
      .select('id, plan_id, days, label, bonus_plan_id, bonus_days'),
  ) as LicencaReivindicada[];
  return linhas[0] ?? null;
}

/** Desfaz a reivindicação de uma licença cujo resgate não chegou ao fim (a conta não foi criada, por exemplo). */
export async function liberarLicenca(db: Db, id: string): Promise<void> {
  checar(await db.from('license_keys').update({ redeemed_at: null, redeemed_account_id: null }).eq('id', id));
}

export async function vincularContaNaLicenca(db: Db, id: string, contaId: string): Promise<void> {
  checar(await db.from('license_keys').update({ redeemed_account_id: contaId }).eq('id', id));
}

/**
 * Conta nova (cadastro por licença): plano e vencimento da licença, sem disputa (a conta acabou de nascer). Com bônus, a conta
 * nasce no plano do bônus, com o plano pago, o último dia do bônus e a marca de bônus usado.
 */
export async function aplicarLicencaEmContaNova(
  db: Db,
  contaId: string,
  licenca: { plano: PlanoVendavel; dias: number; bonus: BonusDaLicenca | null },
  agoraMs: number,
): Promise<{ vencimento: string; bonus: { plano: string; dias: number; ate: string } | null }> {
  const nova = gravarContaNova(licenca, diaBrasiliaDe(agoraMs));
  const g = nova.gravar;
  checar(
    await db
      .from('accounts')
      .update({
        plan_id: g.planId,
        plan_expires_on: nova.vencimento,
        trial_ends_at: null,
        paid_plan_id: g.paidPlanId,
        bonus_ends_on: g.bonusEndsOn,
        ...(g.iniciaBonus ? { bonus_used_at: new Date(agoraMs).toISOString() } : {}),
      })
      .eq('id', contaId),
  );
  return { vencimento: nova.vencimento, bonus: nova.bonus };
}

const TENTATIVAS_RENOVACAO = 5;

/**
 * Plano, dias e bônus da licença SEM gastá-la (só leitura, com as mesmas condições da reivindicação). Serve para recusar uma
 * licença antes de reivindicá-la (outro plano antes do vencimento, bônus já usado) sem tocar nela. `null` = inexistente,
 * usada, revogada ou expirada.
 */
export async function lerLicencaDisponivel(db: Db, hash: string, hoje: string): Promise<{ plano: PlanoVendavel; dias: number; bonus: BonusDaLicenca | null } | null> {
  const l = checar(
    await db
      .from('license_keys')
      .select('plan_id, days, bonus_plan_id, bonus_days')
      .eq('key_hash', hash)
      .is('redeemed_at', null)
      .is('revoked_at', null)
      .gte('redeemable_until', hoje)
      .limit(1)
      .maybeSingle(),
  ) as { plan_id: PlanoVendavel; days: number; bonus_plan_id?: string | null; bonus_days?: number | null } | null;
  return l ? { plano: l.plan_id, dias: l.days, bonus: bonusDaLinha(l) } : null;
}

export interface ContaParaRenovar {
  planId: string | null;
  paidPlanId: string | null;
  bonusEndsOn: string | null;
  bonusUsedAt: string | null;
  /** Nome do plano PAGO (para a mensagem da regra E). */
  nomePlano: string | null;
  vencimento: string | null;
}

/** Plano, bônus e vencimento da conta, como estão gravados (sem interpretar as datas). `nomePlano` é o do plano PAGO. */
export async function lerPlanoDaConta(db: Db, contaId: string, agoraMs: number): Promise<ContaParaRenovar | null> {
  const c = checar(await db.from('accounts').select('plan_id, plan_expires_on, paid_plan_id, bonus_ends_on, bonus_used_at').eq('id', contaId).maybeSingle()) as {
    plan_id?: string | null;
    plan_expires_on?: string | null;
    paid_plan_id?: string | null;
    bonus_ends_on?: string | null;
    bonus_used_at?: string | null;
  } | null;
  if (!c) return null;
  const base = { planId: c.plan_id ?? null, paidPlanId: c.paid_plan_id ?? null, bonusEndsOn: c.bonus_ends_on ?? null, bonusUsedAt: c.bonus_used_at ?? null };
  const pago = planoPago(base, diaBrasiliaDe(agoraMs));
  // Poucos planos: lê todos e escolhe aqui (o id do plano é texto; mesmo padrão de `situacaoParaTela`).
  const planos = pago ? (checar(await db.from('plans').select('id, name')) as { id: string; name: string | null }[]) : [];
  return { ...base, nomePlano: planos.find((p) => p.id === pago)?.name ?? null, vencimento: c.plan_expires_on ?? null };
}

export type ResultadoRenovacao =
  | { tipo: 'ok'; de: string | null; para: string; bonus: { plano: string; dias: number; ate: string } | null }
  | { tipo: 'recusada'; erro: string }
  | { tipo: 'falhou' };

/** Guarda de igualdade que sabe de nulo (`is null` no lugar de `eq`). */
function guardar<Q extends { is(c: string, v: null): Q; eq(c: string, v: string): Q }>(q: Q, coluna: string, valor: string | null): Q {
  return valor === null ? q.is(coluna, null) : q.eq(coluna, valor);
}

/**
 * Renovação (regra em `decidirRenovacaoComBonus`, no core): mesmo plano pago soma os dias; plano diferente só depois do
 * vencimento; bônus só se a conta nunca usou. A decisão é refeita A CADA leitura, e a gravação só vale se plano, plano pago,
 * fim do bônus e vencimento ainda são os lidos (e, se a licença abre o bônus, se `bonus_used_at` ainda é nulo); senão lê de
 * novo e refaz. Assim duas licenças resgatadas ao mesmo tempo na mesma conta não perdem dias, nem abrem dois bônus, e uma
 * licença de outro plano não passa por cima de uma renovação que acabou de acontecer. `recusada` = a regra não deixa (quem
 * chama DEVOLVE a licença); `falhou` = não conseguiu depois de várias tentativas.
 */
export async function renovarConta(db: Db, contaId: string, licenca: { plano: PlanoVendavel; dias: number; bonus: BonusDaLicenca | null }, agoraMs: number): Promise<ResultadoRenovacao> {
  for (let i = 0; i < TENTATIVAS_RENOVACAO; i++) {
    const conta = await lerPlanoDaConta(db, contaId, agoraMs);
    if (!conta) return { tipo: 'falhou' };
    const decisao = decidirRenovacaoComBonus(conta, licenca, diaBrasiliaDe(agoraMs));
    if (!decisao.ok) return { tipo: 'recusada', erro: decisao.erro };
    const g = decisao.gravar;
    let q = db
      .from('accounts')
      .update({
        plan_id: g.planId,
        plan_expires_on: decisao.vencimento,
        trial_ends_at: null,
        paid_plan_id: g.paidPlanId,
        bonus_ends_on: g.bonusEndsOn,
        ...(g.iniciaBonus ? { bonus_used_at: new Date(agoraMs).toISOString() } : {}),
      })
      .eq('id', contaId);
    q = guardar(q, 'plan_id', conta.planId);
    q = guardar(q, 'plan_expires_on', conta.vencimento);
    q = guardar(q, 'paid_plan_id', conta.paidPlanId);
    q = guardar(q, 'bonus_ends_on', conta.bonusEndsOn);
    // `bonus_used_at` só muda de nulo para preenchido: só é preciso guardar quando esta renovação vai abri-lo.
    if (g.iniciaBonus) q = q.is('bonus_used_at', null);
    const gravou = checar(await q.select('id')) as unknown[];
    if (gravou.length === 1) return { tipo: 'ok', de: conta.vencimento, para: decisao.vencimento, bonus: decisao.bonus };
  }
  return { tipo: 'falhou' };
}

/** Conta tem aceite dos termos gravado pelo gatilho? Se não, grava (hora do servidor, que é o default da coluna). */
export async function garantirAceite(db: Db, contaId: string, userId: string, versao: string): Promise<void> {
  const ja = checar(await db.from('terms_acceptances').select('id').eq('user_id', userId).eq('terms_version', versao).limit(1)) as unknown[];
  if (ja.length > 0) return;
  checar(await db.from('terms_acceptances').insert({ account_id: contaId, user_id: userId, terms_version: versao }));
}

export type ResultadoRevogar = 'revogada' | 'nao_existe' | 'usada' | 'ja_revogada';

/** Só revoga o que não foi usado nem revogado, no mesmo UPDATE condicional (revogar x resgatar ao mesmo tempo: um só ganha). */
export async function revogarLicenca(db: Db, id: string, agoraIso: string): Promise<ResultadoRevogar> {
  const ok = checar(await db.from('license_keys').update({ revoked_at: agoraIso }).eq('id', id).is('redeemed_at', null).is('revoked_at', null).select('id')) as unknown[];
  if (ok.length === 1) return 'revogada';
  const l = checar(await db.from('license_keys').select('redeemed_at, revoked_at').eq('id', id).maybeSingle()) as { redeemed_at: string | null; revoked_at: string | null } | null;
  if (!l) return 'nao_existe';
  return l.redeemed_at ? 'usada' : 'ja_revogada';
}

export async function licencaPorId(db: Db, id: string): Promise<{ id: string; label: string; plan_id: string; days: number } | null> {
  return (checar(await db.from('license_keys').select('id, label, plan_id, days').eq('id', id).maybeSingle()) as { id: string; label: string; plan_id: string; days: number } | null) ?? null;
}

export interface LicencaListada {
  id: string;
  rotulo: string;
  plano: string;
  dias: number;
  valida_ate: string;
  /** Bônus da licença (plano e dias), ou null. */
  bonus: BonusDaLicenca | null;
  /** Quando foi reembolsada pelo /admin, ou null. */
  reembolsada_em: string | null;
  /** O prazo de reembolso (7 dias a partir da venda) ainda vale hoje. */
  reembolso_dentro_do_prazo: boolean;
  /** Outras licenças já usadas, não reembolsadas, pela MESMA conta (o bloqueio do reembolso atinge a conta inteira). */
  outras_na_conta: number;
  /** Dia da venda; nulo em licença antiga (o prazo de reembolso usa o dia de geração). */
  vendida_em: string | null;
  /** De onde vem a data do prazo de reembolso: a venda ou, na licença antiga, a geração. */
  base_reembolso: OrigemPrazo | null;
  /** Último dia do reembolso por arrependimento (inclusive). */
  reembolso_ate: string | null;
  status: StatusLicenca;
  criada_em: string;
  usada_em: string | null;
  revogada_em: string | null;
  /** Conta que usou (nome e id). Nulo se ainda não usada ou se a conta foi excluída depois. */
  conta: { id: string; nome: string | null } | null;
}

const LIMITE_LISTA = 500;

/** Lista as licenças SEM o hash e SEM o texto (a consulta nomeia as colunas: um campo novo na tabela não vaza sozinho). */
export async function listarLicencas(db: Db, agoraMs: number): Promise<LicencaListada[]> {
  const linhas = checar(
    await db
      .from('license_keys')
      .select('id, label, plan_id, days, redeemable_until, sold_on, bonus_plan_id, bonus_days, created_at, redeemed_at, redeemed_account_id, revoked_at, refunded_at')
      .order('created_at', { ascending: false })
      .limit(LIMITE_LISTA),
  ) as {
    id: string;
    label: string;
    plan_id: string;
    days: number;
    redeemable_until: string;
    sold_on: string | null;
    bonus_plan_id: string | null;
    bonus_days: number | null;
    created_at: string;
    redeemed_at: string | null;
    redeemed_account_id: string | null;
    revoked_at: string | null;
    refunded_at: string | null;
  }[];
  const ids = [...new Set(linhas.map((l) => l.redeemed_account_id).filter((x): x is string => !!x))];
  const contas = ids.length ? (checar(await db.from('accounts').select('id, name').in('id', ids)) as { id: string; name: string | null }[]) : [];
  const nome = new Map(contas.map((c) => [c.id, c.name]));
  const hoje = diaBrasiliaDe(agoraMs);
  // Licenças usadas e não reembolsadas por conta: uma só passada pela lista (sem consulta por linha).
  const usadasPorConta = new Map<string, number>();
  for (const l of linhas) if (l.redeemed_account_id && l.redeemed_at && !l.refunded_at) usadasPorConta.set(l.redeemed_account_id, (usadasPorConta.get(l.redeemed_account_id) ?? 0) + 1);
  return linhas.map((l) => {
    const prazo = prazoReembolso(l, agoraMs);
    return {
    id: l.id,
    rotulo: l.label,
    plano: l.plan_id,
    dias: l.days,
    valida_ate: l.redeemable_until,
    bonus: bonusDaLinha(l),
    vendida_em: l.sold_on,
    base_reembolso: prazo.origem,
    reembolso_ate: prazo.ate,
    reembolso_dentro_do_prazo: prazo.dentro,
    reembolsada_em: l.refunded_at ?? null,
    outras_na_conta: l.redeemed_account_id ? Math.max(0, (usadasPorConta.get(l.redeemed_account_id) ?? 0) - (l.redeemed_at && !l.refunded_at ? 1 : 0)) : 0,
    status: statusDaLicenca(l, hoje),
    criada_em: l.created_at,
    usada_em: l.redeemed_at,
    revogada_em: l.revoked_at,
    conta: l.redeemed_account_id && nome.has(l.redeemed_account_id) ? { id: l.redeemed_account_id, nome: nome.get(l.redeemed_account_id) ?? null } : null,
    };
  });
}

export interface LicencaParaReembolso {
  id: string;
  label: string;
  plan_id: string;
  days: number;
  sold_on: string | null;
  created_at: string;
  redeemed_at: string | null;
  redeemed_account_id: string | null;
  revoked_at: string | null;
  refunded_at: string | null;
}

export async function licencaParaReembolso(db: Db, id: string): Promise<LicencaParaReembolso | null> {
  return (
    (checar(await db.from('license_keys').select('id, label, plan_id, days, sold_on, created_at, redeemed_at, redeemed_account_id, revoked_at, refunded_at').eq('id', id).maybeSingle()) as LicencaParaReembolso | null) ?? null
  );
}

/**
 * Marca o reembolso num único `update` condicional (`refunded_at is null`): dois cliques ao mesmo tempo, um só ganha.
 * Licença NÃO usada é revogada junto (`redeemed_at is null and revoked_at is null` no mesmo update, para uma resgatada no
 * mesmo instante não ser revogada por engano). Licença usada: a conta resgatadora precisa ser a lida. Devolve se gravou.
 */
export async function marcarReembolso(db: Db, lic: LicencaParaReembolso, agoraIso: string): Promise<boolean> {
  let q = db.from('license_keys').update(lic.redeemed_at ? { refunded_at: agoraIso } : { refunded_at: agoraIso, revoked_at: lic.revoked_at ?? agoraIso }).eq('id', lic.id).is('refunded_at', null);
  if (lic.redeemed_at) q = lic.redeemed_account_id ? q.eq('redeemed_account_id', lic.redeemed_account_id) : q.is('redeemed_account_id', null);
  else {
    q = q.is('redeemed_at', null);
    q = lic.revoked_at ? q.eq('revoked_at', lic.revoked_at) : q.is('revoked_at', null);
  }
  return (checar(await q.select('id')) as unknown[]).length === 1;
}

/** Desfaz a marca quando a suspensão da conta falhou (nada pela metade). */
export async function desfazerReembolso(db: Db, lic: LicencaParaReembolso): Promise<void> {
  checar(await db.from('license_keys').update(lic.redeemed_at ? { refunded_at: null } : { refunded_at: null, revoked_at: lic.revoked_at }).eq('id', lic.id));
}
