import { describe, expect, it } from 'vitest';
import { centavosDoAriaMl, identificarProdutoMl, MSG_ML_COM_FILTRO, ofertaDaPaginaMl, type PaginaMl } from '../src';

const CAT = 'https://www.mercadolivre.com.br/jogo-de-panelas-ceramico-triplo-inducao-vitrex-ecoglid-5-pecas-cor-baunilha/p/MLB67003545';
const IMG = 'https://http2.mlstatic.com/D_NQ_NP_880380-MLA112602247810_062026-O.webp';

describe('identificarProdutoMl', () => {
  it('catálogo, anúncio /up/ e produto.mercadolivre; tira query e #', () => {
    expect(identificarProdutoMl(`${CAT}?searchVariation=1#reviews`)).toEqual({ ok: true, externalId: 'MLB67003545', catalogo: true, url: CAT });
    expect(identificarProdutoMl('https://www.mercadolivre.com.br/mala-de-viagem-10kg/up/MLBU3365710869?x=1')).toEqual({
      ok: true,
      externalId: 'MLBU3365710869',
      catalogo: false,
      url: 'https://www.mercadolivre.com.br/mala-de-viagem-10kg/up/MLBU3365710869',
    });
    expect(identificarProdutoMl('https://produto.mercadolivre.com.br/MLB-3825875045-tenis-feminino-infantil-_JM?matt=1')).toEqual({
      ok: true,
      externalId: 'MLB3825875045',
      catalogo: false,
      url: 'https://produto.mercadolivre.com.br/MLB-3825875045-tenis-feminino-infantil-_JM',
    });
  });

  it('catálogo com vendedor escolhido (pdp_filters) é recusado', () => {
    expect(identificarProdutoMl(`${CAT}?pdp_filters=item_id:MLB123`)).toEqual({ ok: false, erro: MSG_ML_COM_FILTRO });
  });

  it('busca, lista, outro site, http e lixo: recusa', () => {
    for (const u of ['https://lista.mercadolivre.com.br/fone', 'https://www.mercadolivre.com.br/ofertas', 'https://www.mercadolivre.com.br.golpe.com/x/p/MLB123456', 'http://www.mercadolivre.com.br/x/p/MLB123456', 'https://meli.la/abc', 'nada']) {
      expect(identificarProdutoMl(u).ok).toBe(false);
    }
  });
});

describe('centavosDoAriaMl', () => {
  it('lê o texto de acessibilidade do ML', () => {
    expect(centavosDoAriaMl('275 reales con 08 centavos')).toBe(27508);
    expect(centavosDoAriaMl('Antes: 699 reales')).toBe(69900);
    expect(centavosDoAriaMl('141 reales con 55 centavos')).toBe(14155);
    expect(centavosDoAriaMl('1.299 reales con 9 centavos')).toBe(129909);
    expect(centavosDoAriaMl('299 reais com 90 centavos')).toBe(29990);
    expect(centavosDoAriaMl('Grátis')).toBeNull();
    expect(centavosDoAriaMl(null)).toBeNull();
  });
});

const base = (p: Partial<PaginaMl> = {}): PaginaMl => ({
  url: CAT,
  titulo: 'Jogo De Panelas Cerâmico Triplo Indução Vitrex Ecoglid 5 Peças',
  imagem: IMG,
  precos: ['Antes: 699 reales', '275 reales con 08 centavos', '299 reales'],
  textoPreco: 'R$ 699 R$ 275 , 08 60% OFF no Pix ou Saldo no Mercado Pago ou R$ 299 em outros meios Ver meios de pagamento e promoções',
  metaPreco: '275.08',
  ...p,
});

describe('ofertaDaPaginaMl', () => {
  it('Pix com "outros meios": preço = outros meios; condicional = o preço grande; catálogo marcado', () => {
    expect(ofertaDaPaginaMl(base())).toEqual({
      ok: true,
      oferta: {
        marketplace: 'mercadolivre',
        externalId: 'MLB67003545',
        title: 'Jogo De Panelas Cerâmico Triplo Indução Vitrex Ecoglid 5 Peças',
        url: CAT,
        imageUrl: IMG,
        price: 29900,
        originalPrice: 69900,
        priceCondition: 'pix',
        conditionalPrice: 27508,
        mlCatalog: true,
      },
    });
  });

  it('relâmpago sem condição (a Bolsa de 26/10): preço = o grande; antigo mantido', () => {
    const r = ofertaDaPaginaMl(base({ precos: ['Antes: 400 reales', '141 reales con 55 centavos'], textoPreco: 'R$ 400 R$ 141 , 55 64% OFF 12x R$ 13 , 99', metaPreco: '141.55' }));
    expect(r).toMatchObject({ ok: true, oferta: { price: 14155, originalPrice: 40000 } });
    expect(r.ok && r.oferta.priceCondition).toBeUndefined();
  });

  it('cupom sem "outros meios": preço = condicional = o grande', () => {
    const r = ofertaDaPaginaMl(base({ precos: ['Antes: 69 reales con 89 centavos', '26 reales con 25 centavos'], textoPreco: 'R$ 69,89 R$ 26,25 62% OFF com Cupom', metaPreco: '26.25' }));
    expect(r).toMatchObject({ ok: true, oferta: { price: 2625, conditionalPrice: 2625, priceCondition: 'cupom', originalPrice: 6989 } });
  });

  it('preço grande diferente do meta da página: recusa (leitura errada)', () => {
    expect(ofertaDaPaginaMl(base({ metaPreco: '280.00' }))).toMatchObject({ ok: false, erro: expect.stringMatching(/mudou/) });
  });

  it('antigo menor ou igual ao preço é descartado', () => {
    const r = ofertaDaPaginaMl(base({ precos: ['Antes: 100 reales', '141 reales'], textoPreco: 'R$ 141', metaPreco: '141' }));
    expect(r.ok && r.oferta.originalPrice).toBeUndefined();
  });

  it('foto fora do mlstatic, título vazio, sem preço ou endereço que não é produto: recusa', () => {
    expect(ofertaDaPaginaMl(base({ imagem: 'https://golpe.example/x.jpg' })).ok).toBe(false);
    expect(ofertaDaPaginaMl(base({ imagem: 'javascript:alert(1)' })).ok).toBe(false);
    expect(ofertaDaPaginaMl(base({ titulo: '  ' })).ok).toBe(false);
    expect(ofertaDaPaginaMl(base({ precos: ['Antes: 699 reales'] })).ok).toBe(false);
    expect(ofertaDaPaginaMl(base({ url: 'https://lista.mercadolivre.com.br/panela' })).ok).toBe(false);
  });
});

describe('ofertaDaPaginaMl com o que a extensão leu de verdade (Chrome do dono, 26/10/2026)', () => {
  it('catálogo, Pix + outros meios (panelas Vitrex)', () => {
    const r = ofertaDaPaginaMl({
      url: CAT,
      titulo: 'Jogo De Panelas Cerâmico Triplo Indução Vitrex Ecoglid 5 Peças Cor Baunilha',
      imagem: IMG,
      precos: ['Antes: 699 reales', '275 reales con 08 centavos', '299 reales'],
      textoPreco: 'R$\n699\nR$\n275\n,\n08\n60% OFF\nno Pix ou Saldo no Mercado Pago\n\nou \nR$\n299\n em outros meios\n\nVer meios de pagamento e promoções',
      metaPreco: '275.08',
    });
    expect(r).toMatchObject({ ok: true, oferta: { price: 29900, conditionalPrice: 27508, priceCondition: 'pix', originalPrice: 69900, mlCatalog: true } });
  });

  it('anúncio /up/, Pix + outros meios (mala)', () => {
    const r = ofertaDaPaginaMl({
      url: 'https://www.mercadolivre.com.br/mala-de-viagem-10kg-promocao-rodas-360-miami-com-frasqueira/up/MLBU3365710869',
      titulo: 'Mala De Viagem 10kg Promoção Rodas 360° Miami Com Frasqueira',
      imagem: 'https://http2.mlstatic.com/D_NQ_NP_733123-MLB94125910588_102025-O-mala-de-viagem-10kg-promocao-rodas-360-miami-com-frasqueira.webp',
      precos: ['Antes: 361 reales con 62 centavos', '215 reales con 70 centavos', '227 reales con 05 centavos'],
      textoPreco: 'R$\n361\n,\n62\nR$\n215\n,\n70\n40% OFF\nno Pix\n\nou \nR$\n227\n,\n05\n em outros meios\n\nVer meios de pagamento e promoções',
      metaPreco: '215.70',
    });
    expect(r).toMatchObject({ ok: true, oferta: { externalId: 'MLBU3365710869', price: 22705, conditionalPrice: 21570, priceCondition: 'pix', originalPrice: 36162 } });
    expect(r.ok && r.oferta.mlCatalog).toBeUndefined();
  });
});
