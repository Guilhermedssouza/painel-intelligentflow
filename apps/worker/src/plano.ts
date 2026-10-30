// Plano da conta, lido no servidor para aplicar os limites (Fase 10, parte de código — 30/10/2026).

import { PLANO_RESTRITO, type LimitesPlano } from '@intelligentflow/core';
import { checar, type Db } from './db';

/** Limites do plano da conta. Conta ou plano não encontrado → o plano mais restrito (nunca ilimitado por engano). */
export async function planoDaConta(db: Db, contaId: string): Promise<LimitesPlano> {
  const conta = checar(await db.from('accounts').select('plan_id').eq('id', contaId).limit(1).maybeSingle()) as { plan_id: string | null } | null;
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
