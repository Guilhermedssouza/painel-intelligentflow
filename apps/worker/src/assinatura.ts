// Situação da assinatura da conta lida do banco (item 4a). A regra é do core (situacaoAssinatura); aqui só se lê e se decide
// quem pode disparar. Conta suspensa e conta bloqueada por vencimento têm o mesmo efeito sobre disparo.

import { diaBrasiliaDe, planoEfetivo, planoPago, situacaoAssinatura, type SituacaoAssinatura } from '@intelligentflow/core';
import { checar, type Db } from './db';

export interface ContaAssinatura {
  suspensa: boolean;
  /** `plan_id` gravado (durante o bônus é o plano do bônus). */
  planId: string | null;
  /** Plano que vale agora (item 4c): o do bônus enquanto dura; o pago depois do último dia. */
  planoEfetivoId: string | null;
  /** Plano pago (o do bônus fica de fora). */
  planoPagoId: string | null;
  paidPlanId: string | null;
  bonusEndsOn: string | null;
  bonusUsedAt: string | null;
  situacao: SituacaoAssinatura;
}

export async function lerAssinatura(db: Db, contaId: string, agoraMs: number): Promise<ContaAssinatura> {
  const r = checar(await db.from('accounts').select('plan_id, plan_expires_on, suspended_at, paid_plan_id, bonus_ends_on, bonus_used_at').eq('id', contaId).limit(1).maybeSingle()) as {
    plan_id?: string | null;
    plan_expires_on?: string | null;
    suspended_at?: string | null;
    paid_plan_id?: string | null;
    bonus_ends_on?: string | null;
    bonus_used_at?: string | null;
  } | null;
  const bonus = { planId: r?.plan_id ?? null, paidPlanId: r?.paid_plan_id ?? null, bonusEndsOn: r?.bonus_ends_on ?? null, bonusUsedAt: r?.bonus_used_at ?? null };
  const hoje = diaBrasiliaDe(agoraMs);
  return {
    suspensa: !!r?.suspended_at,
    planId: r?.plan_id ?? null,
    planoEfetivoId: planoEfetivo(bonus, hoje),
    planoPagoId: planoPago(bonus, hoje),
    paidPlanId: bonus.paidPlanId,
    bonusEndsOn: bonus.bonusEndsOn,
    bonusUsedAt: bonus.bonusUsedAt,
    situacao: situacaoAssinatura({ planId: r?.plan_id ?? null, vencimento: r?.plan_expires_on }, agoraMs),
  };
}

export type MotivoSemDisparo = 'suspensa' | 'bloqueada';

/** null = a conta pode disparar. Suspensa ou assinatura bloqueada: nada sai (rodada, transmissão agendada, convite). */
export async function motivoSemDisparo(db: Db, contaId: string, agoraMs: number): Promise<MotivoSemDisparo | null> {
  const a = await lerAssinatura(db, contaId, agoraMs);
  if (a.suspensa) return 'suspensa';
  if (a.situacao.estado === 'bloqueada') return 'bloqueada';
  return null;
}
