// Disparo manual: endereço COMPLETO da página do produto → loja + id. Função pura, sem rede.
// Link curto (s.shopee.com.br, a.aliexpress.com…) NÃO é resolvido aqui (esta função é pura, sem rede): o worker segue o redirecionamento
// (apps/worker/src/manual/linkCurto.ts, só nesses dois hosts) e passa o endereço final para cá.
// Só AliExpress e Shopee têm `buscarPorId` hoje; as outras lojas respondem "ainda não suportado".

import type { Marketplace } from './types';

export type ProdutoDaUrl = { ok: true; marketplace: Marketplace; externalId: string } | { ok: false; erro: string };

export const MSG_URL_NAO_SUPORTADA = 'Ainda não suportado: cole o endereço completo da página do produto (por enquanto só AliExpress e Shopee).';

/** Lojas do Disparo manual (as que têm `buscarPorId`). */
export const LOJAS_DISPARO_MANUAL: readonly Marketplace[] = ['aliexpress', 'shopee'];

const falha = (erro: string): ProdutoDaUrl => ({ ok: false, erro });

const LINKS_CURTOS = /(^|\.)(s\.shopee\.com\.br|shp\.ee|a\.aliexpress\.com|s\.click\.aliexpress\.com|amzn\.to|meli\.la|tidd\.ly)$/;
const OUTRAS_LOJAS = /(^|\.)(amazon\.com\.br|amazon\.com|mercadolivre\.com\.br|mercadolibre\.com|kabum\.com\.br|magazineluiza\.com\.br|americanas\.com\.br)$/;

export function identificarProduto(entrada: string): ProdutoDaUrl {
  const bruto = (entrada ?? '').trim();
  if (!bruto) return falha('Cole o endereço do produto.');
  let u: URL;
  try {
    u = new URL(bruto);
  } catch {
    return falha('Endereço inválido: cole o endereço completo, começando com https://');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return falha('Endereço inválido: cole o endereço completo, começando com https://');
  const host = u.hostname.toLowerCase();
  const caminho = u.pathname;

  if (LINKS_CURTOS.test(host)) return falha(MSG_URL_NAO_SUPORTADA);

  if (/(^|\.)aliexpress\.(com|us)$/.test(host)) {
    const m = /^\/item\/(\d{1,25})\.html$/.exec(caminho);
    return m ? { ok: true, marketplace: 'aliexpress', externalId: m[1]! } : falha(MSG_URL_NAO_SUPORTADA);
  }

  if (/(^|\.)shopee\.com\.br$/.test(host)) {
    // /product/<shopId>/<itemId>   ou   /<nome-do-produto>-i.<shopId>.<itemId>
    const m = /^\/product\/\d{1,20}\/(\d{1,20})\/?$/.exec(caminho) ?? /-i\.\d{1,20}\.(\d{1,20})\/?$/.exec(caminho);
    return m ? { ok: true, marketplace: 'shopee', externalId: m[1]! } : falha(MSG_URL_NAO_SUPORTADA);
  }

  if (OUTRAS_LOJAS.test(host)) return falha(MSG_URL_NAO_SUPORTADA);
  return falha('Não reconheci a loja desse endereço. Por enquanto o Disparo manual aceita AliExpress e Shopee.');
}
