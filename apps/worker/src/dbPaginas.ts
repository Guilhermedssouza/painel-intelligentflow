// Páginas Ponte (Fase 9B). Toda função recebe `contaId` e filtra por account_id, inclusive `paginaDaConta`, usada pelo
// redirecionador público: ela recebe a conta DO LINK, então uma página de outra conta nunca é servida.

import { randomBytes } from 'node:crypto';
import type { DadosPaginaPonte } from '@intelligentflow/core';
import { checar, UNICO_VIOLADO, type Db } from './db';

export interface LinhaPagina {
  id: string;
  title: string | null;
  body: string | null;
  image_url: string | null;
  button_text: string | null;
  theme: unknown;
  meta_pixel_id: string | null;
  ga_id: string | null;
  created_at: string;
}

const COLUNAS = 'id, title, body, image_url, button_text, theme, meta_pixel_id, ga_id, created_at';
export const MAX_PAGINAS_POR_CONTA = 50;

/** O slug de bridge_pages é obrigatório na tabela, mas não aparece na tela nesta fase. */
export const slugAutomatico = () => `p-${randomBytes(6).toString('base64url').replace(/[-_]/g, '').toLowerCase().padEnd(8, '0').slice(0, 8)}`;

export async function paginaDaConta(db: Db, contaId: string, id: string): Promise<LinhaPagina | null> {
  return checar(await db.from('bridge_pages').select(COLUNAS).eq('account_id', contaId).eq('id', id).maybeSingle()) as LinhaPagina | null;
}

export async function listarPaginas(db: Db, contaId: string): Promise<(LinhaPagina & { links_em_uso: number })[]> {
  const paginas = checar(await db.from('bridge_pages').select(COLUNAS).eq('account_id', contaId).order('created_at', { ascending: false }).limit(MAX_PAGINAS_POR_CONTA)) as LinhaPagina[];
  const links = checar(await db.from('smart_links').select('bridge_page_id').eq('account_id', contaId).limit(1000)) as { bridge_page_id: string | null }[];
  const uso = new Map<string, number>();
  for (const l of links) if (l.bridge_page_id) uso.set(l.bridge_page_id, (uso.get(l.bridge_page_id) ?? 0) + 1);
  return paginas.map((p) => ({ ...p, links_em_uso: uso.get(p.id) ?? 0 }));
}

/** Imagens que as páginas da conta usam hoje (para não apagar do Storage uma imagem ainda em uso). */
export async function imagensEmUso(db: Db, contaId: string): Promise<Set<string>> {
  const linhas = checar(await db.from('bridge_pages').select('image_url').eq('account_id', contaId).limit(MAX_PAGINAS_POR_CONTA)) as { image_url: string | null }[];
  return new Set(linhas.map((l) => l.image_url).filter((u): u is string => !!u));
}

export async function contarPaginas(db: Db, contaId: string): Promise<number> {
  const r = await db.from('bridge_pages').select('id', { count: 'exact', head: true }).eq('account_id', contaId);
  checar(r);
  return (r as { count?: number | null }).count ?? 0;
}

export async function criarPagina(db: Db, contaId: string, d: DadosPaginaPonte, agoraIso: string): Promise<LinhaPagina> {
  for (let tentativa = 0; ; tentativa++) {
    const r = await db
      .from('bridge_pages')
      .insert({ account_id: contaId, slug: slugAutomatico(), ...d, created_at: agoraIso })
      .select(COLUNAS)
      .single();
    if (r.error?.code === UNICO_VIOLADO && tentativa < 3) continue;
    return checar(r) as LinhaPagina;
  }
}

export async function atualizarPagina(db: Db, contaId: string, id: string, d: DadosPaginaPonte): Promise<LinhaPagina | null> {
  const r = await db.from('bridge_pages').update(d).eq('account_id', contaId).eq('id', id).select(COLUNAS).maybeSingle();
  return checar(r) as LinhaPagina | null;
}

/** Solta os links da página (voltam a ir direto) e só então apaga. Sem transação: se o delete falhar, os links já estão soltos. */
export async function excluirPagina(db: Db, contaId: string, id: string): Promise<boolean> {
  if (!(await paginaDaConta(db, contaId, id))) return false;
  checar(await db.from('smart_links').update({ bridge_page_id: null }).eq('account_id', contaId).eq('bridge_page_id', id));
  const r = await db.from('bridge_pages').delete().eq('account_id', contaId).eq('id', id).select('id');
  return (checar(r) as unknown[]).length > 0;
}
