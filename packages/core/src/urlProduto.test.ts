import { describe, expect, it } from 'vitest';
import { identificarProduto, LOJAS_DISPARO_MANUAL, MSG_URL_NAO_SUPORTADA } from './index';

const ok = (marketplace: string, externalId: string) => ({ ok: true, marketplace, externalId });

describe('identificarProduto (endereço completo → loja + id)', () => {
  it('AliExpress: /item/<id>.html, com ?query, com subdomínio e em .us', () => {
    expect(identificarProduto('https://pt.aliexpress.com/item/1005006123456789.html')).toEqual(ok('aliexpress', '1005006123456789'));
    expect(identificarProduto('https://www.aliexpress.com/item/1005006123456789.html?spm=a2g0o.productlist&gatewayAdapt=glo2bra')).toEqual(ok('aliexpress', '1005006123456789'));
    expect(identificarProduto('https://aliexpress.us/item/3256805000000001.html#reviews')).toEqual(ok('aliexpress', '3256805000000001'));
  });

  it('Shopee: /product/<shop>/<item> e …-i.<shop>.<item>, com ?query', () => {
    expect(identificarProduto('https://shopee.com.br/product/123456/7890123')).toEqual(ok('shopee', '7890123'));
    expect(identificarProduto('https://shopee.com.br/product/123456/7890123?sp_atk=abc&xptdk=def')).toEqual(ok('shopee', '7890123'));
    expect(identificarProduto('https://shopee.com.br/Fone-Bluetooth-TWS-i.123456.7890123')).toEqual(ok('shopee', '7890123'));
    expect(identificarProduto('https://shopee.com.br/Fone-Bluetooth-TWS-i.123456.7890123?sp_atk=abc')).toEqual(ok('shopee', '7890123'));
  });

  it('espaços nas pontas não atrapalham; http também é lido', () => {
    expect(identificarProduto('  https://shopee.com.br/product/1/2  ')).toEqual(ok('shopee', '2'));
    expect(identificarProduto('http://shopee.com.br/product/1/2')).toEqual(ok('shopee', '2'));
  });

  it('link curto: "ainda não suportado", sem resolver redirecionamento', () => {
    for (const u of ['https://s.shopee.com.br/AbCdEf', 'https://shp.ee/abc123', 'https://a.aliexpress.com/_mAbCdE', 'https://s.click.aliexpress.com/e/_oAbCd']) {
      expect(identificarProduto(u)).toEqual({ ok: false, erro: MSG_URL_NAO_SUPORTADA });
    }
    expect(MSG_URL_NAO_SUPORTADA).toMatch(/ainda não suportado.*endereço completo da página do produto/i);
  });

  it('página da loja que não é de produto (busca, categoria, home): não suportado', () => {
    for (const u of ['https://shopee.com.br/', 'https://shopee.com.br/search?keyword=fone', 'https://shopee.com.br/product/123456', 'https://www.aliexpress.com/w/wholesale-fone.html', 'https://www.aliexpress.com/item/abc.html']) {
      expect(identificarProduto(u)).toEqual({ ok: false, erro: MSG_URL_NAO_SUPORTADA });
    }
  });

  it('outras lojas conhecidas (sem buscarPorId): não suportado', () => {
    for (const u of ['https://www.amazon.com.br/dp/B0ABCDEFGH', 'https://www.mercadolivre.com.br/x/p/MLB123', 'https://produto.mercadolivre.com.br/MLB-123-x-_JM', 'https://www.kabum.com.br/produto/123456/x']) {
      expect(identificarProduto(u)).toEqual({ ok: false, erro: MSG_URL_NAO_SUPORTADA });
    }
  });

  it('loja desconhecida, lixo, vazio e esquema perigoso são recusados em português', () => {
    expect(identificarProduto('https://exemplo.com.br/item/123.html')).toMatchObject({ ok: false, erro: expect.stringContaining('Não reconheci a loja') });
    expect(identificarProduto('não é um endereço')).toMatchObject({ ok: false, erro: expect.stringContaining('Endereço inválido') });
    expect(identificarProduto('')).toMatchObject({ ok: false });
    expect(identificarProduto('javascript:alert(1)')).toMatchObject({ ok: false });
    expect(identificarProduto('ftp://shopee.com.br/product/1/2')).toMatchObject({ ok: false });
  });

  it('domínio parecido não passa (aliexpress.com.evil.com, falsoshopee.com.br)', () => {
    expect(identificarProduto('https://aliexpress.com.evil.com/item/1005006123456789.html')).toMatchObject({ ok: false });
    expect(identificarProduto('https://falsoshopee.com.br/product/1/2')).toMatchObject({ ok: false });
    expect(identificarProduto('https://shopee.com.br.evil.com/product/1/2')).toMatchObject({ ok: false });
  });

  it('só as lojas com buscarPorId estão na lista do Disparo manual', () => {
    expect(LOJAS_DISPARO_MANUAL).toEqual(['aliexpress', 'shopee']);
  });
});
