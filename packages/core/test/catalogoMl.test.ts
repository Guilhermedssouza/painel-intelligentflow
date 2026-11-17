// Fase 7A.7: conferência do preço de catálogo do Mercado Livre na API oficial (regra do dono, 17/11/2026, opção A).
import { describe, expect, it } from 'vitest';
import {
  avaliarConferenciaCatalogo,
  ehCatalogoMl,
  FILTROS_PADRAO,
  idProdutoCatalogoDaUrl,
  conferivelNaApi,
  mlExpirado,
  precoLidoNaPaginaDoCatalogo,
  TOLERANCIA_PRECO_CATALOGO_PCT,
  type AnuncioCatalogoApi,
  type LinhaFila,
} from '../src';

const item = (extra: Partial<LinhaFila> = {}): LinhaFila => ({
  id: 'a1b2c3d4-0000-4000-8000-000000000001',
  account_id: 'conta',
  group_id: 'grupo',
  marketplace: 'mercadolivre',
  external_id: 'MLB4592957308', // id do ANÚNCIO (o do produto de catálogo está na url)
  title: 'Fone Bluetooth TWS',
  url: 'https://www.mercadolivre.com.br/p/MLB22480475',
  affiliate_url: 'https://meli.la/abc',
  image_url: 'https://http2.mlstatic.com/D_NQ_NP_x-F.webp',
  price_cents: 3124,
  original_price_cents: 3550,
  discount_pct: '12',
  discount_source: 'calculado',
  coupon: null,
  ml_catalog: true,
  installments: null,
  unit_price: null,
  rating: '4.8',
  reviews: 1200,
  sales: 5000,
  custom_text: null,
  source: 'automacao',
  status: 'pendente',
  error: null,
  created_at: '2026-11-17T12:00:00Z',
  sent_at: null,
  ...extra,
});
const filtros = { ...FILTROS_PADRAO, descontoMin: 10 };
const api = (extra: Partial<AnuncioCatalogoApi> = {}): AnuncioCatalogoApi[] => [
  { item_id: 'MLB1111111111', price: 20, original_price: 40, currency_id: 'BRL', condition: 'new' }, // outro vendedor, preço bem diferente
  { item_id: 'MLB4592957308', price: 31.24, original_price: 35.5, currency_id: 'BRL', condition: 'new', ...extra },
];
const enviar = (r: ReturnType<typeof avaliarConferenciaCatalogo>) => {
  expect(r.acao).toBe('enviar');
  return r as Extract<typeof r, { acao: 'enviar' }>;
};
const descartar = (r: ReturnType<typeof avaliarConferenciaCatalogo>) => {
  expect(r.acao).toBe('descartar');
  return (r as Extract<typeof r, { acao: 'descartar' }>).motivo;
};

describe('avaliarConferenciaCatalogo: preço da API × preço do hub', () => {
  it('API igual ao hub: aprova e usa o preço da API (caso MLB22480475: 31,24 de 35,50)', () => {
    const r = enviar(avaliarConferenciaCatalogo(item(), api(), filtros));
    expect(r.atualizar).toMatchObject({ price_cents: 3124, original_price_cents: 3550 });
    expect(r.aviso).toBeUndefined();
    expect('price_condition' in r.atualizar).toBe(false); // preço igual: a condição Pix/cupom do hub continua valendo
  });

  it('diferença de até 2%: aprova e usa o preço da API, com aviso do antes/depois', () => {
    const r = enviar(avaliarConferenciaCatalogo(item(), api({ price: 31.5 }), filtros)); // +0,83%
    expect(r.atualizar.price_cents).toBe(3150);
    expect(r.atualizar.original_price_cents).toBe(3550);
    expect(r.aviso).toBe('Preço de catálogo conferido na API: R$ 31,24 → R$ 31,50');
  });

  it('fronteira exata dos 2% (inteiros, sem ponto flutuante): 102,00 e 98,00 sobre 100,00 passam; 102,01 e 97,99 não', () => {
    const base = item({ price_cents: 10000, original_price_cents: 20000, discount_pct: '50' });
    const com = (preco: number) => avaliarConferenciaCatalogo(base, [{ item_id: base.external_id, price: preco, original_price: 200, currency_id: 'BRL' }], filtros);
    expect(com(102).acao).toBe('enviar');
    expect(com(98).acao).toBe('enviar');
    expect(com(102.01).acao).toBe('descartar');
    expect(com(97.99).acao).toBe('descartar');
    expect(TOLERANCIA_PRECO_CATALOGO_PCT).toBe(2);
  });

  it('diferença maior que 2% descarta, com os dois preços e o percentual no motivo (caso medido: hub 33,14, página 36,14)', () => {
    const m = descartar(avaliarConferenciaCatalogo(item({ price_cents: 3314, original_price_cents: 6390, discount_pct: '48' }), api({ price: 36.14, original_price: 63.9 }), filtros));
    expect(m).toContain('R$ 33,14');
    expect(m).toContain('R$ 36,14');
    expect(m).toContain('9,1%');
    expect(m).toContain('limite de 2%');
  });

  it('API mais barata que o hub além de 2% também descarta (a regra é a diferença, não a direção)', () => {
    expect(descartar(avaliarConferenciaCatalogo(item(), api({ price: 28 }), filtros))).toContain('difere');
  });

  it('API sem resposta (null, vazia) descarta e nunca envia', () => {
    for (const vazio of [null, undefined, []]) expect(descartar(avaliarConferenciaCatalogo(item(), vazio, filtros))).toMatch(/não devolveu anúncios/);
  });

  it('o anúncio do item não está entre os da API: descarta (não usa o preço de outro vendedor)', () => {
    const outros: AnuncioCatalogoApi[] = [{ item_id: 'MLB1111111111', price: 31.24, original_price: 35.5, currency_id: 'BRL' }];
    expect(descartar(avaliarConferenciaCatalogo(item(), outros, filtros))).toMatch(/não está entre os do produto/);
  });

  it('API sem preço utilizável descarta: ausente, null, zero, negativo, NaN, texto', () => {
    for (const price of [undefined, null, 0, -5, Number.NaN, '31.24' as unknown as number]) {
      expect(descartar(avaliarConferenciaCatalogo(item(), api({ price }), filtros))).toMatch(/não informou o preço/);
    }
  });

  it('moeda que não é BRL descarta', () => {
    expect(descartar(avaliarConferenciaCatalogo(item(), api({ currency_id: 'USD' }), filtros))).toMatch(/USD/);
  });

  it('item do hub sem preço para comparar descarta', () => {
    expect(descartar(avaliarConferenciaCatalogo(item({ price_cents: 0 }), api(), filtros))).toMatch(/sem preço do hub|não tem preço do hub/);
  });

  it('depois do preço aceito os filtros do grupo valem sobre os números da API: sem preço original na API = sem desconto = descarta', () => {
    const m = descartar(avaliarConferenciaCatalogo(item(), api({ original_price: null }), filtros));
    expect(m).toContain('R$ 31,24');
    expect(m).toMatch(/desconto/i);
  });

  it('original_price da API menor ou igual ao preço é ignorado (não vira desconto falso)', () => {
    const r = avaliarConferenciaCatalogo(item(), api({ original_price: 31.24 }), { ...filtros, aceitarSemDesconto: true });
    const ok = enviar(r);
    expect(ok.atualizar.original_price_cents).toBeNull();
  });

  it('o % do hub não sobrevive ao preço da API: o desconto é recalculado (35,50 → 31,24 = 12%; 40,00 → 31,24 = 21,9%, o motor trunca para 21)', () => {
    expect(enviar(avaliarConferenciaCatalogo(item(), api(), filtros)).atualizar.discount_pct).toBe(12);
    expect(enviar(avaliarConferenciaCatalogo(item(), api({ original_price: 40 }), filtros)).atualizar.discount_pct).toBe(21);
  });

  it('preço Pix/cupom do hub: se o preço da API é igual, mantém; se diferente (dentro dos 2%), tira a condição', () => {
    const pix = item({ price_condition: 'pix', conditional_price_cents: 2800 });
    expect('price_condition' in enviar(avaliarConferenciaCatalogo(pix, api(), filtros)).atualizar).toBe(false);
    const r = enviar(avaliarConferenciaCatalogo(pix, api({ price: 31.5 }), filtros));
    expect(r.atualizar).toMatchObject({ price_condition: null, conditional_price_cents: null, price_cents: 3150 });
  });

  it('nunca devolve "enviar" sem price_cents positivo (varredura de entradas ruins)', () => {
    const entradas: (AnuncioCatalogoApi[] | null)[] = [null, [], api({ price: null }), api({ price: 0 }), api({ currency_id: 'ARS' }), api({ price: 99 })];
    for (const e of entradas) {
      const r = avaliarConferenciaCatalogo(item(), e, filtros);
      if (r.acao === 'enviar') expect(r.atualizar.price_cents).toBeGreaterThan(0);
    }
    expect(entradas.filter((e) => avaliarConferenciaCatalogo(item(), e, filtros).acao === 'enviar')).toEqual([]);
  });
});

describe('anúncio único (mlCatalog=false) segue o caminho de hoje', () => {
  it('ehCatalogoMl só é verdadeiro para ML com ml_catalog=true', () => {
    expect(ehCatalogoMl({ marketplace: 'mercadolivre', ml_catalog: true })).toBe(true);
    expect(ehCatalogoMl({ marketplace: 'mercadolivre', ml_catalog: false })).toBe(false);
    expect(ehCatalogoMl({ marketplace: 'mercadolivre' })).toBe(false);
    expect(ehCatalogoMl({ marketplace: 'mercadolivre', ml_catalog: null })).toBe(false);
    expect(ehCatalogoMl({ marketplace: 'shopee', ml_catalog: true })).toBe(false);
  });
});

describe('idProdutoCatalogoDaUrl: o id do PRODUTO está na url, não no external_id', () => {
  it('extrai de /p/MLB…', () => {
    expect(idProdutoCatalogoDaUrl('https://www.mercadolivre.com.br/p/MLB22480475')).toBe('MLB22480475');
    expect(idProdutoCatalogoDaUrl('www.mercadolivre.com.br/p/MLB22480475')).toBe('MLB22480475'); // sem esquema (como o hub manda)
    expect(idProdutoCatalogoDaUrl('https://www.mercadolivre.com.br/fone-bluetooth-tws/p/MLB22480475')).toBe('MLB22480475');
    expect(idProdutoCatalogoDaUrl('https://www.mercadolivre.com.br/p/MLB22480475/')).toBe('MLB22480475');
  });
  it('o id do anúncio, /up/MLBU…, listagem, lixo e vazio não viram id de produto', () => {
    expect(idProdutoCatalogoDaUrl('https://www.mercadolivre.com.br/up/MLBU3105162343')).toBeNull();
    expect(idProdutoCatalogoDaUrl('https://produto.mercadolivre.com.br/MLB-4592957308-fone-_JM')).toBeNull();
    expect(idProdutoCatalogoDaUrl('https://www.mercadolivre.com.br/p/MLB22480475abc')).toBeNull();
    expect(idProdutoCatalogoDaUrl('https://www.mercadolivre.com.br/p/MLBU123')).toBeNull();
    expect(idProdutoCatalogoDaUrl('MLB4592957308')).toBeNull();
    expect(idProdutoCatalogoDaUrl('')).toBeNull();
    expect(idProdutoCatalogoDaUrl(null)).toBeNull();
    expect(idProdutoCatalogoDaUrl('https://exemplo.com/p/MLB1/../../x')).toBeNull();
  });
});

describe('catálogo vindo da extensão: preço lido da página, sem anúncio na API para conferir', () => {
  const ext = { marketplace: 'mercadolivre' as const, ml_catalog: true, source: 'extensao', external_id: 'MLB22480475', url: 'https://www.mercadolivre.com.br/x/p/MLB22480475' };
  it('só é "lido da página" quando veio da extensão E o external_id é o id do produto da url', () => {
    expect(precoLidoNaPaginaDoCatalogo(ext)).toBe(true);
    expect(precoLidoNaPaginaDoCatalogo({ ...ext, source: 'automacao' })).toBe(false); // hub nunca é isento, nem com id igual
    expect(precoLidoNaPaginaDoCatalogo({ ...ext, source: 'busca_manual' })).toBe(false);
    expect(precoLidoNaPaginaDoCatalogo({ ...ext, external_id: 'MLB4592957308' })).toBe(false);
    expect(precoLidoNaPaginaDoCatalogo({ ...ext, ml_catalog: false })).toBe(false);
    expect(precoLidoNaPaginaDoCatalogo({ ...ext, url: 'https://www.mercadolivre.com.br/up/MLBU1' })).toBe(false);
  });
  it('conferivelNaApi: catálogo do hub sim; extensão e anúncio único não', () => {
    expect(conferivelNaApi({ ...ext, source: 'automacao', external_id: 'MLB4592957308' })).toBe(true);
    expect(conferivelNaApi(ext)).toBe(false);
    expect(conferivelNaApi({ marketplace: 'mercadolivre', ml_catalog: false })).toBe(false);
  });
  it('validade de 24 h: catálogo do hub não expira; o da extensão e o anúncio único expiram', () => {
    const T = Date.parse('2026-11-17T12:00:00Z');
    const velho = new Date(T - 30 * 3600_000).toISOString();
    expect(mlExpirado({ ...ext, source: 'automacao', external_id: 'MLB4592957308', created_at: velho }, T)).toBe(false);
    expect(mlExpirado({ ...ext, created_at: velho }, T)).toBe(true);
    expect(mlExpirado({ marketplace: 'mercadolivre', ml_catalog: false, created_at: velho }, T)).toBe(true);
  });
});
