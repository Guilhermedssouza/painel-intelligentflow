// Rotas autenticadas das Páginas Ponte. A conta vem SEMPRE de contaDaRequisicao(c); o navegador não grava direto
// (bridge_pages tem escrita revogada na migration 0013).
//
// GET    /paginas-ponte        lista, com quantos links usam cada página
// POST   /paginas-ponte        criar
// POST   /paginas-ponte/:id    salvar
// DELETE /paginas-ponte/:id    excluir (os links que a usam voltam a ir direto ao destino)

import { validarPaginaPonte } from '@intelligentflow/core';
import { Hono } from 'hono';
import { contaDaRequisicao, type ComConta } from '../conta';
import type { Db } from '../db';
import { atualizarPagina, contarPaginas, criarPagina, excluirPagina, listarPaginas, MAX_PAGINAS_POR_CONTA } from '../dbPaginas';
import { ehUuid } from '../uuid';

export interface DepsRotasPaginas {
  db: Db;
  agora: () => number;
}

const MAX_CORPO = 16 * 1024;
const NAO_ACHEI = { ok: false, erro: 'Página não encontrada.' };

export function rotasPaginasPonte(deps: DepsRotasPaginas): Hono<ComConta> {
  const app = new Hono<ComConta>();

  const lerCorpo = async (req: Request): Promise<unknown> => {
    const texto = await req.text();
    if (texto.length > MAX_CORPO) return null;
    try {
      return JSON.parse(texto);
    } catch {
      return null;
    }
  };

  app.get('/paginas-ponte', async (c) => c.json({ ok: true, paginas: await listarPaginas(deps.db, contaDaRequisicao(c)) }));

  app.post('/paginas-ponte', async (c) => {
    const contaId = contaDaRequisicao(c);
    const r = validarPaginaPonte(await lerCorpo(c.req.raw));
    if (!r.ok) return c.json({ ok: false, erro: r.erro }, 400);
    if ((await contarPaginas(deps.db, contaId)) >= MAX_PAGINAS_POR_CONTA) {
      return c.json({ ok: false, erro: `Limite de ${MAX_PAGINAS_POR_CONTA} páginas por conta atingido. Exclua alguma para criar outra.` }, 409);
    }
    return c.json({ ok: true, pagina: await criarPagina(deps.db, contaId, r.valor, new Date(deps.agora()).toISOString()) }, 201);
  });

  app.post('/paginas-ponte/:id', async (c) => {
    const contaId = contaDaRequisicao(c);
    const id = c.req.param('id');
    if (!ehUuid(id)) return c.json(NAO_ACHEI, 404);
    const r = validarPaginaPonte(await lerCorpo(c.req.raw));
    if (!r.ok) return c.json({ ok: false, erro: r.erro }, 400);
    const pagina = await atualizarPagina(deps.db, contaId, id, r.valor);
    if (!pagina) return c.json(NAO_ACHEI, 404);
    return c.json({ ok: true, pagina });
  });

  app.delete('/paginas-ponte/:id', async (c) => {
    const contaId = contaDaRequisicao(c);
    const id = c.req.param('id');
    if (!ehUuid(id) || !(await excluirPagina(deps.db, contaId, id))) return c.json(NAO_ACHEI, 404);
    return c.json({ ok: true });
  });

  return app;
}
