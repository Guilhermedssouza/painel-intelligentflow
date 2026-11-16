// Plano da conta, lido no servidor para aplicar os limites (Fase 10, parte de código — 30/10/2026).

import { diaBrasiliaDe, PLANO_RESTRITO, planoEfetivo, type LimitesPlano } from '@intelligentflow/core';
import { checar, type Db } from './db';

/**
 * Limites do plano da conta. Conta ou plano não encontrado → o plano mais restrito (nunca ilimitado por engano).
 * Vale o plano EFETIVO (item 4c): durante um bônus, o do bônus; no dia seguinte ao último dia do bônus, o plano pago, mesmo
 * que o job que devolve `plan_id` ainda não tenha rodado.
 */
export async function planoDaConta(db: Db, contaId: string, agoraMs: number = Date.now()): Promise<LimitesPlano> {
  const linha = checar(await db.from('accounts').select('plan_id, paid_plan_id, bonus_ends_on').eq('id', contaId).limit(1).maybeSingle()) as {
    plan_id: string | null;
    paid_plan_id?: string | null;
    bonus_ends_on?: string | null;
  } | null;
  const efetivo = linha ? planoEfetivo({ planId: linha.plan_id, paidPlanId: linha.paid_plan_id ?? null, bonusEndsOn: linha.bonus_ends_on ?? null }, diaBrasiliaDe(agoraMs)) : null;
  const conta = efetivo ? { plan_id: efetivo } : null;
  if (!conta?.plan_id) return PLANO_RESTRITO;
  // A tabela de planos tem poucas linhas: lê todas e escolhe aqui (o id do plano é texto, ex.: 'trial').
  const planos = checar(await db.from('plans').select('id, name, max_groups, max_marketplaces, max_dispatches_day, min_interval_min, features')) as {
    id: string;
    name: string;
    max_groups: number | null;
    max_marketplaces: number | null;
    max_dispatches_day: number | null;
    min_interval_min: number | null;
    features: string[] | null;
  }[];
  const p = planos.find((x) => x.id === conta.plan_id);
  if (!p) return PLANO_RESTRITO;
  return {
    nome: p.name,
    max_groups: p.max_groups,
    max_marketplaces: p.max_marketplaces,
    max_dispatches_day: p.max_dispatches_day,
    min_interval_min: p.min_interval_min ?? PLANO_RESTRITO.min_interval_min,
    features: p.features ?? [],
  };
}

/** Posts enviados pela conta hoje (Brasília), somando automações e manual: um por destino. */
export async function disparosDaContaHoje(db: Db, contaId: string, inicioDoDiaIso: string): Promise<number> {
  const r = await db.from('dispatches').select('id', { count: 'exact', head: true }).eq('account_id', contaId).eq('status', 'enviado').gte('created_at', inicioDoDiaIso);
  checar(r);
  return (r as { count: number | null }).count ?? 0;
}
