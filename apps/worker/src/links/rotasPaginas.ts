// Rotas autenticadas das Páginas Ponte. A conta vem SEMPRE de contaDaRequisicao(c); o navegador não grava direto
// (bridge_pages tem escrita revogada na migration 0013).
//
// GET    /paginas-ponte        lista, com quantos links usam cada página
// POST   /paginas-ponte        criar
// POST   /paginas-ponte/:id    salvar
// DELETE /paginas-ponte/:id    excluir (os links que a usam voltam a ir direto ao destino)
// POST   /imagens-ponte         enviar a imagem da página (corpo = os bytes do arquivo; PNG/JPG/WebP até 1 MB). Devolve { url }

import { randomUUID } from 'node:crypto';
import { BUCKET_IMAGENS_PONTE, caminhoDaUrlDaConta, caminhoImagemPonte, MAX_IMAGENS_POR_CONTA, validarEnvioImagem, validarPaginaPonte } from '@intelligentflow/core';
import { Hono } from 'hono';
import { contaDaRequisicao, type ComConta } from '../conta';
import type { Db } from '../db';
import { atualizarPagina, contarPaginas, criarPagina, excluirPagina, imagensEmUso, listarPaginas, MAX_PAGINAS_POR_CONTA, paginaDaConta } from '../dbPaginas';
import { redigirTexto } from '../log';
import { ehUuid } from '../uuid';
import type { ArmazenamentoImagens } from './armazenamento';

export interface DepsRotasPaginas {
  db: Db;
  agora: () => number;
  /** Sem ele, o envio de imagem responde 503 e o campo de link segue funcionando. */
  armazenamento?: ArmazenamentoImagens;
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

  /**
   * Apaga do Storage as imagens que a conta enviou e nenhuma página usa mais. Só toca em arquivo da PRÓPRIA pasta da conta
   * (caminhoDaUrlDaConta) e nunca derruba a requisição: se falhar, a imagem fica e a limpeza da cota recolhe depois.
   */
  const apagarImagensSoltas = async (contaId: string, urls: (string | null | undefined)[]) => {
    const { armazenamento } = deps;
    if (!armazenamento) return;
    try {
      const emUso = await imagensEmUso(deps.db, contaId);
      for (const url of new Set(urls)) {
        const caminho = caminhoDaUrlDaConta(url, armazenamento.supabaseUrl, contaId);
        if (caminho && url && !emUso.has(url)) await armazenamento.remover(caminho);
      }
    } catch (e) {
      console.error(redigirTexto(`[worker] limpeza de imagem da página ponte falhou: ${(e as Error).message}`));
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
    const antes = await paginaDaConta(deps.db, contaId, id);
    const pagina = await atualizarPagina(deps.db, contaId, id, r.valor);
    if (!pagina) return c.json(NAO_ACHEI, 404);
    if (antes?.image_url && antes.image_url !== pagina.image_url) await apagarImagensSoltas(contaId, [antes.image_url]);
    return c.json({ ok: true, pagina });
  });

  app.delete('/paginas-ponte/:id', async (c) => {
    const contaId = contaDaRequisicao(c);
    const id = c.req.param('id');
    if (!ehUuid(id)) return c.json(NAO_ACHEI, 404);
    const antes = await paginaDaConta(deps.db, contaId, id);
    if (!antes || !(await excluirPagina(deps.db, contaId, id))) return c.json(NAO_ACHEI, 404);
    await apagarImagensSoltas(contaId, [antes.image_url]);
    return c.json({ ok: true });
  });

  app.post('/imagens-ponte', async (c) => {
    const { armazenamento } = deps;
    if (!armazenamento) return c.json({ ok: false, erro: 'O envio de imagem não está disponível agora. Cole o link de uma imagem enquanto isso.' }, 503);
    const contaId = contaDaRequisicao(c);
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const r = validarEnvioImagem(bytes);
    if (!r.ok) return c.json({ ok: false, erro: r.erro }, r.erro.startsWith('A imagem pode') ? 413 : 400);

    // Cota: ao chegar no limite, recolhe as imagens enviadas e abandonadas (nenhuma página usa) das mais antigas para as mais novas.
    let existentes = await armazenamento.listar(contaId);
    if (existentes.length >= MAX_IMAGENS_POR_CONTA) {
      const emUso = await imagensEmUso(deps.db, contaId);
      const soltas = existentes.filter((o) => !emUso.has(`${armazenamento.supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${BUCKET_IMAGENS_PONTE}/${o.caminho}`));
      for (const o of soltas.slice(0, existentes.length - MAX_IMAGENS_POR_CONTA + 1)) await armazenamento.remover(o.caminho);
      existentes = await armazenamento.listar(contaId);
      if (existentes.length >= MAX_IMAGENS_POR_CONTA) {
        return c.json({ ok: false, erro: `Limite de ${MAX_IMAGENS_POR_CONTA} imagens por conta atingido. Troque ou exclua imagens de páginas que você não usa mais.` }, 409);
      }
    }

    const url = await armazenamento.enviar(caminhoImagemPonte(contaId, randomUUID(), r.valor.ext), bytes, r.valor.tipo);
    return c.json({ ok: true, url }, 201);
  });

  return app;
}
