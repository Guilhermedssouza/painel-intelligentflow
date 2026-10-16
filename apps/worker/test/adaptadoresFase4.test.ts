// Fase 4A nos adaptadores: Shopee sem palavra-chave (modo geral), fallback avisado, rebusca por id nas duas lojas.
// Formatos tirados dos SDKs públicos (ae_sdk 0.6.0, n8n-nodes-shopee-affiliate 0.0.6): NÃO conferidos com chamada real.
import { describe, expect, it } from 'vitest';
import {
  METODO_DETALHE_ALIEXPRESS,
  criarAdaptadorAliExpress,
  paramsDetalheAliExpress,
} from '../src/marketplaces/aliexpress';
import { corpoBuscaShopee, corpoItemShopee, criarAdaptadorShopee } from '../src/marketplaces/shopee';

const credAe = { app_key: '512345', app_secret: 'SEGREDOAEFICTICIO0123456789ABCD', tracking_id: 'meutracking' };
const credSh = { app_id: '18300000001', secret: 'SEGREDOFICTICIO0123456789ABCDEF' };
const json = (corpo: unknown) => new Response(JSON.stringify(corpo), { status: 200, headers: { 'content-type': 'application/json' } });
const noShopee = (id: string, preco = '99.9') => ({ itemId: id, productName: `Produto ${id}`, imageUrl: `https://cf.shopee.com.br/${id}.jpg`, priceMin: preco, offerLink: `https://s.shopee.com.br/${id}`, sales: 100, ratingStar: '4.8' });

describe('Shopee', () => {
  it('modo geral: sem "keyword" na consulta, mais vendidos', () => {
    const q = JSON.parse(corpoBuscaShopee({ keyword: '', limite: 20, pagina: 2 })).query as string;
    expect(q).not.toMatch(/keyword/);
    expect(q).toMatch(/sortType: 2, page: 2, limit: 20\)/);
    expect(JSON.parse(corpoBuscaShopee({ keyword: 'fone', limite: 5 })).query).toMatch(/keyword: "fone"/);
  });
  it('fallback: 1ª página vazia → avisa (log + resumo) e usa a consulta antiga', async () => {
    const corpos: string[] = [];
    const a = criarAdaptadorShopee({
      fetchFn: (async (_u: string, init: RequestInit) => {
        corpos.push(String(init.body));
        return json({ data: { productOfferV2: { nodes: corpos.length === 1 ? [] : [noShopee('1')] } } });
      }) as never,
    });
    const avisos: string[] = [];
    const r = await a.search(credSh, { keyword: 'fone', limite: 10, aoUsarReserva: (m) => void avisos.push(m) });
    expect(avisos).toEqual(['fallback_ordenacao']);
    expect(r).toHaveLength(1);
    expect(JSON.parse(corpos[1]!).query).toMatch(/listType: 0, sortType: 5/);
  });
  it('rebusca por id: itemId sem aspas; produto ausente = null; id inválido não vira consulta', async () => {
    expect(JSON.parse(corpoItemShopee('123456')).query).toMatch(/productOfferV2\(itemId: 123456, page: 1, limit: 1\)/);
    expect(() => corpoItemShopee('1 } evil {')).toThrow();
    let resposta = [noShopee('123456', '79.9')];
    const a = criarAdaptadorShopee({ fetchFn: (async () => json({ data: { productOfferV2: { nodes: resposta } } })) as never });
    expect(await a.buscarPorId!(credSh, '123456')).toMatchObject({ externalId: '123456', price: 7990 });
    resposta = [];
    expect(await a.buscarPorId!(credSh, '123456')).toBeNull();
  });
});

describe('AliExpress', () => {
  it('rebusca por id: productdetail.get com product_ids, BRL e país BR, sem session', async () => {
    const p = paramsDetalheAliExpress(credAe, '1005001', 1);
    expect(p).toMatchObject({ method: METODO_DETALHE_ALIEXPRESS, product_ids: '1005001', target_currency: 'BRL', country: 'BR', tracking_id: 'meutracking' });
    const urls: string[] = [];
    const produto = { product_id: '1005001', product_title: 'Fone', product_main_image_url: 'https://ae01.alicdn.com/x.jpg', target_sale_price: '50.5', target_sale_price_currency: 'BRL', target_original_price: '90', target_original_price_currency: 'BRL' };
    let produtos: unknown[] = [produto];
    const a = criarAdaptadorAliExpress({
      fetchFn: (async (u: string) => {
        urls.push(u);
        return json({ aliexpress_affiliate_productdetail_get_response: { resp_result: { resp_code: 200, result: { products: { product: produtos } } } } });
      }) as never,
    });
    expect(await a.buscarPorId!(credAe, '1005001')).toMatchObject({ externalId: '1005001', price: 5050, originalPrice: 9000 });
    expect(urls[0]).toMatch(/method=aliexpress\.affiliate\.productdetail\.get/);
    expect(urls[0]).not.toMatch(/session|access_token/);
    produtos = [];
    expect(await a.buscarPorId!(credAe, '1005001')).toBeNull();
    await expect(a.buscarPorId!(credAe, 'abc')).rejects.toThrow();
  });
});
