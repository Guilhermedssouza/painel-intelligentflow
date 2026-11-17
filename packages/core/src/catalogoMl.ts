// Mercado Livre: conferência do preço de CATÁLOGO na API oficial antes de postar (Fase 7A.7, decisão do dono em 17/11/2026, opção A).
//
// Por quê: o preço do card do hub pode não ser o que o comprador vê (medido em 17/11: 1 divergência em 4; somando 23/10, 2 em 7,
// sempre na direção ruim). Regra: item de catálogo só é postado se o preço da API oficial (`GET /products/{id}/items`) bate com o do
// hub (diferença de até 2%); o post usa o preço da API. Diferença maior, API sem resposta ou sem preço → descarta. NUNCA posta o
// preço do hub sem conferência. Funções puras: quem chama a API e grava é o worker.
//
// LIMITE CONHECIDO — LEIA ANTES DE CONFIAR NESTA CONFERÊNCIA (medido pelo dono em 17/11/2026, 10 itens de catálogo da conta dele):
//   - `buy_box_winner` veio `null` em 10 de 10: com token de aplicação a API NUNCA diz qual anúncio o comprador vê ao abrir o catálogo.
//   - A disputa de preço é larga: entre o anúncio mais barato e o mais caro do mesmo produto a diferença foi de 33% a 93% em 8 dos 10
//     (os outros 2 têm vendedor único).
//   - Em 6 dos 10 o hub trouxe justamente o anúncio MAIS BARATO, o pior caso: qualquer outro vencedor aparece mais caro ao comprador.
// Esta conferência valida o anúncio que o hub trouxe (`external_id`), NÃO o vencedor da compra. Ela pega 3 dos 4 modos de errar o
// preço (preço mudou desde a coleta, anúncio saiu do ar, erro do hub) e NÃO pega o 4º (outro vendedor ganhar a disputa).
// Portanto: A CONFERÊNCIA NÃO GARANTE O PREÇO QUE O COMPRADOR VÊ AO ABRIR O CATÁLOGO. Decisão do dono (17/11/2026): mantida assim,
// porque antes o preço do hub saía sem conferência nenhuma (o risco do 4º modo já existia); não há trava de vendedor único.
// CAMINHO QUE RESOLVERIA DE VEZ (outra fase, NÃO implementado): ler a página do catálogo pela EXTENSÃO DO CHROME, no navegador do
// dono, onde não há CAPTCHA (o worker na VPS cai em /captcha/wall/, inclusive anônimo). Lá o preço lido é o que o comprador vê.

import { ofertaDeLinhaFila, avaliarRebusca, type LinhaFila, type ResultadoRebusca } from './fila';
import type { FiltrosGrupo } from './filtros';
import type { Marketplace } from './types';

/** Diferença máxima aceita entre o preço do hub e o da API (2%). */
export const TOLERANCIA_PRECO_CATALOGO_PCT = 2;

/** Chave e rótulo do descarte no resumo da rodada (aparece em "Descartados" na tela Automações). */
export const CHAVE_DESCARTE_CATALOGO = 'ml_catalogo_conferencia';
export const ROTULO_DESCARTE_CATALOGO = 'Mercado Livre: catálogo não conferido na API (preço diverge mais de 2%, anúncio ausente ou sem preço)';

/** Um anúncio de `results[]` de `GET /products/{catalog_product_id}/items`. `price` em REAIS (decimal), como a API devolve. */
export interface AnuncioCatalogoApi {
  item_id: string;
  price?: number | null;
  original_price?: number | null;
  currency_id?: string | null;
  condition?: string | null;
}

/** O item é do catálogo do ML (card `type: product` do hub)? */
export const ehCatalogoMl = (i: { marketplace?: Marketplace | string | null; ml_catalog?: boolean | null }): boolean =>
  i.marketplace === 'mercadolivre' && i.ml_catalog === true;

/**
 * Id do PRODUTO de catálogo, que só está na URL guardada (`.../p/MLB22480475`). O `external_id` do item é o do ANÚNCIO e a API de
 * catálogo não aceita esse. URL `/up/MLBU…` (produto de usuário) e qualquer outra forma → null (o item não é conferível).
 */
export function idProdutoCatalogoDaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  let caminho: string;
  try {
    caminho = new URL(url.includes('://') ? url : `https://${url}`).pathname;
  } catch {
    return null;
  }
  return /^\/(?:[^/]+\/)?p\/(MLB\d{1,15})(?:\/|$)/.exec(caminho)?.[1] ?? null;
}

/**
 * Item de catálogo cujo preço foi lido da PRÓPRIA página do catálogo pela extensão do Chrome (`source: 'extensao'`): o `external_id`
 * é o id do PRODUTO (não o de um anúncio) e o preço é o que o dono viu no navegador. A API não tem anúncio com esse id, então
 * não há o que conferir; vale o caminho de antes (com a validade de 24 h). Item que veio do hub nunca cai aqui: o id dele é o do anúncio.
 */
export function precoLidoNaPaginaDoCatalogo(i: { marketplace?: string | null; ml_catalog?: boolean | null; source?: string | null; external_id?: string | null; url?: string | null }): boolean {
  return ehCatalogoMl(i) && i.source === 'extensao' && !!i.external_id && i.external_id === idProdutoCatalogoDaUrl(i.url);
}

/** O preço deste item é conferido na API antes de cada envio (catálogo vindo do hub)? Esses itens não expiram por idade. */
export const conferivelNaApi = (i: Parameters<typeof precoLidoNaPaginaDoCatalogo>[0]): boolean => ehCatalogoMl(i) && !precoLidoNaPaginaDoCatalogo(i);

const fmt = (c: number) => `R$ ${(c / 100).toFixed(2).replace('.', ',')}`;

export type ResultadoConferenciaCatalogo =
  | {
      acao: 'enviar';
      /** Colunas a gravar no item: preço da API, desconto recalculado e, se o preço mudou, sem a condição Pix/cupom do hub. */
      atualizar: Extract<ResultadoRebusca, { acao: 'enviar' }>['atualizar'] & { price_condition?: null; conditional_price_cents?: null };
      /** Preço da API difere do do hub (dentro dos 2%): texto para o log. */
      aviso?: string;
    }
  | { acao: 'descartar'; motivo: string };

/**
 * Decide o destino de UM item de catálogo comparando o preço do hub (`item.price_cents`, preço de qualquer forma de pagamento)
 * com o anúncio dele na API. Depois de aceito o preço, os filtros do grupo valem de novo sobre os números da API.
 */
export function avaliarConferenciaCatalogo(
  item: LinhaFila,
  anuncios: readonly AnuncioCatalogoApi[] | null | undefined,
  filtros: FiltrosGrupo,
  ctx: { marketplacesComCategoria?: readonly Marketplace[] } = {},
): ResultadoConferenciaCatalogo {
  const descartar = (m: string): ResultadoConferenciaCatalogo => ({ acao: 'descartar', motivo: `Catálogo: ${m}` });
  if (!anuncios || anuncios.length === 0) return descartar('a API do Mercado Livre não devolveu anúncios deste produto; não posto sem conferir o preço.');
  const a = anuncios.find((x) => x && x.item_id === item.external_id);
  if (!a) return descartar('o anúncio não está entre os do produto na API do Mercado Livre; não posto sem conferir o preço.');
  if (a.currency_id && a.currency_id !== 'BRL') return descartar(`a API informou o preço em ${a.currency_id}, não em reais.`);
  const preco = typeof a.price === 'number' && Number.isFinite(a.price) && a.price > 0 ? Math.round(a.price * 100) : null;
  if (preco === null) return descartar('a API do Mercado Livre não informou o preço do anúncio; não posto sem conferir.');
  const hub = item.price_cents;
  if (!(hub > 0)) return descartar('o item não tem preço do hub para comparar.');
  // Inteiros (centavos × 100 contra hub × limite): sem erro de ponto flutuante na fronteira dos 2%.
  const difPct = (Math.abs(preco - hub) * 100) / hub;
  if (Math.abs(preco - hub) * 100 > hub * TOLERANCIA_PRECO_CATALOGO_PCT) {
    return descartar(`o preço do hub (${fmt(hub)}) difere do da API (${fmt(preco)}) em ${difPct.toFixed(1).replace('.', ',')}%, acima do limite de ${TOLERANCIA_PRECO_CATALOGO_PCT}%.`);
  }
  const original = typeof a.original_price === 'number' && Number.isFinite(a.original_price) ? Math.round(a.original_price * 100) : null;
  const mudouPreco = preco !== hub;
  const base = ofertaDeLinhaFila(item);
  const nova = {
    ...base,
    price: preco,
    originalPrice: original !== null && original > preco ? original : undefined,
    // O % do hub é do preço do hub: com o preço da API o desconto é recalculado a partir dos dois preços.
    discountPct: undefined,
    // O preço Pix/cupom do hub só vale ao lado do preço do hub; com preço diferente ele não pode ser reafirmado.
    ...(mudouPreco ? { priceCondition: undefined, conditionalPrice: undefined } : {}),
  };
  const r = avaliarRebusca(item, nova, filtros, ctx);
  if (r.acao === 'descartar') return { acao: 'descartar', motivo: `Catálogo, com o preço da API (${fmt(preco)}): ${r.motivo.charAt(0).toLowerCase()}${r.motivo.slice(1)}` };
  return {
    acao: 'enviar',
    atualizar: { ...r.atualizar, ...(mudouPreco ? { price_condition: null, conditional_price_cents: null } : {}) },
    ...(mudouPreco ? { aviso: `Preço de catálogo conferido na API: ${fmt(hub)} → ${fmt(preco)}` } : {}),
  };
}
