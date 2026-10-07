// Adaptador Shopee: API GraphQL de afiliados (Open API).
//
// Confirmado no n8n em 05/09/2026 (e igual ao que fazem os SDKs públicos, ver docs/02-ARQUITETURA.md):
// - POST https://open-api.affiliate.shopee.com.br/graphql, corpo JSON { query };
// - Authorization: "SHA256 Credential={AppId}, Timestamp={Timestamp}, Signature={Signature}";
// - Signature = SHA256 hex de (AppId + Timestamp + Payload + Secret), Timestamp em SEGUNDOS,
//   Payload = o corpo JSON EXATAMENTE como enviado (assinamos a mesma string que vai no body);
// - productOfferV2: listType 1 + sortType 2 voltou VAZIO; listType 0 + sortType 5 trouxe produtos reais. limit máx. 500.
//   (3B: na busca por palavra-chave a ordem passou a ser "mais vendidos", sem listType; ver SORT_TYPE_SHOPEE.)
//
// A Shopee NÃO devolve cupom nem preço original: originalPrice fica undefined (nunca calcular "De R$ X" a
// partir de priceDiscountRate). priceDiscountRate é o número DA LOJA, guardado em raw e em discountPct
// só para filtro.
//
// Categorias: productOfferV2 aceita productCatId (SDKs públicos), mas a origem dos ids não foi confirmada
// com chamada real. Por isso a busca é só por palavra-chave (não inventar tabela de ids).

import { normalizarDescontoLoja, type Offer } from '@intelligentflow/core';
import { createHash } from 'node:crypto';
import { log } from '../log';
import { chamarJson } from './http';
import { ErroMarketplace, type Busca, type Campos, type FetchFn, type MarketplaceAdapter, type ResultadoTeste } from './tipos';
import { centavosDeDecimal, numero, texto, urlHttps } from './valores';

export const ENDPOINT_SHOPEE = 'https://open-api.affiliate.shopee.com.br/graphql';
/**
 * sortType do productOfferV2 (SDK público npm `n8n-nodes-shopee-affiliate` 0.0.6, opções "Sort Type"):
 * 1 = Relevance, 2 = Items Sold (mais vendidos primeiro), 3 = Price Desc, 4 = Price Asc, 5 = Commission Desc.
 * Busca por palavra-chave ordena por mais vendidos. (Não confirmado na documentação oficial, que exige login.)
 */
export const SORT_TYPE_SHOPEE = 2;
/**
 * listType: o mesmo SDK diz que listType 0 ("All") é uma lista de recomendação "not available to sort" — por isso
 * a ordem por comissão (listType 0 + sortType 5, herdada do n8n) trazia produtos com 0 a 2 vendas. A operação
 * "Search Products" do SDK NÃO manda listType: a busca por palavra-chave também não manda.
 */
export const LIST_TYPE_SHOPEE_LEGADO = 0;
export const SORT_TYPE_SHOPEE_LEGADO = 5;
export const LIMITE_MAX_SHOPEE = 500;

export const CAMPOS_SHOPEE =
  'itemId productName imageUrl priceMin priceMax priceDiscountRate ratingStar sales commissionRate offerLink shopName periodStartTime periodEndTime';

export interface CredencialShopee {
  app_id: string;
  secret: string;
}

export function assinarShopee(appId: string, timestamp: number, payload: string, secret: string): string {
  return createHash('sha256').update(`${appId}${timestamp}${payload}${secret}`, 'utf8').digest('hex');
}

/**
 * Corpo JSON (string) da busca. A palavra-chave entra como literal GraphQL escapado (JSON.stringify).
 * `legado` = a consulta da 3A (listType 0 + sortType 5), usada só como reserva se a nova voltar vazia.
 */
export function corpoBuscaShopee(b: Busca, legado = false): string {
  const limite = Math.min(LIMITE_MAX_SHOPEE, Math.max(1, Math.floor(b.limite)));
  const ordem = legado ? `listType: ${LIST_TYPE_SHOPEE_LEGADO}, sortType: ${SORT_TYPE_SHOPEE_LEGADO}` : `sortType: ${SORT_TYPE_SHOPEE}`;
  // Modo geral (grupo sem palavra-chave): sem `keyword`, a Shopee devolve a lista ordenada por mais vendidos.
  // A operação "Search Products" do SDK público omite `keyword` quando vazia (não confirmado na doc oficial).
  const palavra = b.keyword.trim() ? `, keyword: ${JSON.stringify(b.keyword)}` : '';
  const query =
    `{productOfferV2(${ordem}, page: ${Math.max(1, b.pagina ?? 1)}, ` +
    `limit: ${limite}${palavra}) { nodes { ${CAMPOS_SHOPEE} } pageInfo { hasNextPage } }}`;
  return JSON.stringify({ query });
}

/**
 * Rebusca de um produto pelo id (item há mais de 2 h na fila). `itemId` é argumento do productOfferV2 no SDK público
 * `n8n-nodes-shopee-affiliate` 0.0.6 (operação "Get Offers", número sem aspas). NÃO confirmado na doc oficial.
 */
export function corpoItemShopee(itemId: string): string {
  if (!/^\d{1,20}$/.test(itemId)) throw new ErroMarketplace('Id de produto da Shopee inválido.', 'temporario', 'id');
  return JSON.stringify({ query: `{productOfferV2(itemId: ${itemId}, page: 1, limit: 1) { nodes { ${CAMPOS_SHOPEE} } }}` });
}

/** Requisição pronta: o mesmo `payload` é assinado e enviado. */
export function requisicaoShopee(c: CredencialShopee, payload: string, timestampS: number): { url: string; init: RequestInit } {
  const assinatura = assinarShopee(c.app_id, timestampS, payload, c.secret);
  return {
    url: ENDPOINT_SHOPEE,
    init: {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `SHA256 Credential=${c.app_id}, Timestamp=${timestampS}, Signature=${assinatura}`,
      },
      body: payload,
    },
  };
}

// ===== Erros =====

/**
 * Erros GraphQL da Open API: { errors: [{ message, extensions: { code, message } }] }.
 * Códigos usados: 10020 (assinatura/credencial/timestamp), 10030 (limite), 10031/10035 (sem acesso).
 * Os textos exatos que aparecerem com conta real devem ser acrescentados aqui.
 */
export function traduzirErroShopee(codigo: string, msg: string, httpStatus?: number): ErroMarketplace {
  const t = `${codigo} ${msg}`.toLowerCase();
  const det = `(${[codigo, msg].filter(Boolean).join(': ')})`;
  if (httpStatus === 429 || codigo === '10030' || /rate|limit|too many/.test(t)) {
    return new ErroMarketplace(`A Shopee bloqueou por limite de chamadas. Espere alguns minutos ${det}.`, 'temporario', codigo || 'limite');
  }
  if (/timestamp|expired/.test(t)) {
    return new ErroMarketplace(`A Shopee recusou o horário da chamada: o relógio do servidor pode estar errado ${det}.`, 'temporario', codigo);
  }
  if (codigo === '10020' || httpStatus === 401 || /signature|credential|invalid app|appid|authoriz|auth/.test(t)) {
    return new ErroMarketplace(`A Shopee recusou a credencial: confira o AppID e o Secret ${det}.`, 'credencial', codigo || 'auth');
  }
  if (codigo === '10031' || codigo === '10035' || httpStatus === 403 || /access|permission|denied|forbidden/.test(t)) {
    return new ErroMarketplace(`Sua conta de afiliado ainda não tem acesso à Open API da Shopee: peça no painel de afiliados ${det}.`, 'credencial', codigo || 'acesso');
  }
  return new ErroMarketplace(`A Shopee recusou a chamada ${det}.`, 'credencial', codigo);
}

type Json = Record<string, any>;

export function dadosShopee(resposta: unknown, httpStatus = 200): Json {
  const r = (resposta ?? {}) as Json;
  const erro = Array.isArray(r.errors) ? (r.errors[0] as Json | undefined) : undefined;
  if (erro) {
    throw traduzirErroShopee(String(erro.extensions?.code ?? ''), String(erro.extensions?.message ?? erro.message ?? ''), httpStatus);
  }
  if (httpStatus >= 400) throw traduzirErroShopee('', `HTTP ${httpStatus}`, httpStatus);
  const p = r.data?.productOfferV2;
  if (!p || typeof p !== 'object') throw new ErroMarketplace('A Shopee respondeu num formato inesperado.', 'temporario', 'formato');
  return p as Json;
}

// ===== Normalização =====

/**
 * Nó cru → Offer. Sem id, sem título ou sem preço → null. Sem imagem ou sem offerLink: vem assim mesmo
 * (imageUrl vazio / sem affiliateUrl) e o pipeline de busca descarta e conta o motivo. Sem preço antigo, sem cupom.
 */
export function normalizarNoShopee(n: Json): Offer | null {
  const id = texto(n.itemId);
  const titulo = texto(n.productName);
  const imagem = urlHttps(n.imageUrl) ?? '';
  const link = urlHttps(n.offerLink);
  const preco = centavosDeDecimal(n.priceMin);
  if (!id || !titulo || preco === undefined) return null;

  const taxa = numero(n.priceDiscountRate);
  const nota = numero(n.ratingStar);
  const vendas = numero(n.sales);
  return {
    marketplace: 'shopee',
    externalId: id,
    title: titulo,
    url: link ?? `https://shopee.com.br/product/${id}`,
    affiliateUrl: link,
    imageUrl: imagem,
    price: preco,
    originalPrice: undefined,
    // Número informado pela Shopee, NÃO calculado (a loja só informa em parte dos produtos). Só para filtro;
    // nunca para mostrar "De R$ X". Valor entre 0 e 1 é fração (0,48 → 48).
    discountPct: normalizarDescontoLoja(taxa),
    coupon: undefined,
    rating: nota !== undefined && nota > 0 && nota <= 5 ? nota : undefined,
    sales: vendas !== undefined && vendas >= 0 ? Math.floor(vendas) : undefined,
    raw: {
      priceDiscountRate: n.priceDiscountRate,
      priceMax: n.priceMax,
      commissionRate: n.commissionRate,
      shopName: n.shopName,
      periodStartTime: n.periodStartTime,
      periodEndTime: n.periodEndTime,
    },
  };
}

export function separarProdutosShopee(resposta: unknown, httpStatus = 200): Offer[] {
  const p = dadosShopee(resposta, httpStatus);
  const nos = Array.isArray(p.nodes) ? (p.nodes as Json[]) : [];
  return nos.map(normalizarNoShopee).filter((o): o is Offer => o !== null);
}

// ===== Adaptador =====

export function criarAdaptadorShopee(o: { fetchFn?: FetchFn; agora?: () => number } = {}): MarketplaceAdapter<CredencialShopee> {
  const agora = o.agora ?? Date.now;

  async function buscar(c: CredencialShopee, b: Busca, legado = false) {
    const payload = corpoBuscaShopee(b, legado);
    // Reassina a cada tentativa (timestamp novo); o payload assinado é o mesmo que vai no body.
    return chamarJson(() => requisicaoShopee(c, payload, Math.floor(agora() / 1000)), { fetchFn: o.fetchFn, loja: 'Shopee' });
  }

  return {
    id: 'shopee',
    status: 'estavel',

    validar(campos: Campos) {
      const app_id = campos.app_id ?? '';
      const secret = campos.secret ?? '';
      if (!/^\d{4,20}$/.test(app_id)) return { ok: false, erro: 'AppID inválido: são só números (copie do painel Open API da Shopee).' };
      if (!/^[A-Za-z0-9]{16,128}$/.test(secret)) return { ok: false, erro: 'Secret inválido: copie de novo do painel Open API da Shopee (letras e números).' };
      return { ok: true, credencial: { app_id, secret } };
    },

    async testCredentials(c): Promise<ResultadoTeste> {
      try {
        // Consulta já validada em produção (listType 0 + sortType 5): o teste de credencial não depende da ordenação nova.
        const r = await buscar(c, { keyword: 'fone', limite: 1 }, true);
        dadosShopee(r.json, r.status);
        return { ok: true, mensagem: 'Credencial da Shopee confirmada.' };
      } catch (e) {
        if (e instanceof ErroMarketplace) return { ok: false, tipo: e.tipo, mensagem: e.mensagem };
        return { ok: false, tipo: 'temporario', mensagem: 'Erro inesperado ao falar com a Shopee. Tente de novo.' };
      }
    },

    async search(c, busca) {
      const r = await buscar(c, busca);
      const ofertas = separarProdutosShopee(r.json, r.status);
      if (ofertas.length > 0 || (busca.pagina ?? 1) > 1) return ofertas;
      // Reserva: a consulta nova (sem listType, mais vendidos) voltou vazia na 1ª página. Tenta a da 3A uma vez
      // (a vendas mínimas do grupo filtra depois o que tiver pouca venda). Fica no log e no resumo de descartes.
      log.aviso(`[shopee] 1ª página vazia em "mais vendidos" (palavra=${busca.keyword ? 'sim' : 'geral'}): usando a ordem antiga (comissão)`);
      busca.aoUsarReserva?.('fallback_ordenacao');
      const legado = await buscar(c, busca, true);
      return separarProdutosShopee(legado.json, legado.status);
    },

    async affiliateLink(_c, offer) {
      if (!offer.affiliateUrl) throw new ErroMarketplace('Oferta da Shopee sem link de afiliado.', 'temporario', 'sem_link');
      return offer.affiliateUrl;
    },

    async buscarPorId(c, externalId) {
      const payload = corpoItemShopee(externalId);
      const r = await chamarJson(() => requisicaoShopee(c, payload, Math.floor(agora() / 1000)), { fetchFn: o.fetchFn, loja: 'Shopee' });
      return separarProdutosShopee(r.json, r.status).find((x) => x.externalId === externalId) ?? null;
    },
  };
}
