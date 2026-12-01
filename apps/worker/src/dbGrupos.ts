// Grupos de disparo (dispatch_groups + dispatch_group_destinations). Mesma regra de src/db.ts:
// TODA função recebe `contaId` (do JWT) e filtra por account_id. dispatch_group_destinations não tem
// account_id: o acesso passa SEMPRE pelo grupo, que é conferido contra a conta antes.

import type { DadosGrupo, LinhaGrupo, Marketplace } from '@intelligentflow/core';
import { checar, type Db, type Destino } from './db';

/** Lojas com credencial 'conectado' na conta. */
export async function marketplacesConectados(db: Db, contaId: string): Promise<Marketplace[]> {
  const r = await db.from('marketplace_credentials').select('marketplace').eq('account_id', contaId).eq('status', 'conectado');
  return (checar(r) as { marketplace: Marketplace }[]).map((l) => l.marketplace);
}

/** Ids dos destinos ATIVOS da conta. Destino de outra conta nunca entra aqui. */
export async function destinosAtivosIds(db: Db, contaId: string): Promise<Set<string>> {
  const r = await db.from('destinations').select('id').eq('account_id', contaId).eq('active', true);
  return new Set((checar(r) as { id: string }[]).map((l) => l.id));
}

export async function grupoDaConta(db: Db, contaId: string, id: string): Promise<LinhaGrupo | null> {
  const r = await db.from('dispatch_groups').select('*').eq('account_id', contaId).eq('id', id).maybeSingle();
  return checar(r) as LinhaGrupo | null;
}

/** Lê só id e peak_hours do grupo (CORTE_COLUNAS): configDaAutomacao usa apenas peak_hours. */
export async function peakHoursDoGrupo(db: Db, contaId: string, id: string): Promise<number[] | null> {
  const r = checar(await db.from('dispatch_groups').select('id, peak_hours').eq('account_id', contaId).eq('id', id).maybeSingle()) as { id: string; peak_hours: number[] } | null;
  return r?.peak_hours ?? null;
}

/** Destinos do grupo (ativos e inativos), já filtrados pela conta. */
export async function destinosDoGrupo(db: Db, contaId: string, groupId: string): Promise<Destino[]> {
  if (!(await grupoDaConta(db, contaId, groupId))) return [];
  const ligacoes = checar(await db.from('dispatch_group_destinations').select('destination_id').eq('group_id', groupId)) as {
    destination_id: string;
  }[];
  if (!ligacoes.length) return [];
  const r = await db
    .from('destinations')
    .select('id, channel, external_id, name, active')
    .eq('account_id', contaId)
    .in('id', ligacoes.map((l) => l.destination_id));
  return checar(r) as Destino[];
}

async function trocarDestinos(db: Db, groupId: string, destinos: string[]): Promise<void> {
  checar(await db.from('dispatch_group_destinations').delete().eq('group_id', groupId));
  if (destinos.length) {
    checar(await db.from('dispatch_group_destinations').insert(destinos.map((d) => ({ group_id: groupId, destination_id: d }))));
  }
}

export async function criarGrupo(db: Db, contaId: string, dados: DadosGrupo, destinos: string[], agoraIso: string): Promise<LinhaGrupo> {
  const r = await db
    .from('dispatch_groups')
    .insert({ ...dados, account_id: contaId, created_at: agoraIso, updated_at: agoraIso })
    .select('*')
    .single();
  const grupo = checar(r) as LinhaGrupo;
  try {
    await trocarDestinos(db, grupo.id, destinos);
  } catch (e) {
    // Sem os destinos o grupo não vale nada: desfaz (melhor esforço) e devolve o erro.
    await db.from('dispatch_groups').delete().eq('account_id', contaId).eq('id', grupo.id);
    throw e;
  }
  return grupo;
}

/** null = grupo não existe nesta conta. */
export async function atualizarGrupo(
  db: Db,
  contaId: string,
  id: string,
  dados: DadosGrupo,
  destinos: string[],
  agoraIso: string,
): Promise<LinhaGrupo | null> {
  const r = await db
    .from('dispatch_groups')
    .update({ ...dados, updated_at: agoraIso })
    .eq('account_id', contaId)
    .eq('id', id)
    .select('*');
  const linhas = checar(r) as LinhaGrupo[];
  if (!linhas.length) return null;
  await trocarDestinos(db, id, destinos);
  return linhas[0]!;
}

export async function trocarAtivoGrupo(db: Db, contaId: string, id: string, ativo: boolean, agoraIso: string): Promise<boolean> {
  const r = await db.from('dispatch_groups').update({ active: ativo, updated_at: agoraIso }).eq('account_id', contaId).eq('id', id).select('id');
  return (checar(r) as unknown[]).length > 0;
}

export async function excluirGrupo(db: Db, contaId: string, id: string): Promise<boolean> {
  if (!(await grupoDaConta(db, contaId, id))) return false;
  checar(await db.from('dispatch_group_destinations').delete().eq('group_id', id));
  const r = await db.from('dispatch_groups').delete().eq('account_id', contaId).eq('id', id).select('id');
  return (checar(r) as unknown[]).length > 0;
}

/** Ids dos destinos ligados ao grupo (para o formulário de edição e para duplicar). */
export async function idsDestinosDoGrupo(db: Db, contaId: string, groupId: string): Promise<string[]> {
  return (await destinosDoGrupo(db, contaId, groupId)).map((d) => d.id);
}
