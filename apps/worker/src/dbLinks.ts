// Links Inteligentes (Fase 9A). Toda função recebe `contaId` (do JWT) e filtra por account_id,
// EXCETO `linkPorSlug` e `gravarClique`, usadas pelo redirecionador PÚBLICO (links/redirect.ts):
// o visitante não tem conta, o slug é a chave, e o que sai dali é só destino/rotação/UTM do link.

import type { CliqueParaGravar, DadosLink, TipoClique } from '@intelligentflow/core';
import { checar, ErroBanco, UNICO_VIOLADO, type Db } from './db';

export interface LinhaLink {
  id: string;
  slug: string;
  name: string | null;
  targets: unknown;
  rotation: string;
  utm: unknown;
  bridge_page_id: string | null;
  created_at: string;
}

const COLUNAS = 'id, slug, name, targets, rotation, utm, bridge_page_id, created_at';
export const MAX_LINKS_POR_CONTA = 200;

export async function linkPorSlug(db: Db, slug: string): Promise<Pick<LinhaLink, 'id' | 'targets' | 'rotation' | 'utm' | 'bridge_page_id'> & { account_id: string } | null> {
  return checar(await db.from('smart_links').select('id, account_id, targets, rotation, utm, bridge_page_id').eq('slug', slug).maybeSingle());
}

export async function gravarClique(db: Db, linkId: string, c: CliqueParaGravar, clicadoEm: string): Promise<void> {
  checar(await db.from('link_clicks').insert({ link_id: linkId, clicked_at: clicadoEm, ...c }));
}

export async function listarLinks(db: Db, contaId: string): Promise<LinhaLink[]> {
  const r = await db.from('smart_links').select(COLUNAS).eq('account_id', contaId).order('created_at', { ascending: false }).limit(MAX_LINKS_POR_CONTA);
  return checar(r) as LinhaLink[];
}

export async function linkDaConta(db: Db, contaId: string, id: string): Promise<LinhaLink | null> {
  return checar(await db.from('smart_links').select(COLUNAS).eq('account_id', contaId).eq('id', id).maybeSingle());
}

export async function contarLinks(db: Db, contaId: string): Promise<number> {
  const r = await db.from('smart_links').select('id', { count: 'exact', head: true }).eq('account_id', contaId);
  checar(r);
  return (r as { count?: number | null }).count ?? 0;
}

/** null = endereço já em uso (índice único). */
export async function criarLink(db: Db, contaId: string, d: DadosLink & { bridge_page_id?: string | null }, agoraIso: string): Promise<LinhaLink | null> {
  const r = await db
    .from('smart_links')
    .insert({ account_id: contaId, slug: d.slug, name: d.name, targets: d.targets, rotation: d.rotation, utm: d.utm, bridge_page_id: d.bridge_page_id ?? null, created_at: agoraIso })
    .select(COLUNAS)
    .single();
  if (r.error?.code === UNICO_VIOLADO) return null;
  return checar(r) as LinhaLink;
}

export async function atualizarLink(db: Db, contaId: string, id: string, d: Omit<DadosLink, 'slug'> & { bridge_page_id?: string | null }): Promise<LinhaLink | null> {
  const r = await db
    .from('smart_links')
    // bridge_page_id ausente = não mexe; null = tira a página ponte.
    .update({ name: d.name, targets: d.targets, rotation: d.rotation, utm: d.utm, ...(d.bridge_page_id !== undefined ? { bridge_page_id: d.bridge_page_id } : {}) })
    .eq('account_id', contaId)
    .eq('id', id)
    .select(COLUNAS)
    .maybeSingle();
  return checar(r) as LinhaLink | null;
}

export async function excluirLink(db: Db, contaId: string, id: string): Promise<boolean> {
  const r = await db.from('smart_links').delete().eq('account_id', contaId).eq('id', id).select('id');
  return (checar(r) as unknown[]).length > 0;
}

/**
 * Cliques de gente (device ≠ bot) do link, desde `deIso`. Por padrão conta VISITAS: o clique no botão da página ponte
 * (`kind = 'botao'`, migration 0022) só entra quando pedido, para não inflar os números que a tela já mostrava.
 */
export async function contarCliques(db: Db, linkId: string, deIso?: string, tipo: TipoClique = 'visita'): Promise<number> {
  let q = db.from('link_clicks').select('id', { count: 'exact', head: true }).eq('link_id', linkId).eq('kind', tipo).neq('device', 'bot');
  if (deIso) q = q.gte('clicked_at', deIso);
  const r = await q;
  checar(r);
  return (r as { count?: number | null }).count ?? 0;
}

export interface CliqueLido {
  clicked_at: string;
  utm: Record<string, string> | null;
  device: string | null;
}

const PAGINA = 1000;
const MAX_PAGINAS = 10;

/** Visitas de gente desde `deIso` (sem o clique do botão), em páginas de 1000 (limite do PostgREST). `truncado` se passar de 10 mil. */
export async function cliquesDoLink(db: Db, linkId: string, deIso: string): Promise<{ linhas: CliqueLido[]; truncado: boolean }> {
  const linhas: CliqueLido[] = [];
  for (let p = 0; p < MAX_PAGINAS; p++) {
    const r = await db
      .from('link_clicks')
      .select('clicked_at, utm, device')
      .eq('link_id', linkId)
      .eq('kind', 'visita')
      .neq('device', 'bot')
      .gte('clicked_at', deIso)
      .order('clicked_at', { ascending: false })
      .range(p * PAGINA, (p + 1) * PAGINA - 1);
    const lote = checar(r) as CliqueLido[];
    linhas.push(...lote);
    if (lote.length < PAGINA) return { linhas, truncado: false };
  }
  return { linhas, truncado: true };
}

export { ErroBanco };
