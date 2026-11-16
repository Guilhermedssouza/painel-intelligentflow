// Devolução do plano pago depois do último dia do bônus (item 4c, H8).
//
// Quem garante que a conta não fica com os recursos do bônus é `planoEfetivo` (core), lido em `planoDaConta` e em
// `/assinatura`: no dia seguinte ao último dia a conta já vale o plano pago. Este job é a FAXINA que acerta o `plan_id`
// gravado (o que o painel e a lista do /admin leem) e registra `encerrar_bonus` no log.
//
// Idempotente e sem corrida: cada conta é gravada num único `update` guardado pelos valores lidos (`paid_plan_id`, `plan_id`
// e `bonus_ends_on < hoje`); rodar duas vezes, ou dois processos ao mesmo tempo, não grava nem registra nada em dobro.
// Roda no `tick` (que o pg-boss garante uma vez por minuto) no máximo uma vez por hora.

import { diaBrasiliaDe } from '@intelligentflow/core';
import { checar, type Db } from '../db';
import { log } from '../log';

const POR_PAGINA = 200;
const MAX_PAGINAS = 25;
const HORA_MS = 3_600_000;

interface ContaEmBonus {
  id: string;
  plan_id: string;
  paid_plan_id: string;
  bonus_ends_on: string;
}

/** Devolve o plano pago às contas cujo bônus terminou (último dia < hoje). Devolve quantas contas foram acertadas. */
export async function encerrarBonusVencidos(db: Db, agoraMs: number): Promise<{ encerradas: number }> {
  const hoje = diaBrasiliaDe(agoraMs);
  let encerradas = 0;
  const entradasLog: Record<string, unknown>[] = [];
  for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
    // `bonus_ends_on` só é preenchido com `paid_plan_id` (check do banco); `lt` já exclui o nulo.
    const lote = checar(await db.from('accounts').select('id, plan_id, paid_plan_id, bonus_ends_on').lt('bonus_ends_on', hoje).order('bonus_ends_on', { ascending: true }).limit(POR_PAGINA)) as ContaEmBonus[];
    if (lote.length === 0) break;
    let acertouAlguma = false;
    for (const c of lote) {
      if (!c.paid_plan_id) continue;
      const gravou = checar(
        await db
          .from('accounts')
          .update({ plan_id: c.paid_plan_id, paid_plan_id: null, bonus_ends_on: null })
          .eq('id', c.id)
          .eq('paid_plan_id', c.paid_plan_id)
          .eq('plan_id', c.plan_id)
          .lt('bonus_ends_on', hoje)
          .select('id'),
      ) as unknown[];
      if (gravou.length !== 1) continue;
      acertouAlguma = true;
      encerradas++;
      entradasLog.push({ actor_user_id: null, action: 'encerrar_bonus', target_account_id: c.id, target_user_id: null, detail: { plano_bonus: c.plan_id, plano_pago: c.paid_plan_id, bonus_ate: c.bonus_ends_on, origem: 'job' } });
    }
    // Se nada foi acertado neste lote (outro processo chegou antes), não há por que repetir a leitura.
    if (!acertouAlguma || lote.length < POR_PAGINA) break;
  }
  if (entradasLog.length) {
    // Uma só inserção para todas as contas. Se o log falhar, o plano já voltou: só registra o erro.
    try {
      checar(await db.from('admin_log').insert(entradasLog));
    } catch (e) {
      log.erro(`[bonus] não gravei o log de encerrar_bonus (${entradasLog.length} contas): ${(e as Error).message}`);
    }
    log.info(`[bonus] ${encerradas} conta(s) voltaram ao plano pago`);
  }
  return { encerradas };
}

/**
 * Versão para o `tick`: roda no primeiro tick de cada hora (e no primeiro depois de subir o processo). Se falhar, o erro sobe
 * (o `tick` registra) e a próxima chamada tenta de novo, sem esperar a hora seguinte.
 */
export function criarJobBonus(deps: { db: Db; agora: () => number }): () => Promise<{ encerradas: number } | null> {
  let ultimaHora = -1;
  return async () => {
    const agora = deps.agora();
    const hora = Math.floor(agora / HORA_MS);
    if (hora === ultimaHora) return null;
    const r = await encerrarBonusVencidos(deps.db, agora);
    ultimaHora = hora;
    return r;
  };
}
