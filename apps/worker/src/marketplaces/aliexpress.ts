// Adaptador AliExpress (Open Platform, gateway novo). Porta de referencia/n8n/gerar-assinatura-aliexpress.code.js
// e separar-produtos-aliexpress.code.js.
//
// Regras confirmadas em 08/09/2026 contra o API Explorer oficial (NÃO mudar sem nova confirmação):
// - gateway https://api-sg.aliexpress.com/sync, GET com a URL pronta;
// - sign_method=sha256; sign = HMAC-SHA256(chave = app_secret, mensagem = "chaveValorChaveValor..." com as
//   chaves em ordem ASCII), hex MAIÚSCULO; timestamp = Date.now() em ms; SEM "v" e SEM "format";
// - NUNCA mandar session nem access_token: o método de afiliados não usa. Em 07/10/2026 o API Explorer
//   devolveu IllegalAccessToken só porque o formulário dele obriga mandar session.

import type { Offer } from '@intelligentflow/core';
import { createHmac } from 'node:crypto';
import { chamarJson } from './http';
import { ErroMarketplace, type Busca, type Campos, type FetchFn, type MarketplaceAdapter, type ResultadoTeste } from './tipos';
import { centavosDeDecimal, numero, texto, urlHttps } from './valores';

export const GATEWAY_ALIEXPRESS = 'https://api-sg.aliexpress.com/sync';

/**
 * Método de busca. hotproduct.query (Advanced API) foi pedido em 07/10/2026 e ainda não foi aprovado.
 * Quando aprovar: trocar para 'aliexpress.affiliate.hotproduct.query' (mesmos parâmetros e campos; o
 * envelope da resposta vira aliexpress_affiliate_hotproduct_query_response, já tratado em envelopeDe).
 */
export const METODO_BUSCA_ALIEXPRESS = 'aliexpress.affiliate.product.query';
export const METODO_LINK_ALIEXPRESS = 'aliexpress.affiliate.link.generate';
/**
 * Rebusca de um produto pelo id (item há mais de 2 h na fila). Método e parâmetros (product_ids, fields,
 * target_currency, target_language, country, tracking_id) do SDK público `ae_sdk` 0.6.0
 * (Affiliate_Product_Details_Params); envelope aliexpress_affiliate_productdetail_get_response. NÃO confirmado
 * com chamada real (o proxy bloqueia a AliExpress).
 */
export const METODO_DETALHE_ALIEXPRESS = 'aliexpress.affiliate.productdetail.get';

/** Só o que o Offer usa (parâmetro "fields" do product.query). */
export const CAMPOS_ALIEXPRESS = [
  'product_id',
  'product_title',
  'product_main_image_url',
  'product_detail_url',
  'promotion_link',
  'target_sale_price',
  'target_sale_price_currency',
  'target_original_price',
  'target_original_price_currency',
  'evaluate_rate',
  'lastest_volume',
  'promo_code_info',
  'first_level_category_name',
].join(',');

/**
 * Ordenação por volume de vendas. Valores válidos de sort (tipo AE_Sort_Filter do SDK público `ae_sdk` 0.6.0 e
 * comentário do `aliexpress-api` 1.2.3): SALE_PRICE_ASC/DESC, LAST_VOLUME_ASC/DESC. DISCOUNT_DESC não existe.
 * (Já era esta a ordem na Fase 3A; ver docs/03-FASES.md, 3B, correção 5.)
 */
export const ORDEM_ALIEXPRESS = 'LAST_VOLUME_DESC';

/**
 * promotion_link_type do link.generate. No SDK `ae_sdk` (Affiliate_Generate_Affiliate_Links_Params): "0 for normal
 * link which has standard commission, and 2 for hot link which has hot product commission". Nenhum SDK diz qual
 * tipo devolve o formato curto (s.click.aliexpress.com/e/_xxxx): isso NÃO foi confirmado (o proxy bloqueia a
 * AliExpress). Usamos 0; se o "Testar busca" mostrar link longo, trocar aqui para '2' e conferir.
 */
export const TIPO_LINK_ALIEXPRESS = '0';

/** URLs por chamada do link.generate (source_values separados por vírgula). Tamanho do lote não confirmado: 20. */
export const LOTE_LINK_ALIEXPRESS = 20;

export interface CredencialAliExpress {
  app_key: string;
  app_secret: string;
  tracking_id: string;
}

/** HMAC-SHA256 hex maiúsculo de "chaveValor..." ordenado (mesmo algoritmo do n8n, byte a byte). */
export function assinarAliExpress(params: Record<string, string>, appSecret: string): string {
  const concatenado = Object.keys(params)
    .sort()
    .map((k) => k + params[k])
    .join('');
  return createHmac('sha256', appSecret).update(concatenado, 'utf8').digest('hex').toUpperCase();
}

/** URL GET pronta: parâmetros em ordem + &sign=... no fim (igual ao n8n). */
export function montarUrlAliExpress(params: Record<string, string>, appSecret: string): string {
  if ('session' in params || 'access_token' in params) throw new Error('session/access_token não podem ir para a AliExpress');
  const sign = assinarAliExpress(params, appSecret);
  const qs = Object.keys(params)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k]!)}`)
    .join('&');
  return `${GATEWAY_ALIEXPRESS}?${qs}&sign=${sign}`;
}

function paramsComuns(c: CredencialAliExpress, metodo: string, agora: number): Record<string, string> {
  return { method: metodo, app_key: c.app_key, timestamp: String(agora), sign_method: 'sha256' };
}

export function paramsBuscaAliExpress(c: CredencialAliExpress, b: Busca, agora: number): Record<string, string> {
  return {
    ...paramsComuns(c, METODO_BUSCA_ALIEXPRESS, agora),
    keywords: b.keyword,
    page_no: String(b.pagina ?? 1),
    page_size: String(Math.min(50, Math.max(1, b.limite))),
    sort: ORDEM_ALIEXPRESS,
    target_currency: 'BRL',
    target_language: 'PT',
    ship_to_country: 'BR',
    tracking_id: c.tracking_id,
    fields: CAMPOS_ALIEXPRESS,
  };
}

export function paramsDetalheAliExpress(c: CredencialAliExpress, externalId: string, agora: number): Record<string, string> {
  return {
    ...paramsComuns(c, METODO_DETALHE_ALIEXPRESS, agora),
    product_ids: externalId,
    target_currency: 'BRL',
    target_language: 'PT',
    country: 'BR',
    tracking_id: c.tracking_id,
    fields: CAMPOS_ALIEXPRESS,
  };
}

// ===== Erros =====

const MSG_APP_TEST = "App em modo Test na AliExpress: peça 'apply app online' no App Console.";

/** Erro do gateway (error_response) ou do método (resp_code ≠ 200) → mensagem em português. */
export function traduzirErroAliExpress(codigo: string, msg: string): ErroMarketplace {
  const t = `${codigo} ${msg}`.toLowerCase();
  const det = `(${[codigo, msg].filter(Boolean).join(': ')})`;
  if (/signature|\bsign\b|incompletesignature/.test(t)) {
    return new ErroMarketplace(`A AliExpress recusou a assinatura: confira o App Secret ${det}.`, 'credencial', codigo);
  }
  if (/appkey|app_key|app key|invalid.?app/.test(t)) {
    return new ErroMarketplace(`Esse App Key não existe na AliExpress: confira o App Key no App Console ${det}.`, 'credencial', codigo);
  }
  if (/limit|frequency|flow|throttl|too many/.test(t)) {
    return new ErroMarketplace(`A AliExpress bloqueou por limite de chamadas. ${MSG_APP_TEST} ${det}`, 'temporario', codigo);
  }
  if (/permission|access ?denied|accessdenied|insufficient|not authorized|unauthorized|forbidden/.test(t)) {
    return new ErroMarketplace(`O app não tem permissão para essa chamada. ${MSG_APP_TEST} ${det}`, 'credencial', codigo);
  }
  if (/tracking/.test(t)) {
    return new ErroMarketplace(`Tracking ID inválido: confira em portals.aliexpress.com → Account → Tracking ID ${det}.`, 'credencial', codigo);
  }
  if (/timestamp/.test(t)) {
    return new ErroMarketplace(`A AliExpress recusou o horário da chamada: o relógio do servidor pode estar errado ${det}.`, 'temporario', codigo);
  }
  if (/accesstoken|session/.test(t)) {
    return new ErroMarketplace(`A AliExpress pediu sessão (access token), que esse método não usa ${det}. Avise o suporte.`, 'credencial', codigo);
  }
  return new ErroMarketplace(`A AliExpress recusou a chamada ${det}.`, 'credencial', codigo);
}

type Json = Record<string, any>;

/** Abre o envelope (…_response.resp_result) ou lança o erro traduzido. */
export function envelopeDe(resposta: unknown, metodo: string): Json {
  const r = (resposta ?? {}) as Json;
  if (r.error_response) {
    const e = r.error_response as Json;
    throw traduzirErroAliExpress(String(e.code ?? e.sub_code ?? ''), String(e.msg ?? e.sub_msg ?? ''));
  }
  const chave = `${metodo.replace(/\./g, '_')}_response`;
  const resp = r[chave]?.resp_result as Json | undefined;
  if (!resp) throw new ErroMarketplace('A AliExpress respondeu num formato inesperado.', 'temporario', 'formato');
  const codigo = Number(resp.resp_code);
  if (codigo !== 200) throw traduzirErroAliExpress(String(resp.resp_code ?? ''), String(resp.resp_msg ?? ''));
  return (resp.result ?? {}) as Json;
}

// ===== Normalização =====

/** "92.1%" → 4.6 (aprovação em % convertida para 0–5; não é a mesma métrica que estrelas). */
export function percentualParaNota(v: unknown): number | undefined {
  const pct = numero(v);
  if (pct === undefined || pct < 0) return undefined;
  return Math.round((Math.min(100, pct) / 100) * 5 * 10) / 10;
}

function listaProdutos(result: Json): Json[] {
  const p = result.products?.product ?? result.products ?? [];
  return (Array.isArray(p) ? p : [p]).filter((x) => x && typeof x === 'object');
}

/**
 * Produto cru → Offer. Sem preço em BRL (target_*), sem título ou sem id → null.
 * Sem imagem: vem com imageUrl vazio (o pipeline de busca descarta e conta "sem imagem").
 * affiliateUrl = promotion_link (só se for https), geralmente o link LONGO: o curto sai de `linksCurtos`.
 */
export function normalizarProdutoAliExpress(n: Json): Offer | null {
  const id = texto(n.product_id);
  const titulo = texto(n.product_title);
  const imagem = urlHttps(n.product_main_image_url) ?? '';
  const moedaPor = texto(n.target_sale_price_currency);
  if (moedaPor && moedaPor !== 'BRL') return null; // nunca usar preço em outra moeda
  const preco = centavosDeDecimal(n.target_sale_price);
  if (!id || !titulo || preco === undefined) return null;

  const moedaDe = texto(n.target_original_price_currency);
  const antigo = moedaDe && moedaDe !== 'BRL' ? undefined : centavosDeDecimal(n.target_original_price);
  const originalPrice = antigo !== undefined && antigo > preco ? antigo : undefined;
  const discountPct = originalPrice ? Math.round(((originalPrice - preco) / originalPrice) * 100) : undefined;

  const vendas = numero(n.lastest_volume);
  const cupom = texto(n.promo_code_info?.promo_code);
  return {
    marketplace: 'aliexpress',
    externalId: id,
    title: titulo,
    url: urlHttps(n.product_detail_url) ?? `https://pt.aliexpress.com/item/${id}.html`,
    affiliateUrl: urlHttps(n.promotion_link),
    imageUrl: imagem,
    price: preco,
    originalPrice,
    discountPct: discountPct && discountPct > 0 ? discountPct : undefined,
    coupon: cupom,
    rating: percentualParaNota(n.evaluate_rate),
    sales: vendas !== undefined && vendas >= 0 ? Math.floor(vendas) : undefined,
    category: texto(n.first_level_category_name),
    raw: { evaluate_rate: n.evaluate_rate, discount_loja: n.discount },
  };
}

export function separarProdutosAliExpress(resposta: unknown, metodo = METODO_BUSCA_ALIEXPRESS): Offer[] {
  return listaProdutos(envelopeDe(resposta, metodo))
    .map(normalizarProdutoAliExpress)
    .filter((o): o is Offer => o !== null);
}

/** Resposta do link.generate → mapa url original → link de afiliado. */
export function linksGerados(resposta: unknown): Map<string, string> {
  const result = envelopeDe(resposta, METODO_LINK_ALIEXPRESS);
  const bruto = result.promotion_links?.promotion_link ?? result.promotion_links ?? [];
  const mapa = new Map<string, string>();
  for (const l of Array.isArray(bruto) ? bruto : [bruto]) {
    const link = urlHttps(l?.promotion_link);
    const origem = texto(l?.source_value);
    if (link && origem) mapa.set(origem, link);
  }
  return mapa;
}

// ===== Adaptador =====

export function criarAdaptadorAliExpress(o: { fetchFn?: FetchFn; agora?: () => number } = {}): MarketplaceAdapter<CredencialAliExpress> {
  const agora = o.agora ?? Date.now;
  const http = { fetchFn: o.fetchFn, loja: 'AliExpress' };

  async function chamar(c: CredencialAliExpress, params: Record<string, string>): Promise<unknown> {
    const url = montarUrlAliExpress(params, c.app_secret);
    const r = await chamarJson(() => ({ url, init: { method: 'GET', headers: { accept: 'application/json' } } }), http);
    if (r.json === null) throw new ErroMarketplace(`A AliExpress respondeu sem JSON (HTTP ${r.status}).`, 'temporario', `http_${r.status}`);
    return r.json;
  }

  async function gerarLinks(c: CredencialAliExpress, urls: string[]): Promise<Map<string, string>> {
    if (!urls.length) return new Map();
    const params = {
      ...paramsComuns(c, METODO_LINK_ALIEXPRESS, agora()),
      promotion_link_type: TIPO_LINK_ALIEXPRESS,
      source_values: urls.join(','),
      tracking_id: c.tracking_id,
    };
    return linksGerados(await chamar(c, params));
  }

  return {
    id: 'aliexpress',
    status: 'estavel',

    validar(campos: Campos) {
      const app_key = campos.app_key ?? '';
      const app_secret = campos.app_secret ?? '';
      const tracking_id = campos.tracking_id || 'default';
      if (!/^[A-Za-z0-9]{4,40}$/.test(app_key)) return { ok: false, erro: 'App Key inválido: copie de novo do App Console (ex.: 512345).' };
      if (!/^[A-Za-z0-9]{16,128}$/.test(app_secret)) return { ok: false, erro: 'App Secret inválido: copie de novo do App Console (letras e números).' };
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(tracking_id)) return { ok: false, erro: 'Tracking ID inválido: use letras, números, "-" ou "_".' };
      return { ok: true, credencial: { app_key, app_secret, tracking_id } };
    },

    // product.query com 1 resultado e uma palavra comum.
    async testCredentials(c): Promise<ResultadoTeste> {
      try {
        envelopeDe(await chamar(c, paramsBuscaAliExpress(c, { keyword: 'fone', limite: 1 }, agora())), METODO_BUSCA_ALIEXPRESS);
        return { ok: true, mensagem: 'Credencial da AliExpress confirmada.' };
      } catch (e) {
        if (e instanceof ErroMarketplace) return { ok: false, tipo: e.tipo, mensagem: e.mensagem };
        return { ok: false, tipo: 'temporario', mensagem: 'Erro inesperado ao falar com a AliExpress. Tente de novo.' };
      }
    },

    // A busca NÃO gera links (a busca inteira ficaria cara): o link curto sai de linksCurtos, só para quem entra na fila.
    async search(c, busca) {
      return separarProdutosAliExpress(await chamar(c, paramsBuscaAliExpress(c, busca, agora())));
    },

    async linksCurtos(c, ofertas) {
      const links = new Map<string, string>();
      let erro: string | undefined;
      for (let i = 0; i < ofertas.length; i += LOTE_LINK_ALIEXPRESS) {
        const lote = ofertas.slice(i, i + LOTE_LINK_ALIEXPRESS);
        try {
          const gerados = await gerarLinks(c, lote.map((x) => x.url));
          // Só casa pela URL enviada (source_value): nunca por posição, para nunca pôr o link de outro produto.
          for (const x of lote) {
            const l = gerados.get(x.url);
            if (l) links.set(x.externalId, l);
          }
        } catch (e) {
          if (!(e instanceof ErroMarketplace)) throw e;
          erro ??= e.mensagem;
        }
      }
      return { links, erro };
    },

    async buscarPorId(c, externalId) {
      if (!/^\d{1,25}$/.test(externalId)) throw new ErroMarketplace('Id de produto da AliExpress inválido.', 'temporario', 'id');
      const ofertas = separarProdutosAliExpress(await chamar(c, paramsDetalheAliExpress(c, externalId, agora())), METODO_DETALHE_ALIEXPRESS);
      return ofertas.find((x) => x.externalId === externalId) ?? null;
    },

    async affiliateLink(c, offer) {
      if (offer.affiliateUrl) return offer.affiliateUrl;
      const link = (await gerarLinks(c, [offer.url])).get(offer.url);
      if (!link) throw new ErroMarketplace('A AliExpress não gerou o link de afiliado dessa oferta.', 'temporario', 'sem_link');
      return link;
    },
  };
}
