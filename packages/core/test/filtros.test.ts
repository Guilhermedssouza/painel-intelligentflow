import { describe, expect, it } from 'vitest';
import {
  FILTROS_PADRAO,
  aplicarFiltros,
  contemPalavra,
  filtrarOferta,
  normalizarDescontoLoja,
  removerDuplicados,
  separarKeywords,
  type FiltrosGrupo,
} from '../src';
import { oferta } from './fixtures';

const f = (extra: Partial<FiltrosGrupo> = {}): FiltrosGrupo => ({ ...FILTROS_PADRAO, ...extra });

describe('regra de palavra', () => {
  it('palavra inteira, sem acento, sem caixa', () => {
    expect(contemPalavra('Livro de Receitas', 'livro')).toBe(true);
    expect(contemPalavra('Livraria', 'livro')).toBe(false);
    expect(contemPalavra('E-book Digital', 'ebook')).toBe(false);
    expect(contemPalavra('Ebook Digital', 'EBOOK')).toBe(true);
    expect(contemPalavra('Câmera Digital', 'camera')).toBe(true);
    expect(contemPalavra('Fone Bluetooth 5.0', 'fone bluetooth')).toBe(true);
    expect(contemPalavra('Fone com Bluetooth', 'fone bluetooth')).toBe(false);
  });
  it('separa a lista do campo do grupo', () => {
    expect(separarKeywords('fone, Celular , ,notebook,fone')).toEqual(['fone', 'celular', 'notebook']);
  });
});

describe('filtrarOferta', () => {
  it('aprova a oferta da fixture com os padrões', () => {
    expect(filtrarOferta(oferta(), f())).toEqual({ aprovada: true, desconto: 46, origemDesconto: 'calculado' });
  });

  it('desconto: mínimo, máximo e limites exatos', () => {
    expect(filtrarOferta(oferta({ price: 8500, originalPrice: 10000 }), f())).toMatchObject({ motivo: 'desconto_abaixo_do_minimo' }); // 15%
    expect(filtrarOferta(oferta({ price: 8000, originalPrice: 10000 }), f()).aprovada).toBe(true); // 20% exato
    expect(filtrarOferta(oferta({ price: 2000, originalPrice: 10000 }), f()).aprovada).toBe(true); // 80% exato
    expect(filtrarOferta(oferta({ price: 1900, originalPrice: 10000 }), f())).toMatchObject({ motivo: 'desconto_acima_do_maximo' }); // 81%
  });

  it('sem desconto nenhum, opção desligada (padrão): descarta, mesmo sem desconto mínimo e com "Sem filtros"', () => {
    const semAncora = oferta({ marketplace: 'shopee', originalPrice: undefined });
    expect(FILTROS_PADRAO.aceitarSemDesconto).toBe(false);
    expect(filtrarOferta(semAncora, f())).toMatchObject({ aprovada: false, motivo: 'sem_desconto' });
    expect(filtrarOferta(semAncora, f({ descontoMin: 0 }))).toMatchObject({ motivo: 'sem_desconto' });
    expect(filtrarOferta(semAncora, f({ filtrosAtivos: false }))).toMatchObject({ motivo: 'sem_desconto' });
    // "de" menor ou igual ao "por" também não é âncora
    expect(filtrarOferta(oferta({ originalPrice: 14990 }), f())).toMatchObject({ motivo: 'sem_desconto' });
  });

  it('Shopee: sem preço original, usa o desconto informado pela loja e registra a origem', () => {
    const shopee = (discountPct: number | undefined) => oferta({ marketplace: 'shopee', originalPrice: undefined, discountPct });
    expect(filtrarOferta(shopee(48), f())).toEqual({ aprovada: true, desconto: 48, origemDesconto: 'informado_loja' });
    // abaixo do mínimo do grupo (20%): descarta pelo desconto mínimo
    expect(filtrarOferta(shopee(12), f())).toMatchObject({ aprovada: false, motivo: 'desconto_abaixo_do_minimo', detalhe: '12%' });
    // anti-desconto-falso também vale para o número da loja
    expect(filtrarOferta(shopee(90), f())).toMatchObject({ motivo: 'desconto_acima_do_maximo' });
    // vazio ou zero = sem desconto nenhum
    expect(filtrarOferta(shopee(undefined), f())).toMatchObject({ motivo: 'sem_desconto' });
    expect(filtrarOferta(shopee(0), f())).toMatchObject({ motivo: 'sem_desconto' });
  });

  it('desconto informado entre 0 e 1 é fração: 0,48 vira 48%', () => {
    expect(normalizarDescontoLoja(0.48)).toBe(48);
    expect(normalizarDescontoLoja(48)).toBe(48);
    expect(normalizarDescontoLoja(1)).toBe(1);
    expect(normalizarDescontoLoja(0)).toBeUndefined();
    expect(normalizarDescontoLoja(-5)).toBeUndefined();
    expect(normalizarDescontoLoja(100)).toBeUndefined();
    expect(normalizarDescontoLoja(NaN)).toBeUndefined();
    const fracao = oferta({ marketplace: 'shopee', originalPrice: undefined, discountPct: 0.35 });
    expect(filtrarOferta(fracao, f())).toMatchObject({ aprovada: true, desconto: 35, origemDesconto: 'informado_loja' });
  });

  it('preço antigo calculado tem prioridade sobre o número da loja', () => {
    const o = oferta({ price: 7000, originalPrice: 10000, discountPct: 10 });
    expect(filtrarOferta(o, f())).toEqual({ aprovada: true, desconto: 30, origemDesconto: 'calculado' });
  });

  it('sem desconto nenhum, opção ligada: passa pelo filtro de desconto, os outros filtros continuam valendo', () => {
    const aceita = f({ aceitarSemDesconto: true }); // desconto mínimo 20% continua configurado
    const semAncora = oferta({ marketplace: 'shopee', originalPrice: undefined });
    expect(filtrarOferta(semAncora, aceita)).toEqual({ aprovada: true, desconto: undefined, origemDesconto: undefined });
    expect(filtrarOferta({ ...semAncora, rating: 3 }, aceita)).toMatchObject({ motivo: 'nota_abaixo_do_minimo' });
    expect(filtrarOferta(semAncora, { ...aceita, precoMaxCentavos: 10000 })).toMatchObject({ motivo: 'preco_acima_do_maximo' });
    // com preço antigo, o desconto continua sendo checado normalmente
    expect(filtrarOferta(oferta({ price: 9000, originalPrice: 10000 }), aceita)).toMatchObject({ motivo: 'desconto_abaixo_do_minimo' });
    expect(filtrarOferta(oferta({ price: 1000, originalPrice: 10000 }), aceita)).toMatchObject({ motivo: 'desconto_acima_do_maximo' });
  });

  it('faixa de preço', () => {
    expect(filtrarOferta(oferta(), f({ precoMaxCentavos: 10000 }))).toMatchObject({ motivo: 'preco_acima_do_maximo' });
    expect(filtrarOferta(oferta(), f({ precoMinCentavos: 20000 }))).toMatchObject({ motivo: 'preco_abaixo_do_minimo' });
    expect(filtrarOferta(oferta(), f({ precoMinCentavos: 14990, precoMaxCentavos: 14990 })).aprovada).toBe(true);
  });

  it('nota, avaliações e vendas só filtram quando a loja informa', () => {
    expect(filtrarOferta(oferta({ rating: 3.9 }), f())).toMatchObject({ motivo: 'nota_abaixo_do_minimo' });
    expect(filtrarOferta(oferta({ reviews: 49 }), f())).toMatchObject({ motivo: 'avaliacoes_abaixo_do_minimo' });
    expect(filtrarOferta(oferta({ rating: 4.0, reviews: 50 }), f()).aprovada).toBe(true);
    expect(filtrarOferta(oferta({ sales: 10 }), f({ vendasMin: 100 }))).toMatchObject({ motivo: 'vendas_abaixo_do_minimo' });
    // Amazon por scraping: sem nota, sem avaliações, sem vendas → não é descartada por isso
    const amazon = oferta({ marketplace: 'amazon', rating: undefined, reviews: undefined, sales: undefined });
    expect(filtrarOferta(amazon, f({ vendasMin: 100 })).aprovada).toBe(true);
  });

  it('keywords bloqueadas e obrigatórias', () => {
    expect(filtrarOferta(oferta({ title: 'Livro de Receitas' }), f({ keywordsBloqueadas: ['livro', 'ebook'] }))).toMatchObject({
      motivo: 'keyword_bloqueada',
      detalhe: 'livro',
    });
    const obrig = f({ keywordsObrigatorias: ['celular', 'notebook'] });
    expect(filtrarOferta(oferta(), obrig)).toMatchObject({ motivo: 'sem_keyword_obrigatoria' });
    expect(filtrarOferta(oferta({ title: 'Notebook Gamer' }), obrig).aprovada).toBe(true);
  });

  it('keywords obrigatórias não valem para Amazon, ML e lojas com categoria', () => {
    const obrig = f({ keywordsObrigatorias: ['celular'] });
    expect(filtrarOferta(oferta({ marketplace: 'amazon' }), obrig).aprovada).toBe(true);
    expect(filtrarOferta(oferta({ marketplace: 'mercadolivre' }), obrig).aprovada).toBe(true);
    expect(filtrarOferta(oferta({ marketplace: 'shopee' }), obrig, { marketplacesComCategoria: ['shopee'] }).aprovada).toBe(true);
    expect(filtrarOferta(oferta({ marketplace: 'shopee' }), obrig).aprovada).toBe(false);
  });

  it('"Sem filtros" desliga as regras do grupo, menos o anti-desconto-falso', () => {
    const sem = f({ filtrosAtivos: false, keywordsBloqueadas: ['fone'] });
    expect(filtrarOferta(oferta({ rating: 1, price: 9900, originalPrice: 10000 }), sem).aprovada).toBe(true);
    expect(filtrarOferta(oferta({ price: 1000, originalPrice: 10000 }), sem).aprovada).toBe(false);
  });

  it('preço inválido', () => {
    expect(filtrarOferta(oferta({ price: 0 }), f())).toMatchObject({ motivo: 'preco_invalido' });
  });
});

describe('dedupe', () => {
  const agora = new Date('2026-10-06T12:00:00Z');
  it('mesmo produto não volta dentro de dedupe_days; volta depois', () => {
    const anteriores = [
      { marketplace: 'aliexpress' as const, externalId: '1', em: '2026-10-01T12:00:00Z' }, // 5 dias
      { marketplace: 'aliexpress' as const, externalId: '2', em: '2026-09-28T12:00:00Z' }, // 8 dias
    ];
    const lote = [
      oferta({ externalId: '1', title: 'Fone TWS i12' }),
      oferta({ externalId: '2', title: 'Smartwatch D20' }),
      oferta({ externalId: '1', marketplace: 'shopee', title: 'Mouse Gamer M711' }),
    ];
    const { novas, duplicadas } = removerDuplicados(lote, anteriores, 7, agora);
    expect(novas.map((o) => `${o.marketplace}:${o.externalId}`)).toEqual(['aliexpress:2', 'shopee:1']);
    expect(duplicadas).toHaveLength(1);
  });
  it('remove repetido dentro do mesmo lote', () => {
    const { novas } = removerDuplicados([oferta(), oferta()], [], 7, agora);
    expect(novas).toHaveLength(1);
  });
});

describe('aplicarFiltros', () => {
  it('filtra, deduplica, ordena pelo maior desconto e corta no limite', () => {
    const lote = [
      oferta({ externalId: 'a', title: 'Fone A1', price: 7000, originalPrice: 10000 }), // 30%
      oferta({ externalId: 'b', title: 'Fone B2', price: 5000, originalPrice: 10000 }), // 50%
      oferta({ externalId: 'c', title: 'Fone C3', price: 1000, originalPrice: 10000 }), // 90% → fora
      oferta({ externalId: 'd', title: 'Fone D4', price: 6000, originalPrice: 10000 }), // 40%
      oferta({ externalId: 'b', title: 'Fone B2', price: 5000, originalPrice: 10000 }), // repetido
    ];
    const r = aplicarFiltros(lote, FILTROS_PADRAO, { limite: 2 });
    expect(r.aprovadas.map((a) => a.oferta.externalId)).toEqual(['b', 'd']);
    expect(r.descartadas.map((d) => d.motivo).sort()).toEqual(['desconto_acima_do_maximo', 'duplicado']);
  });
});
