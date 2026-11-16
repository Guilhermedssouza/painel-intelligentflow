// Situação da assinatura da conta lida do banco (item 4a). A regra é do core (situacaoAssinatura); aqui só se lê e se decide
// quem pode disparar. Conta suspensa e conta bloqueada por vencimento têm o mesmo efeito sobre disparo.

import { situacaoAssinatura, type SituacaoAssinatura } from '@intelligentflow/core';
import { checar, type Db } from './db';

export interface ContaAssinatura {
  suspensa: boolean;
  planId: string | null;
  situacao: SituacaoAssinatura;
}

export async function lerAssinatura(db: Db, contaId: string, agoraMs: number): Promise<ContaAssinatura> {
  const r = checar(await db.from('accounts').select('plan_id, plan_expires_on, suspended_at').eq('id', contaId).limit(1).maybeSingle()) as {
    plan_id?: string | null;
    plan_expires_on?: string | null;
    suspended_at?: string | null;
  } | null;
  return {
    suspensa: !!r?.suspended_at,
    planId: r?.plan_id ?? null,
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
