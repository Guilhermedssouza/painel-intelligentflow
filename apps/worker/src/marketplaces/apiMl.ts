// API OFICIAL do Mercado Livre, só para CONFERIR o preço de item de catálogo antes de postar (Fase 7A.7, 17/11/2026).
// A descoberta das ofertas continua vindo do hub por scraping com a sessão do dono; aqui entra só o PREÇO.
//
// Credencial do SISTEMA (não por conta): os dados de catálogo são públicos e uma app serve todas as contas. Vem do ambiente do
// worker, como a CREDENTIALS_KEY: MELI_API_CLIENT_ID e MELI_API_CLIENT_SECRET. Nunca vai para o log nem para o banco.
//
// Endereços (os três, testados pelo dono na VPS em 17/11/2026; nenhum outro é usado aqui):
//   POST https://api.mercadolibre.com/oauth/token                  grant_type=client_credentials → { access_token, expires_in: 21600 }
//   GET  https://api.mercadolibre.com/products/{catalog_product_id}/items  → { paging: { total }, results: [{ item_id, seller_id,
//        price, original_price, currency_id, condition, listing_type_id, shipping }] }   (Authorization: Bearer <token>)
//   NÃO usar: GET /items/{id} (403 com token de aplicação) nem GET /products/{id} (buy_box_winner vem null).
//
// NÃO CONFIRMADO (o dono testou, mas não me disse o formato exato da chamada): enviamos o corpo do token como
// `application/x-www-form-urlencoded` (padrão OAuth2). Se o ML exigir JSON, só `pedirToken` muda.
// LIMITE: a resposta é uma página (paging.total pode ser maior que results.length). Não pedimos as outras páginas (não há como
// confirmar o parâmetro sem inventar): anúncio que não está na 1ª página é tratado como "não conferido" e o item é descartado.

import { type AnuncioCatalogoApi } from '@intelligentflow/core';
import { log } from '../log';
import { chamarJson } from './http';
import { ErroMarketplace, type FetchFn } from './tipos';

export const URL_TOKEN_API_ML = 'https://api.mercadolibre.com/oauth/token';
export const urlItensDoProduto = (idProduto: string): string => `https://api.mercadolibre.com/products/${idProduto}/items`;

/** O token vale 6 h (expires_in 21600): renova aos 5 h, com margem. Se o ML mandar prazo menor, renova 1 h antes dele (mínimo 60 s). */
export const RENOVAR_TOKEN_APOS_MS = 5 * 60 * 60 * 1000;
const MARGEM_TOKEN_MS = 60 * 60 * 1000;
/** Mesmo produto em vários itens da mesma rodada: uma chamada só por este tempo. */
export const VALIDADE_CACHE_ITENS_MS = 60 * 1000;
const MAX_PRODUTOS_NO_CACHE = 500;

export interface CredencialApiMl {
  clientId: string;
  clientSecret: string;
}

export interface ClienteApiMl {
  /** Anúncios do produto de catálogo (`results[]`). [] = o ML não tem anúncios para o produto (404). Falha → ErroMarketplace. */
  precoDoCatalogo(idProduto: string): Promise<AnuncioCatalogoApi[]>;
}

const ID_PRODUTO = /^MLB\d{1,15}$/;
type Json = Record<string, any>;

export function criarClienteApiMl(o: { credencial?: CredencialApiMl; fetchFn?: FetchFn; agora?: () => number } = {}): ClienteApiMl {
  const agora = o.agora ?? Date.now;
  const http = (montar: () => { url: string; init?: RequestInit }, tentativas?: number) =>
    chamarJson(montar, { fetchFn: o.fetchFn, loja: 'API do Mercado Livre', tentativas });

  let token: { valor: string; renovarEm: number } | null = null;
  let pedindo: Promise<string> | null = null;
  const cache = new Map<string, { em: number; itens: AnuncioCatalogoApi[] }>();

  async function pedirToken(): Promise<string> {
    const c = o.credencial;
    if (!c) {
      throw new ErroMarketplace(
        'A API oficial do Mercado Livre não está configurada no servidor (faltam MELI_API_CLIENT_ID e MELI_API_CLIENT_SECRET no .env do worker).',
        'credencial',
        'api_ml_sem_config',
      );
    }
    const corpo = new URLSearchParams({ grant_type: 'client_credentials', client_id: c.clientId, client_secret: c.clientSecret }).toString();
    const r = await http(
      () => ({ url: URL_TOKEN_API_ML, init: { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: corpo, redirect: 'manual' } }),
      1,
    );
    if (r.status === 429) throw new ErroMarketplace('A API do Mercado Livre bloqueou por excesso de chamadas. Espere alguns minutos.', 'temporario', 'api_ml_limite');
    if (r.status === 400 || r.status === 401 || r.status === 403) {
      throw new ErroMarketplace(`A API do Mercado Livre recusou as credenciais da aplicação (HTTP ${r.status}). Confira MELI_API_CLIENT_ID e MELI_API_CLIENT_SECRET.`, 'credencial', 'api_ml_credencial');
    }
    const j = (r.json ?? {}) as Json;
    if (r.status !== 200 || typeof j.access_token !== 'string' || !j.access_token) {
      throw new ErroMarketplace(`A API do Mercado Livre não devolveu o token (HTTP ${r.status}).`, 'temporario', `api_ml_token_${r.status}`);
    }
    const duracaoMs = typeof j.expires_in === 'number' && j.expires_in > 0 ? j.expires_in * 1000 : RENOVAR_TOKEN_APOS_MS + MARGEM_TOKEN_MS;
    const vidaUtil = Math.max(60_000, Math.min(RENOVAR_TOKEN_APOS_MS, duracaoMs - MARGEM_TOKEN_MS));
    token = { valor: j.access_token, renovarEm: agora() + vidaUtil };
    return j.access_token;
  }

  /** Token em memória; chamadas simultâneas esperam o MESMO pedido (não abrem vários). */
  async function tokenValido(): Promise<string> {
    if (token && token.renovarEm > agora()) return token.valor;
    pedindo ??= pedirToken().finally(() => {
      pedindo = null;
    });
    return pedindo;
  }

  async function lerItens(idProduto: string, jaRenovou: boolean): Promise<AnuncioCatalogoApi[]> {
    const t = await tokenValido();
    const r = await http(() => ({ url: urlItensDoProduto(idProduto), init: { method: 'GET', headers: { authorization: `Bearer ${t}`, accept: 'application/json' }, redirect: 'manual' } }));
    if (r.status === 401 && !jaRenovou) {
      token = null; // expirou antes do previsto: um novo token e uma nova tentativa, só uma
      return lerItens(idProduto, true);
    }
    if (r.status === 429) throw new ErroMarketplace('A API do Mercado Livre bloqueou por excesso de chamadas. Espere alguns minutos.', 'temporario', 'api_ml_limite');
    if (r.status === 404) return [];
    if (r.status === 401 || r.status === 403) {
      throw new ErroMarketplace(`A API do Mercado Livre recusou a consulta do catálogo (HTTP ${r.status}).`, 'credencial', `api_ml_${r.status}`);
    }
    if (r.status !== 200) throw new ErroMarketplace(`A API do Mercado Livre recusou a consulta do catálogo (HTTP ${r.status}).`, 'temporario', `api_ml_http_${r.status}`);
    const resultados = ((r.json ?? {}) as Json).results;
    if (!Array.isArray(resultados)) throw new ErroMarketplace('A API do Mercado Livre respondeu o catálogo num formato inesperado.', 'temporario', 'api_ml_formato');
    const itens: AnuncioCatalogoApi[] = [];
    for (const x of resultados as Json[]) {
      if (!x || typeof x !== 'object' || typeof x.item_id !== 'string') continue;
      itens.push({
        item_id: x.item_id,
        price: typeof x.price === 'number' ? x.price : null,
        original_price: typeof x.original_price === 'number' ? x.original_price : null,
        currency_id: typeof x.currency_id === 'string' ? x.currency_id : null,
        condition: typeof x.condition === 'string' ? x.condition : null,
      });
    }
    return itens;
  }

  return {
    async precoDoCatalogo(idProduto) {
      if (!ID_PRODUTO.test(idProduto)) throw new ErroMarketplace('Id de produto de catálogo do Mercado Livre inválido.', 'temporario', 'api_ml_id_invalido');
      const guardado = cache.get(idProduto);
      if (guardado && agora() - guardado.em < VALIDADE_CACHE_ITENS_MS) return guardado.itens;
      try {
        const itens = await lerItens(idProduto, false);
        if (cache.size >= MAX_PRODUTOS_NO_CACHE) cache.clear();
        cache.set(idProduto, { em: agora(), itens });
        return itens;
      } catch (e) {
        if (e instanceof ErroMarketplace) log.aviso(`[api-ml] catálogo não lido: produto=${idProduto} codigo=${e.codigo ?? '-'}`);
        throw e;
      }
    },
  };
}
