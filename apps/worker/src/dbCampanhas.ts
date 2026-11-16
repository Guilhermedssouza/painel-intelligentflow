// Campanhas sem Meta. Toda função recebe `contaId` (do JWT) e filtra por account_id. As leituras de cliques recebem
// o id de um link que a rota JÁ conferiu ser da conta (link_clicks não tem account_id), como em dbLinks.ts.

import type { DadosCampanha, DadosGasto, TipoClique } from '@intelligentflow/core';
import { MAX_CAMPANHAS_POR_CONTA, MAX_LANCAMENTOS_POR_CAMPANHA } from '@intelligentflow/core';
import { checar, type Db } from './db';

export interface LinhaCampanha {
  id: string;
  name: string;
  smart_link_id: string | null;
  destination_ids: string[];
  starts_on: string;
  ends_on: string;
  created_at: string;
}

export interface LinhaGasto {
  id: string;
  day: string | null;
  amount_cents: number;
  created_at: string;
}

const COLUNAS = 'id, name, smart_link_id, destination_ids, starts_on, ends_on, created_at';
const COLUNAS_GASTO = 'id, day, amount_cents, created_at';

export async function listarCampanhas(db: Db, contaId: string): Promise<LinhaCampanha[]> {
  return checar(await db.from('campaigns').select(COLUNAS).eq('account_id', contaId).order('created_at', { ascending: false }).limit(MAX_CAMPANHAS_POR_CONTA)) as LinhaCampanha[];
}

export async function campanhaDaConta(db: Db, contaId: string, id: string): Promise<LinhaCampanha | null> {
  return checar(await db.from('campaigns').select(COLUNAS).eq('account_id', contaId).eq('id', id).maybeSingle()) as LinhaCampanha | null;
}

export async function contarCampanhas(db: Db, contaId: string): Promise<number> {
  const r = await db.from('campaigns').select('id', { count: 'exact', head: true }).eq('account_id', contaId);
  checar(r);
  return (r as { count?: number | null }).count ?? 0;
}

export async function criarCampanha(db: Db, contaId: string, d: DadosCampanha, agoraIso: string): Promise<LinhaCampanha> {
  return checar(await db.from('campaigns').insert({ account_id: contaId, ...d, created_at: agoraIso }).select(COLUNAS).single()) as LinhaCampanha;
}

export async function atualizarCampanha(db: Db, contaId: string, id: string, d: DadosCampanha): Promise<LinhaCampanha | null> {
  return checar(await db.from('campaigns').update({ ...d }).eq('account_id', contaId).eq('id', id).select(COLUNAS).maybeSingle()) as LinhaCampanha | null;
}

/** Os lançamentos vão junto (cascade no banco; aqui também, para não depender só dele). */
export async function excluirCampanha(db: Db, contaId: string, id: string): Promise<boolean> {
  checar(await db.from('campaign_spend').delete().eq('account_id', contaId).eq('campaign_id', id));
  const r = await db.from('campaigns').delete().eq('account_id', contaId).eq('id', id).select('id');
  return (checar(r) as unknown[]).length > 0;
}

// ---------------------------------------------------------------- gasto

export async function gastosDaCampanha(db: Db, contaId: string, campanhaId: string): Promise<LinhaGasto[]> {
  const r = await db
    .from('campaign_spend')
    .select(COLUNAS_GASTO)
    .eq('account_id', contaId)
    .eq('campaign_id', campanhaId)
    .order('created_at', { ascending: false })
    .limit(MAX_LANCAMENTOS_POR_CAMPANHA);
  return checar(r) as LinhaGasto[];
}

export async function lancarGasto(db: Db, contaId: string, campanhaId: string, d: DadosGasto, agoraIso: string): Promise<LinhaGasto> {
  const r = await db
    .from('campaign_spend')
    .insert({ account_id: contaId, campaign_id: campanhaId, day: d.day, amount_cents: d.amount_cents, created_at: agoraIso })
    .select(COLUNAS_GASTO)
    .single();
  return checar(r) as LinhaGasto;
}

export async function excluirGasto(db: Db, contaId: string, campanhaId: string, gastoId: string): Promise<boolean> {
  const r = await db.from('campaign_spend').delete().eq('account_id', contaId).eq('campaign_id', campanhaId).eq('id', gastoId).select('id');
  return (checar(r) as unknown[]).length > 0;
}

// ---------------------------------------------------------------- cliques e entradas na janela [de, ate)

const PAGINA = 1000;
const MAX_PAGINAS = 20;

export interface Instantes {
  instantes: string[];
  /** Passou de 20 mil linhas: o número mostrado é um piso. */
  truncado: boolean;
}

async function paginar(consulta: (de: number, ate: number) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>, coluna: string): Promise<Instantes> {
  const instantes: string[] = [];
  for (let p = 0; p < MAX_PAGINAS; p++) {
    const lote = checar(await consulta(p * PAGINA, (p + 1) * PAGINA - 1)) as Record<string, string>[];
    for (const l of lote) instantes.push(l[coluna]!);
    if (lote.length < PAGINA) return { instantes, truncado: false };
  }
  return { instantes, truncado: true };
}

/** Cliques de gente (sem robôs) de UM tipo, do link, em [deIso, ateIso). Visita e botão nunca se misturam. */
export async function cliquesNaJanela(db: Db, linkId: string, tipo: TipoClique, deIso: string, ateIso: string): Promise<Instantes> {
  return paginar(
    (a, b) =>
      db.from('link_clicks').select('clicked_at').eq('link_id', linkId).eq('kind', tipo).neq('device', 'bot').gte('clicked_at', deIso).lt('clicked_at', ateIso).order('clicked_at').range(a, b),
    'clicked_at',
  );
}

/** Entradas (`action = 'entrou'`) dos grupos dados, da conta, em [deIso, ateIso). */
export async function entradasNaJanela(db: Db, contaId: string, destinos: readonly string[], deIso: string, ateIso: string): Promise<Instantes> {
  if (!destinos.length) return { instantes: [], truncado: false };
  return paginar(
    (a, b) =>
      db
        .from('group_member_events')
        .select('at')
        .eq('account_id', contaId)
        .in('destination_id', [...destinos])
        .eq('action', 'entrou')
        .gte('at', deIso)
        .lt('at', ateIso)
        .order('at')
        .range(a, b),
    'at',
  );
}

/** Instante do evento mais antigo gravado do grupo (qualquer ação): desde quando o Monitoramento tem dados dele. */
export async function primeiroEventoDoGrupo(db: Db, contaId: string, destinoId: string): Promise<string | null> {
  const r = await db.from('group_member_events').select('at').eq('account_id', contaId).eq('destination_id', destinoId).order('at').limit(1).maybeSingle();
  return (checar(r) as { at: string } | null)?.at ?? null;
}

export async function contarGastos(db: Db, contaId: string, campanhaId: string): Promise<number> {
  const r = await db.from('campaign_spend').select('id', { count: 'exact', head: true }).eq('account_id', contaId).eq('campaign_id', campanhaId);
  checar(r);
  return (r as { count?: number | null }).count ?? 0;
}
