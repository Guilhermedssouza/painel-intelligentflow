// Gestão de clientes no /admin (item 4c, K): ficha, uso por conta e histórico. Só roda atrás de platform_admins
// (o middleware de /admin/* em rotas.ts). A ficha é dado pessoal: nenhuma rota do cliente a lê e nada aqui vai para o log
// (o log guarda só os NOMES dos campos alterados).

import { FICHA_VAZIA, descreverHistorico, type EntradaHistorico, type FichaCliente } from '@intelligentflow/core';
import { checar, type Db } from '../db';

interface LinhaFicha {
  account_id: string;
  full_name: string | null;
  whatsapp: string | null;
  contact_email: string | null;
  sale_origin: string | null;
  notes: string | null;
}

const COLUNAS_FICHA = 'account_id, full_name, whatsapp, contact_email, sale_origin, notes';
const LIMITE_FICHAS = 2000;

const daLinha = (l: LinhaFicha): FichaCliente => ({ nome: l.full_name ?? null, whatsapp: l.whatsapp ?? null, email_contato: l.contact_email ?? null, origem: l.sale_origin ?? null, notas: l.notes ?? null });

/** Todas as fichas numa consulta só (a lista não faz uma consulta por conta). */
export async function fichasDaPlataforma(db: Db): Promise<Map<string, FichaCliente>> {
  const linhas = (checar(await db.from('customer_profiles').select(COLUNAS_FICHA).limit(LIMITE_FICHAS)) as LinhaFicha[]) ?? [];
  return new Map(linhas.map((l) => [l.account_id, daLinha(l)]));
}

export async function fichaDaConta(db: Db, contaId: string): Promise<FichaCliente | null> {
  const l = checar(await db.from('customer_profiles').select(COLUNAS_FICHA).eq('account_id', contaId).maybeSingle()) as LinhaFicha | null;
  return l ? daLinha(l) : null;
}

export async function salvarFicha(db: Db, contaId: string, f: FichaCliente, atorId: string, agoraIso: string): Promise<void> {
  checar(
    await db.from('customer_profiles').upsert(
      { account_id: contaId, full_name: f.nome, whatsapp: f.whatsapp, contact_email: f.email_contato, sale_origin: f.origem, notes: f.notas, updated_by: atorId, updated_at: agoraIso },
      { onConflict: 'account_id' },
    ),
  );
}

export interface UsoDaConta {
  grupos: number;
  /** Posts enviados nos últimos 30 dias. */
  disparos_30d: number;
  whatsapp_conectado: boolean;
}

const TRINTA_DIAS_MS = 30 * 86_400_000;

/** Grupos, posts dos últimos 30 dias e WhatsApp de TODAS as contas, numa só chamada (função `admin_uso_por_conta`, migration 0033). */
export async function usoDasContas(db: Db, agoraMs: number): Promise<Map<string, UsoDaConta>> {
  const linhas = (checar(await db.rpc('admin_uso_por_conta', { p_desde: new Date(agoraMs - TRINTA_DIAS_MS).toISOString() })) as { account_id: string; grupos: number | string; disparos: number | string; whatsapp_conectado: boolean }[]) ?? [];
  // bigint volta como número ou texto, conforme o driver
  return new Map(linhas.map((l) => [l.account_id, { grupos: Number(l.grupos), disparos_30d: Number(l.disparos), whatsapp_conectado: l.whatsapp_conectado === true }]));
}

const LIMITE_HISTORICO = 200;

/** Histórico da conta a partir do admin_log: só as linhas DESTA conta, mais recentes primeiro (uma consulta). */
export async function historicoDaConta(db: Db, contaId: string): Promise<EntradaHistorico[]> {
  const linhas = (checar(
    await db.from('admin_log').select('action, created_at, detail').eq('target_account_id', contaId).order('created_at', { ascending: false }).limit(LIMITE_HISTORICO),
  ) as { action: string; created_at: string; detail: unknown }[]) ?? [];
  return linhas.map((l) => descreverHistorico(l));
}

export { FICHA_VAZIA };
