// Fase 7A.6: o post do ML mostra o preço como o anúncio mostra (Pix / cupom), com os 3 exemplos reais de 23/10/2026.
import { describe, expect, it } from 'vitest';
import { calcularDesconto, LIMITE_LEGENDA_TELEGRAM, TEMPLATES_PRONTOS, FILTROS_PADRAO, descontoDaOferta, filtrarOferta, ofertaDeLinhaFila, precoDoAnuncio, renderizar, type LinhaFila, type Offer } from '../src';

const CUPOM = 'Cupom disponível na página do produto (ative antes de comprar)';
const base: Offer = {
  marketplace: 'mercadolivre',
  externalId: 'MLB1',
  title: 'Produto de teste',
  url: 'https://www.mercadolivre.com.br/p/MLB1',
  affiliateUrl: 'https://meli.la/1abcDeF',
  imageUrl: 'https://http2.mlstatic.com/x.webp',
  price: 0,
};
const PIX60: Offer = { ...base, price: 29_900, conditionalPrice: 27_508, priceCondition: 'pix', originalPrice: 69_900 };
const CUPOM62: Offer = { ...base, price: 2725, conditionalPrice: 2625, priceCondition: 'cupom', originalPrice: 6989, coupon: CUPOM };
const PIX25: Offer = { ...base, price: 23_990, conditionalPrice: 17_992, priceCondition: 'pix', originalPrice: 23_990 };

const SEMENTE = 'item-1';
const r = (template: string, oferta: Offer, canal: 'whatsapp' | 'telegram') => renderizar({ template, oferta, canal, semente: SEMENTE });

describe('precoDoAnuncio / desconto', () => {
  it('desconto é do preço do anúncio, não do cheio', () => {
    expect(precoDoAnuncio(PIX60)).toBe(27_508);
    expect(descontoDaOferta(PIX60).desconto).toBe(60); // 60,65% truncado, igual à página
    expect(descontoDaOferta(PIX25).desconto).toBe(25); // com o cheio seria undefined (antigo = cheio)
    expect(descontoDaOferta(CUPOM62).desconto).toBe(62);
  });
  it('sem condição, ou condição inválida (preço do anúncio > cheio ou ≤ 0): usa price', () => {
    expect(precoDoAnuncio({ ...PIX60, priceCondition: undefined })).toBe(29_900);
    expect(precoDoAnuncio({ ...PIX60, conditionalPrice: 30_000 })).toBe(29_900);
    expect(precoDoAnuncio({ ...PIX60, conditionalPrice: 0 })).toBe(29_900);
  });
  it('anti-desconto falso (80%) e desconto mínimo valem sobre o desconto do anúncio', () => {
    // 400 → Pix 275,08 = 31% (contra o cheio 299 seriam 25%)
    const o: Offer = { ...PIX60, originalPrice: 40_000 };
    expect(filtrarOferta(o, { ...FILTROS_PADRAO, descontoMin: 30, descontoMax: 80 })).toMatchObject({ aprovada: true, desconto: 31 });
    // 3000 → Pix 275,08 = 90% (truncado; contra o cheio 299 seriam 90%): ambos suspeitos
    expect(filtrarOferta({ ...PIX60, originalPrice: 300_000 }, { ...FILTROS_PADRAO, descontoMax: 80 })).toMatchObject({ aprovada: false, motivo: 'desconto_acima_do_maximo' });
    // 330 → Pix 275,08 = 16% truncado (< 20); 330 → cheio 299 = 9%
    expect(filtrarOferta({ ...PIX60, originalPrice: 33_000 }, { ...FILTROS_PADRAO, descontoMin: 20 })).toMatchObject({ aprovada: false, motivo: 'desconto_abaixo_do_minimo', detalhe: '16%' });
  });
});

describe('calcularDesconto trunca (igual ao ML)', () => {
  it('60,65% vira 60 e conta em centavos inteiros (sem erro de ponto flutuante)', () => {
    expect(calcularDesconto(27_508, 69_900)).toBe(60);
    // (1000 − 710) / 1000 em ponto flutuante dá 28,999…; em centavos inteiros dá 29 exato
    expect(calcularDesconto(710, 1000)).toBe(29);
    expect(calcularDesconto(9_950, 10_000)).toBeUndefined(); // 0,5% trunca para 0: sem desconto
  });
});

describe('texto do preço no post', () => {
  it('Pix: "R$ 275,08 no Pix (ou R$ 299,00 em outros meios)"', () => {
    expect(r('{preco}', PIX60, 'whatsapp').texto).toBe('R$ 275,08 no Pix (ou R$ 299,00 em outros meios)');
    expect(r('{preco_de_por}', PIX60, 'whatsapp').texto).toBe('*DE R$ 699,00 | POR R$ 275,08 no Pix (ou R$ 299,00 em outros meios)*');
    expect(r('{preco_completo}', PIX60, 'whatsapp').texto).toBe('De ~R$ 699,00~ por *R$ 275,08 no Pix (ou R$ 299,00 em outros meios)* (60% OFF)');
    expect(r('{desconto} {preco_antigo}', PIX60, 'whatsapp').texto).toBe('60% R$ 699,00');
  });
  it('Cupom: "R$ 26,25 com cupom" e nunca o 27,25', () => {
    expect(r('{preco}', CUPOM62, 'whatsapp').texto).toBe('R$ 26,25 com cupom');
    expect(r('{preco_de_por}', CUPOM62, 'whatsapp').texto).toBe('*DE R$ 69,89 | POR R$ 26,25 com cupom*');
    expect(r('{preco_completo}', CUPOM62, 'telegram').texto).toBe('De <s>R$ 69,89</s> por <b>R$ 26,25 com cupom</b> (62% OFF)');
  });
  it('Pix com antigo = cheio: tem desconto (25%) e o "ou R$ 239,90"', () => {
    expect(r('{preco_de_por}', PIX25, 'whatsapp').texto).toBe('*DE R$ 239,90 | POR R$ 179,92 no Pix (ou R$ 239,90 em outros meios)*');
    expect(r('{desconto}', PIX25, 'whatsapp').texto).toBe('25%');
  });
  it('Pix sem diferença para o cheio não repete "outros meios"; sem condição fica igual a antes', () => {
    expect(r('{preco}', { ...PIX60, price: 27_508 }, 'whatsapp').texto).toBe('R$ 275,08 no Pix');
    expect(r('{preco}', { ...PIX60, priceCondition: undefined, conditionalPrice: undefined }, 'whatsapp').texto).toBe('R$ 299,00');
    expect(r('{preco_de_por}', { ...base, price: 5000, originalPrice: 10_000 }, 'whatsapp').texto).toBe('*DE R$ 100,00 | POR R$ 50,00*');
  });
});

describe.each([
  ['Pix 60%', PIX60, 'R$ 275,08 no Pix (ou R$ 299,00 em outros meios)'],
  ['Cupom 62%', CUPOM62, 'R$ 26,25 com cupom'],
  ['Pix 25% (antigo = cheio)', PIX25, 'R$ 179,92 no Pix (ou R$ 239,90 em outros meios)'],
])('os 7 modelos prontos — %s', (_n, oferta, trecho) => {
  it.each(TEMPLATES_PRONTOS.map((t) => [t.id, t.template] as const))('%s: WA e TG mostram o preço do anúncio e cabem em 1024', (_id, template) => {
    for (const canal of ['whatsapp', 'telegram'] as const) {
      const s = r(template, oferta, canal);
      expect(s.texto).toContain(trecho);
      expect(s.desconhecidas).toEqual([]);
      if (canal === 'telegram') expect(s.caracteres).toBeLessThanOrEqual(LIMITE_LEGENDA_TELEGRAM);
      // O preço cheio sozinho (sem o "no Pix"/"com cupom" antes) não vira o preço do post: o único R$ 299,00 / 27,25 é o "outros meios".
      if (oferta === CUPOM62) expect(s.texto).not.toContain('27,25');
    }
  });
});

describe('padrao_if (texto final)', () => {
  const pif = TEMPLATES_PRONTOS.find((t) => t.id === 'padrao_if')!.template;
  it('Pix e Cupom', () => {
    expect(r(pif, PIX60, 'whatsapp').texto).toContain('🔥 *DE R$ 699,00 | POR R$ 275,08 no Pix (ou R$ 299,00 em outros meios)*');
    expect(r(pif, CUPOM62, 'whatsapp').texto).toContain(`🔥 *DE R$ 69,89 | POR R$ 26,25 com cupom*\n\n🎟️ ${CUPOM}`);
  });
});

describe('fila ↔ oferta (colunas da 0010)', () => {
  const linha = {
    id: 'i', account_id: 'a', group_id: 'g', marketplace: 'mercadolivre', external_id: 'MLB1', title: 't', url: 'u', affiliate_url: 'https://meli.la/x', image_url: null,
    price_cents: 29_900, original_price_cents: 69_900, discount_pct: 60, discount_source: 'calculado', coupon: null, installments: null, unit_price: null, rating: null,
    reviews: null, sales: null, custom_text: null, source: 'automacao', status: 'pendente', error: null, created_at: '', sent_at: null,
    price_condition: 'pix', conditional_price_cents: 27_508, ml_catalog: true,
  } as unknown as LinhaFila;
  it('ofertaDeLinhaFila leva os três campos; linha antiga (sem eles) segue igual', () => {
    expect(ofertaDeLinhaFila(linha)).toMatchObject({ priceCondition: 'pix', conditionalPrice: 27_508, mlCatalog: true });
    const velha = ofertaDeLinhaFila({ ...linha, price_condition: null, conditional_price_cents: null, ml_catalog: false });
    expect(velha).toMatchObject({ priceCondition: undefined, conditionalPrice: undefined, mlCatalog: undefined });
  });
});
