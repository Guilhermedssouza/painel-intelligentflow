// Histórico (docs/01-ESPECIFICACAO-TELAS.md §17): dispatches da conta, filtros e paginação no servidor.
// POST /history { de?, ate?, marketplace?, group_id?, status?, origem?, pagina?, por_pagina? }

import { ehOrigemItem, MARKETPLACE_IDS, type OrigemItem } from '@intelligentflow/core';
import { Hono } from 'hono';
import { contaDaRequisicao, type ComConta } from '../conta';
import type { Db } from '../db';
import { historico, type FiltroHistorico } from '../dbFila';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const POR_PAGINA_PADRAO = 25;
export const POR_PAGINA_MAX = 100;

function dataIso(v: unknown): string | null | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string') return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function rotasHistorico(deps: { db: Db }): Hono<ComConta> {
  const app = new Hono<ComConta>();

  app.post('/history', async (c) => {
    const contaId = contaDaRequisicao(c);
    const b = ((await c.req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;

    const de = dataIso(b.de);
    const ate = dataIso(b.ate);
    if (de === null || ate === null) return c.json({ ok: false, erro: 'Período inválido.' }, 400);
    if (b.marketplace != null && b.marketplace !== '' && !(MARKETPLACE_IDS as readonly string[]).includes(String(b.marketplace))) {
      return c.json({ ok: false, erro: 'Loja inválida.' }, 400);
    }
    if (b.group_id != null && b.group_id !== '' && !UUID.test(String(b.group_id))) return c.json({ ok: false, erro: 'Grupo inválido.' }, 400);
    if (b.status != null && b.status !== '' && b.status !== 'enviado' && b.status !== 'falhou') return c.json({ ok: false, erro: 'Status inválido.' }, 400);

    if (b.origem != null && b.origem !== '' && !ehOrigemItem(b.origem)) return c.json({ ok: false, erro: 'Origem inválida.' }, 400);

    const filtro: FiltroHistorico = {
      de,
      ate,
      marketplace: b.marketplace ? String(b.marketplace) : undefined,
      groupId: b.group_id ? String(b.group_id) : undefined,
      origem: b.origem ? (b.origem as OrigemItem) : undefined,
      status: b.status ? (b.status as 'enviado' | 'falhou') : undefined,
    };
    const pagina = Math.max(1, Math.floor(Number(b.pagina) || 1));
    const porPagina = Math.min(POR_PAGINA_MAX, Math.max(1, Math.floor(Number(b.por_pagina) || POR_PAGINA_PADRAO)));

    const r = await historico(deps.db, contaId, filtro, pagina, porPagina);
    return c.json({ ok: true, pagina, por_pagina: porPagina, total: r.total, paginas: Math.max(1, Math.ceil(r.total / porPagina)), linhas: r.linhas });
  });

  return app;
}
