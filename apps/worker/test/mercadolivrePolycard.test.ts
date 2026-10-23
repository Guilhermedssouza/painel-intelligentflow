// Normalização do hub de afiliados do Mercado Livre (funções puras). Cards no formato visto em 20/10/2026, valores fictícios.

import { describe, expect, it } from 'vitest';
import { CUPOM_NA_PAGINA, analisarCardHub, comissaoDoTexto, imagemDoCard, limparUrlProduto, normalizarCardHub, normalizarRespostaHub, notaDoTexto, urlDoCard, vendasDoTexto } from '../src/marketplaces/mercadolivrePolycard';

const alt = (nota: string, vendas: string) => `Classificação ${nota} de 5 estrelas. Mais de ${vendas} produtos vendidos.`;

type Comp = { type: string } & Record<string, unknown>;
function card(extra: { price?: Record<string, unknown>; comps?: Comp[]; meta?: Record<string, unknown>; pictures?: unknown } = {}) {
  return {
    metadata: { id: 'MLB000000001', type: 'product', url: 'www.mercadolivre.com.br/produto-ficticio/p/MLB000000001', extra_commission: 'false', ...extra.meta },
    pictures: extra.pictures ?? { pictures: [{ id: '000000-MLB00000001_012026' }] },
    components: [
      { type: 'title', title: { text: 'Produto Fictício' } },
      { type: 'price', price: { current_price: { value: 37.98 }, previous_price: { value: 59.9 }, discount_label: { text: '36% OFF' }, ...extra.price } },
      { type: 'review_compacted', review_compacted: { alt_text: alt('4.8', '10mil') } },
      { type: 'chip', chip: { pill: { text: 'GANHOS 5%' } } },
      ...(extra.comps ?? []),
    ] as Comp[],
  };
}

describe('vendasDoTexto (abreviações do hub)', () => {
  it.each([
    ['25', 25],
    ['1000', 1000],
    ['5mil', 5000],
    ['10mil', 10_000],
    ['250mil', 250_000],
    ['1M', 1_000_000],
    ['2,5mil', 2500],
    ['1.000', 1000],
    ['2M', 2_000_000],
  ])('"%s" → %d', (v, n) => expect(vendasDoTexto(alt('4.8', v))).toBe(n));

  it('texto sem vendas, vazio ou só com a nota → undefined (o filtro só barra "quando a loja informa")', () => {
    expect(vendasDoTexto('Classificação 4.8 de 5 estrelas.')).toBeUndefined();
    expect(vendasDoTexto('')).toBeUndefined();
    expect(vendasDoTexto('Novo')).toBeUndefined();
  });
  it('a nota nunca é confundida com vendas', () => {
    expect(vendasDoTexto('Classificação 4.8 de 5 estrelas.')).toBeUndefined();
    expect(vendasDoTexto(alt('4.8', '25'))).toBe(25);
  });
});

describe('notaDoTexto', () => {
  it('lê a nota; ausente, vazia ou fora de 0–5 → undefined', () => {
    expect(notaDoTexto(alt('4.8', '25'))).toBe(4.8);
    expect(notaDoTexto(alt('4,5', '25'))).toBe(4.5);
    expect(notaDoTexto('Mais de 10mil produtos vendidos.')).toBeUndefined();
    expect(notaDoTexto('')).toBeUndefined();
    expect(notaDoTexto(alt('7.2', '25'))).toBeUndefined();
  });
});

describe('comissaoDoTexto', () => {
  it('GANHOS e GANHOS EXTRAS', () => {
    expect(comissaoDoTexto('GANHOS 5%')).toEqual({ pct: 5, extra: false });
    expect(comissaoDoTexto('GANHOS EXTRAS 31%')).toEqual({ pct: 31, extra: true });
    expect(comissaoDoTexto('FRETE GRÁTIS')).toBeUndefined();
  });
});

describe('url (vem SEM https:// no hub)', () => {
  it('prefixa https:// e tira ?query e #fragmento (passa pelo limparUrlProduto)', () => {
    expect(urlDoCard('www.mercadolivre.com.br/x/p/MLB1?pdp_filters=a#polycard_client=b')).toBe('https://www.mercadolivre.com.br/x/p/MLB1');
    expect(urlDoCard('produto.mercadolivre.com.br/MLB-1-x-_JM')).toBe('https://produto.mercadolivre.com.br/MLB-1-x-_JM');
    expect(urlDoCard('www.mercadolivre.com.br/x/up/MLBU1')).toBe('https://www.mercadolivre.com.br/x/up/MLBU1');
  });
  it('já com https fica igual; http, vazio e lixo não valem', () => {
    expect(urlDoCard('https://www.mercadolivre.com.br/x/p/MLB1')).toBe('https://www.mercadolivre.com.br/x/p/MLB1');
    expect(urlDoCard('http://www.mercadolivre.com.br/x')).toBeUndefined();
    expect(urlDoCard('')).toBeUndefined();
    expect(urlDoCard(undefined)).toBeUndefined();
  });
  it('limparUrlProduto mantém só esquema + host + caminho', () => {
    expect(limparUrlProduto('https://a.b/c/d?e=1#f')).toBe('https://a.b/c/d');
    expect(() => limparUrlProduto('sem esquema')).toThrow();
  });
});

describe('imagemDoCard', () => {
  it('monta a URL .webp de 1200 px pelo id; id ausente ou com caractere estranho → vazio', () => {
    expect(imagemDoCard('000000-MLB00000001_012026')).toBe('https://http2.mlstatic.com/D_NQ_NP_000000-MLB00000001_012026-F.webp');
    expect(imagemDoCard(undefined)).toBe('');
    expect(imagemDoCard('a/../b')).toBe('');
  });
});

describe('normalizarCardHub', () => {
  it('card completo → Offer', () => {
    expect(normalizarCardHub(card())).toEqual({
      marketplace: 'mercadolivre',
      externalId: 'MLB000000001',
      title: 'Produto Fictício',
      url: 'https://www.mercadolivre.com.br/produto-ficticio/p/MLB000000001',
      affiliateUrl: undefined,
      imageUrl: 'https://http2.mlstatic.com/D_NQ_NP_000000-MLB00000001_012026-F.webp',
      price: 3798,
      originalPrice: 5990,
      rating: 4.8,
      sales: 10_000,
      raw: { tipo: 'product', extra_commission: false, comissao_pct: 5, comissao_extra: false },
    });
  });

  it('preço em centavos sem erro de float (37.98 → 3798, 0.1+0.2 não existe aqui)', () => {
    expect(normalizarCardHub(card({ price: { current_price: { value: 1.15 }, previous_price: { value: 2.3 } } }))).toMatchObject({ price: 115, originalPrice: 230 });
  });

  it('originalPrice SÓ se maior que o atual; igual, menor ou ausente → undefined', () => {
    expect(normalizarCardHub(card({ price: { previous_price: { value: 37.98 } } }))!.originalPrice).toBeUndefined();
    expect(normalizarCardHub(card({ price: { previous_price: { value: 30 } } }))!.originalPrice).toBeUndefined();
    expect(normalizarCardHub(card({ price: { previous_price: undefined } }))!.originalPrice).toBeUndefined();
    expect(normalizarCardHub(card({ price: { previous_price: { value: 37.99 } } }))!.originalPrice).toBe(3799);
  });

  it('discount_label NÃO é usado (o atual pode ser o "no Pix")', () => {
    const o = normalizarCardHub(card({ price: { discount_label: { text: '90% OFF' } } }))!;
    expect(o.originalPrice).toBe(5990);
    expect(JSON.stringify(o)).not.toContain('90%');
  });

  it('metadata.extra_commission é texto "true"/"false"', () => {
    expect(normalizarCardHub(card({ meta: { extra_commission: 'true' } }))!.raw).toMatchObject({ extra_commission: true });
    expect(normalizarCardHub(card({ meta: { extra_commission: 'false' } }))!.raw).toMatchObject({ extra_commission: false });
  });

  it('sem avaliação no card: rating e sales undefined, o resto vale', () => {
    const c = card();
    c.components = c.components.filter((x) => x.type !== 'review_compacted');
    expect(normalizarCardHub(c)).toMatchObject({ rating: undefined, sales: undefined, price: 3798 });
  });

  it('nota presente e vendas ausentes (ou o contrário): cada uma por si', () => {
    const so = (texto: string) => {
      const c = card();
      c.components = c.components.map((x) => (x.type === 'review_compacted' ? { type: 'review_compacted', review_compacted: { alt_text: texto } } : x));
      return normalizarCardHub(c)!;
    };
    expect(so('Classificação 4.8 de 5 estrelas.')).toMatchObject({ rating: 4.8, sales: undefined });
    expect(so('Mais de 25 produtos vendidos.')).toMatchObject({ rating: undefined, sales: 25 });
    expect(so('')).toMatchObject({ rating: undefined, sales: undefined });
  });

  it('GANHOS EXTRAS vai para o raw', () => {
    const c = card();
    c.components = c.components.map((x) => (x.type === 'chip' ? { type: 'chip', chip: { pill: { text: 'GANHOS EXTRAS 31%' } } } : x));
    expect(normalizarCardHub(c)!.raw).toMatchObject({ comissao_pct: 31, comissao_extra: true });
  });

  it('sem id, sem título, sem preço ou sem URL → null', () => {
    expect(normalizarCardHub(card({ meta: { id: '' } }))).toBeNull();
    expect(normalizarCardHub(card({ meta: { id: undefined } }))).toBeNull();
    expect(normalizarCardHub(card({ meta: { url: undefined } }))).toBeNull();
    expect(normalizarCardHub(card({ meta: { url: '' } }))).toBeNull();
    expect(normalizarCardHub(card({ price: { current_price: undefined } }))).toBeNull();
    expect(normalizarCardHub(card({ price: { current_price: { value: 0 } } }))).toBeNull();
    const semTitulo = card();
    semTitulo.components = semTitulo.components.filter((x) => x.type !== 'title');
    expect(normalizarCardHub(semTitulo)).toBeNull();
    expect(normalizarCardHub(null)).toBeNull();
    expect(normalizarCardHub('x')).toBeNull();
  });

  it('sem foto: imageUrl vazio (quem descarta é o pipeline)', () => {
    expect(normalizarCardHub(card({ pictures: {} }))!.imageUrl).toBe('');
  });
});

describe('normalizarRespostaHub', () => {
  it('descarta os cards ruins e mantém os bons, na ordem', () => {
    const r = { polycard_client_model: { polycards: [card(), card({ meta: { id: '' } }), card({ meta: { id: 'MLB000000002' } })] } };
    expect(normalizarRespostaHub(r).map((o) => o.externalId)).toEqual(['MLB000000001', 'MLB000000002']);
  });
  it('lista vazia → []; formato inesperado → erro temporário', () => {
    expect(normalizarRespostaHub({ polycard_client_model: { polycards: [] } })).toEqual([]);
    expect(() => normalizarRespostaHub({})).toThrow(/formato inesperado/);
    expect(() => normalizarRespostaHub(null)).toThrow();
  });
});

describe('preço condicionado (Pix / cupom) — exemplos reais de 23/10/2026', () => {
  const parcelas = (total: unknown, parcela = 507.6) => ({
    text: '{o} {price_total} {en} 10x {price} sem juros',
    values: [
      { key: 'o', type: 'label', label: { text: 'ou' } },
      { key: 'price_total', type: 'price', price: { value: total, currency: 'BRL' } },
      { key: 'en', type: 'label', label: { text: 'em' } },
      { key: 'price', type: 'price', price: { value: parcela, currency: 'BRL' } },
    ],
  });
  const c = (atual: number, antigo: number, rotulo: string, installments?: unknown) =>
    card({ price: { current_price: { value: atual }, previous_price: { value: antigo }, discount_label: { text: rotulo }, ...(installments === undefined ? {} : { installments }) } });

  it('"28% OFF no Pix": usa price_total, desconto sobre o preço cheio, guarda auditoria', () => {
    const o = normalizarCardHub(c(4923, 6879, '28% OFF no Pix', parcelas(5075)))!;
    expect(o.price).toBe(507_500);
    expect(o.originalPrice).toBe(687_900);
    expect(o.coupon).toBeUndefined();
    expect(o.raw).toMatchObject({ condicao: 'pix', preco_condicionado_centavos: 492_300 });
  });
  it('"60% OFF no Pix ou Saldo no Mercado Pago": price_total 299', () => {
    const o = normalizarCardHub(c(275.08, 700, '60% OFF no Pix ou Saldo no Mercado Pago', parcelas(299)))!;
    expect(o.price).toBe(29_900);
    expect(o.raw).toMatchObject({ condicao: 'pix' });
    expect(o.coupon).toBeUndefined();
  });
  it('"62% OFF com Cupom": price_total 27.25 e frase de cupom', () => {
    const o = normalizarCardHub(c(26.25, 70, '62% OFF com Cupom', parcelas(27.25)))!;
    expect(o.price).toBe(2725);
    expect(o.coupon).toBe(CUPOM_NA_PAGINA);
    expect(o.raw).toMatchObject({ condicao: 'cupom', preco_condicionado_centavos: 2625 });
  });
  it('preço cheio não menor que o antigo → sem preço antigo (desconto some em vez de inflar)', () => {
    expect(normalizarCardHub(c(26.25, 27, '62% OFF com Cupom', parcelas(27.25)))!.originalPrice).toBeUndefined();
  });
  it('sem condição: current_price, mesmo com parcela em installments', () => {
    const o = normalizarCardHub(c(37.98, 89.9, '57% OFF', { text: '10x {price}', values: [{ key: 'price', type: 'price', price: { value: 3.8 } }] }))!;
    expect(o.price).toBe(3798);
    expect(o.coupon).toBeUndefined();
    expect(o.raw).not.toHaveProperty('condicao');
  });
  it('sem condição e com price_total (não esperado): ignora price_total', () => {
    expect(normalizarCardHub(c(37.98, 89.9, '57% OFF', parcelas(40)))!.price).toBe(3798);
  });
  it('detecção sem acento e sem diferenciar maiúsculas', () => {
    expect(normalizarCardHub(c(10, 30, '60% OFF COM CUPOM', parcelas(12)))!.price).toBe(1200);
    expect(normalizarCardHub(c(10, 30, '60% off no PIX', parcelas(12)))!.price).toBe(1200);
    expect(normalizarCardHub(c(10, 30, '60% OFF com Saldo', parcelas(12)))!.price).toBe(1200);
  });
  it.each([
    ['sem installments', undefined],
    ['installments só com a parcela', { text: '10x {price}', values: [{ key: 'price', type: 'price', price: { value: 50 } }] }],
    ['price_total zero', parcelas(0)],
    ['price_total negativo', parcelas(-5)],
    ['price_total texto', parcelas('5075')],
    ['price_total ausente (price vazio)', { values: [{ key: 'price_total', type: 'price' }] }],
    ['values não é lista', { values: 'x' }],
  ])('condicionado + %s → descartado (não chuta preço)', (_n, inst) => {
    const card_ = c(49.23, 68.79, '28% OFF no Pix', inst);
    expect(normalizarCardHub(card_)).toBeNull();
    expect(analisarCardHub(card_)).toEqual({ descartado: 'preco_condicionado' });
  });
  it('normalizarRespostaHub conta o descarte e segue com os outros cards', () => {
    const motivos: string[] = [];
    const r = { polycard_client_model: { polycards: [c(49, 68, '28% OFF no Pix'), c(10, 30, '57% OFF'), c(10, 30, '60% OFF com Cupom', parcelas(12))] } };
    const ofertas = normalizarRespostaHub(r, (m) => void motivos.push(m));
    expect(ofertas).toHaveLength(2);
    expect(motivos).toEqual(['preco_condicionado']);
  });
});
