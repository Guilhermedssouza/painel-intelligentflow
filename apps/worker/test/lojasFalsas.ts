// AliExpress e Shopee falsas, no nível HTTP: conferem a assinatura com o segredo "certo" e respondem
// com as fixtures sintéticas. Assim as rotas testam a cadeia inteira (adaptador real + fetch falso).

import { readFileSync } from 'node:fs';
import { assinarAliExpress } from '../src/marketplaces/aliexpress';
import { criarAdaptadorAliExpress } from '../src/marketplaces/aliexpress';
import { assinarShopee, criarAdaptadorShopee } from '../src/marketplaces/shopee';
import type { Adaptadores } from '../src/marketplaces/registro';

const fixture = (nome: string) => readFileSync(new URL(`./fixtures/${nome}`, import.meta.url), 'utf8');

export const AE_CERTA = { app_key: '512345', app_secret: 'SEGREDOAEFICTICIO0123456789ABCD', tracking_id: 'meutracking' };
export const SHOPEE_CERTA = { app_id: '18300000001', secret: 'SEGREDOFICTICIO0123456789ABCDEF' };

export function lojasFalsas(o: { aeFora?: boolean } = {}) {
  const urls: string[] = [];
  const corpos: string[] = [];
  /** Segredo que a AliExpress falsa aceita (o teste troca para simular secret trocado na loja). */
  const estado = { aeSecret: AE_CERTA.app_secret, aeFora: !!o.aeFora };
  const fetchFn: typeof fetch = async (entrada, init) => {
    const url = String(entrada);
    urls.push(url);
    if (typeof init?.body === 'string') corpos.push(init.body);
    if (url.startsWith('https://api-sg.aliexpress.com/sync')) {
      if (estado.aeFora) throw new TypeError('fetch failed');
      const p = Object.fromEntries(new URL(url).searchParams);
      const { sign, ...resto } = p;
      if (resto.app_key !== AE_CERTA.app_key) {
        return Response.json({ error_response: { code: 'isv.appkey-not-exists', msg: 'Invalid app Key' } });
      }
      if (sign !== assinarAliExpress(resto, estado.aeSecret)) {
        return Response.json({ error_response: { code: 'IncompleteSignature', msg: 'The request signature does not conform to platform standards' } });
      }
      if (resto.method === 'aliexpress.affiliate.link.generate') {
        return new Response(fixture('aliexpress-link-generate.sintetica.json'), { headers: { 'content-type': 'application/json' } });
      }
      return new Response(fixture('aliexpress-product-query.sintetica.json'), { headers: { 'content-type': 'application/json' } });
    }
    if (url === 'https://open-api.affiliate.shopee.com.br/graphql') {
      const auth = String((init?.headers as Record<string, string>).authorization);
      const m = /^SHA256 Credential=(\d+), Timestamp=(\d+), Signature=([0-9a-f]{64})$/.exec(auth);
      const ok = m && m[1] === SHOPEE_CERTA.app_id && m[3] === assinarShopee(m[1], Number(m[2]), String(init?.body), SHOPEE_CERTA.secret);
      if (!ok) return Response.json({ errors: [{ message: 'Invalid Signature', extensions: { code: 10020, message: 'Invalid Signature' } }] });
      return new Response(fixture('shopee-product-offer-v2.sintetica.json'), { headers: { 'content-type': 'application/json' } });
    }
    throw new Error(`URL inesperada: ${url}`);
  };
  const adaptadores: Adaptadores = {
    aliexpress: criarAdaptadorAliExpress({ fetchFn }),
    shopee: criarAdaptadorShopee({ fetchFn }),
  };
  return { adaptadores, urls, corpos, estado };
}
