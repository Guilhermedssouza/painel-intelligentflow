// Rotas autenticadas dos Links Inteligentes. A conta vem SEMPRE de contaDaRequisicao(c); o navegador não grava direto
// (smart_links tem escrita revogada na migration 0011).
//
// GET    /links             lista, com cliques hoje / 7 dias / total (sem robôs)
// POST   /links             criar
// POST   /links/:id         salvar (nome, destinos, rotação, UTM; o endereço não muda depois de criado)
// DELETE /links/:id         excluir (os cliques vão junto)
// GET    /links/:id/stats   últimos 7 dias: série por dia, por utm_source e por dispositivo (só visitas) + cliques no botão da página ponte

import { contarPor, inicioDiaBrtIso, serieSeteDias, validarLink } from '@intelligentflow/core';
import { Hono } from 'hono';
import { contaDaRequisicao, type ComConta } from '../conta';
import type { Db } from '../db';
import { atualizarLink, cliquesDoLink, contarCliques, contarLinks, criarLink, excluirLink, linkDaConta, listarLinks, MAX_LINKS_POR_CONTA } from '../dbLinks';
import { paginaDaConta } from '../dbPaginas';
import { ehUuid } from '../uuid';

export interface DepsRotasLinks {
  db: Db;
  agora: () => number;
  /** Host público do redirecionador (LINKS_HOST); o painel monta o link completo com ele. */
  linksHost?: string;
}

const MAX_CORPO = 16 * 1024;
const NAO_ACHEI = { ok: false, erro: 'Link não encontrado.' };

export function rotasLinks(deps: DepsRotasLinks): Hono<ComConta> {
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

  /** undefined = campo ausente; null = sem página; string = página DA MESMA CONTA (senão, erro). */
  const lerPagina = async (contaId: string, corpo: unknown): Promise<{ ok: true; id: string | null | undefined } | { ok: false; erro: string }> => {
    const v = corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>).bridge_page_id : undefined;
    if (v === undefined) return { ok: true, id: undefined };
    if (v === null || v === '') return { ok: true, id: null };
    if (typeof v !== 'string' || !ehUuid(v) || !(await paginaDaConta(deps.db, contaId, v))) return { ok: false, erro: 'Página ponte não encontrada.' };
    return { ok: true, id: v };
  };

  app.get('/links', async (c) => {
    const contaId = contaDaRequisicao(c);
    const links = await listarLinks(deps.db, contaId);
    const agora = deps.agora();
    const hoje = inicioDiaBrtIso(agora, 0);
    const semana = inicioDiaBrtIso(agora, 6);
    const itens = await Promise.all(
      links.map(async (l) => {
        const [h, s, t] = await Promise.all([contarCliques(deps.db, l.id, hoje), contarCliques(deps.db, l.id, semana), contarCliques(deps.db, l.id)]);
        return { ...l, cliques: { hoje: h, sete_dias: s, total: t } };
      }),
    );
    return c.json({ ok: true, host: deps.linksHost ?? null, links: itens });
  });

  app.post('/links', async (c) => {
    const contaId = contaDaRequisicao(c);
    const corpo = await lerCorpo(c.req.raw);
    const r = validarLink(corpo, { exigirSlug: true });
    if (!r.ok) return c.json({ ok: false, erro: r.erro }, 400);
    const pg = await lerPagina(contaId, corpo);
    if (!pg.ok) return c.json({ ok: false, erro: pg.erro }, 400);
    if ((await contarLinks(deps.db, contaId)) >= MAX_LINKS_POR_CONTA) {
      return c.json({ ok: false, erro: `Limite de ${MAX_LINKS_POR_CONTA} links por conta atingido. Exclua algum para criar outro.` }, 409);
    }
    const link = await criarLink(deps.db, contaId, { ...r.dados, slug: r.dados.slug!, bridge_page_id: pg.id }, new Date(deps.agora()).toISOString());
    if (!link) return c.json({ ok: false, erro: 'Esse endereço já está em uso. Escolha outro.' }, 409);
    return c.json({ ok: true, link }, 201);
  });

  app.post('/links/:id', async (c) => {
    const contaId = contaDaRequisicao(c);
    const id = c.req.param('id');
    if (!ehUuid(id)) return c.json(NAO_ACHEI, 404);
    const corpo = await lerCorpo(c.req.raw);
    const r = validarLink(corpo, { exigirSlug: false });
    if (!r.ok) return c.json({ ok: false, erro: r.erro }, 400);
    const pg = await lerPagina(contaId, corpo);
    if (!pg.ok) return c.json({ ok: false, erro: pg.erro }, 400);
    const link = await atualizarLink(deps.db, contaId, id, { ...r.dados, bridge_page_id: pg.id });
    if (!link) return c.json(NAO_ACHEI, 404);
    return c.json({ ok: true, link });
  });

  app.delete('/links/:id', async (c) => {
    const contaId = contaDaRequisicao(c);
    const id = c.req.param('id');
    if (!ehUuid(id) || !(await excluirLink(deps.db, contaId, id))) return c.json(NAO_ACHEI, 404);
    return c.json({ ok: true });
  });

  app.get('/links/:id/stats', async (c) => {
    const contaId = contaDaRequisicao(c);
    const id = c.req.param('id');
    if (!ehUuid(id)) return c.json(NAO_ACHEI, 404);
    const link = await linkDaConta(deps.db, contaId, id); // confere o dono ANTES de ler os cliques
    if (!link) return c.json(NAO_ACHEI, 404);
    const agora = deps.agora();
    const desde = inicioDiaBrtIso(agora, 6);
    const [{ linhas, truncado }, botao] = await Promise.all([cliquesDoLink(deps.db, link.id, desde), contarCliques(deps.db, link.id, desde, 'botao')]);
    return c.json({
      ok: true,
      link,
      serie: serieSeteDias(linhas.map((l) => l.clicked_at), agora),
      total: linhas.length,
      por_origem: contarPor(linhas, (l) => l.utm?.utm_source, '(sem origem)'),
      por_dispositivo: contarPor(linhas, (l) => l.device, '(desconhecido)'),
      // Cliques no botão da página ponte nos mesmos 7 dias, sem robôs. Fora de `total`, da série e das quebras.
      botao,
      truncado,
    });
  });

  return app;
}
