// Adaptadores AliExpress e Shopee: assinatura, URL, parsers (fixtures sintéticas), erros, timeout/retry.

import { renderizar, templatePronto } from '@intelligentflow/core';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import {
  assinarAliExpress,
  criarAdaptadorAliExpress,
  METODO_BUSCA_ALIEXPRESS,
  montarUrlAliExpress,
  paramsBuscaAliExpress,
  percentualParaNota,
  separarProdutosAliExpress,
  traduzirErroAliExpress,
} from '../src/marketplaces/aliexpress';
import {
  assinarShopee,
  corpoBuscaShopee,
  criarAdaptadorShopee,
  ENDPOINT_SHOPEE,
  requisicaoShopee,
  separarProdutosShopee,
} from '../src/marketplaces/shopee';
import { centavosDeDecimal } from '../src/marketplaces/valores';

const fixture = (nome: string) => JSON.parse(readFileSync(new URL(`./fixtures/${nome}`, import.meta.url), 'utf8')) as unknown;
const AE_PRODUTOS = fixture('aliexpress-product-query.sintetica.json');
const AE_LINKS = fixture('aliexpress-link-generate.sintetica.json');
const AE_ERRO = fixture('aliexpress-erro-assinatura.sintetica.json');
const SHOPEE_PRODUTOS = fixture('shopee-product-offer-v2.sintetica.json');
const SHOPEE_ERRO = fixture('shopee-erro-assinatura.sintetica.json');

const CRED_AE = { app_key: '512345', app_secret: 'SEGREDOAEFICTICIO0123456789ABCD', tracking_id: 'default' };
const CRED_SHOPEE = { app_id: '18300000001', secret: 'SEGREDOFICTICIO0123456789ABCDEF' };
const AGORA = 1_759_800_000_000;

/** fetch falso: devolve as respostas em ordem e guarda as chamadas. */
function fetchFalso(...respostas: (Response | Error | (() => Response))[]) {
  const chamadas: { url: string; init?: RequestInit }[] = [];
  const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    chamadas.push({ url: String(url), init });
    const r = respostas.shift();
    if (!r) throw new Error('sem resposta configurada');
    if (r instanceof Error) throw r;
    return typeof r === 'function' ? r() : r;
  });
  return { fn: fn as unknown as typeof fetch, chamadas };
}
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });

// Roda o Code node do n8n (referencia/n8n/gerar-assinatura-aliexpress.code.js) com as mesmas entradas.
function urlDoN8n(cred: { appKey: string; appSecret: string; trackingId: string }, agora: number): string {
  const codigo = readFileSync(new URL('../../../referencia/n8n/gerar-assinatura-aliexpress.code.js', import.meta.url), 'utf8');
  const $ = () => ({ first: () => ({ json: cred }) });
  const espiao = vi.spyOn(Date, 'now').mockReturnValue(agora);
  try {
    const saida = new Function('$', 'require', codigo)($, createRequire(import.meta.url)) as { json: { url: string } }[];
    return saida[0]!.json.url;
  } finally {
    espiao.mockRestore();
  }
}

describe('AliExpress: assinatura e URL', () => {
  it('mesma entrada do n8n → mesma URL e mesma assinatura, byte a byte', () => {
    const n8n = urlDoN8n({ appKey: CRED_AE.app_key, appSecret: CRED_AE.app_secret, trackingId: CRED_AE.tracking_id }, AGORA);
    // Os parâmetros que o Code node do n8n monta (sem keywords/fields): mesmo conjunto aqui.
    const params = {
      method: 'aliexpress.affiliate.product.query',
      app_key: CRED_AE.app_key,
      timestamp: String(AGORA),
      sign_method: 'sha256',
      page_no: '1',
      page_size: '50',
      target_currency: 'BRL',
      target_language: 'PT',
      ship_to_country: 'BR',
      sort: 'LAST_VOLUME_DESC',
      tracking_id: CRED_AE.tracking_id,
    };
    expect(montarUrlAliExpress(params, CRED_AE.app_secret)).toBe(n8n);
  });

  it('vetor fixo calculado com openssl (HMAC-SHA256, hex maiúsculo)', () => {
    const params = {
      method: 'aliexpress.affiliate.product.query',
      app_key: '512345',
      timestamp: '1759800000000',
      sign_method: 'sha256',
      page_no: '1',
      page_size: '50',
      target_currency: 'BRL',
      target_language: 'PT',
      ship_to_country: 'BR',
      sort: 'LAST_VOLUME_DESC',
      tracking_id: 'default',
    };
    expect(assinarAliExpress(params, 'SEGREDOAEFICTICIO0123456789ABCD')).toBe('EC17318D35962620ECD4DDCD70EF0E31306D7FB94B1C2269AC17DDFAF42D09A6');
  });

  it('URL da busca: gateway api-sg, sha256, timestamp em ms, sem v/format, SEM session e SEM access_token', () => {
    const url = new URL(montarUrlAliExpress(paramsBuscaAliExpress(CRED_AE, { keyword: 'fone bluetooth', limite: 5 }, AGORA), CRED_AE.app_secret));
    expect(url.origin + url.pathname).toBe('https://api-sg.aliexpress.com/sync');
    const p = url.searchParams;
    expect(p.get('method')).toBe(METODO_BUSCA_ALIEXPRESS);
    expect(p.get('sign_method')).toBe('sha256');
    expect(p.get('timestamp')).toBe(String(AGORA));
    expect(p.get('keywords')).toBe('fone bluetooth');
    expect(p.get('target_currency')).toBe('BRL');
    expect(p.get('target_language')).toBe('PT');
    expect(p.get('ship_to_country')).toBe('BR');
    expect(p.get('tracking_id')).toBe('default');
    expect(p.get('page_size')).toBe('5');
    expect(p.get('sign')).toMatch(/^[0-9A-F]{64}$/);
    for (const proibido of ['session', 'access_token', 'v', 'format']) expect(p.has(proibido)).toBe(false);
    expect(url.toString()).not.toMatch(/session|access_token/);
    expect(url.toString()).not.toContain(CRED_AE.app_secret);
  });

  it('recusa montar URL com session ou access_token', () => {
    expect(() => montarUrlAliExpress({ method: 'x', session: 'abc' }, 's')).toThrow();
    expect(() => montarUrlAliExpress({ method: 'x', access_token: 'abc' }, 's')).toThrow();
  });

  it('a URL que o adaptador realmente chama não tem session nem access_token', async () => {
    const f = fetchFalso(json(AE_PRODUTOS));
    await criarAdaptadorAliExpress({ fetchFn: f.fn, agora: () => AGORA }).testCredentials(CRED_AE);
    expect(f.chamadas[0]!.url).not.toMatch(/session|access_token/);
    expect(new URL(f.chamadas[0]!.url).searchParams.get('page_size')).toBe('1');
  });
});

describe('AliExpress: parser', () => {
  const ofertas = separarProdutosAliExpress(AE_PRODUTOS);
  const por = (id: string) => ofertas.find((o) => o.externalId === id);

  it('centavos a partir dos campos target_* (BRL), nunca do USD', () => {
    expect(por('1005006000000001')).toMatchObject({ price: 14990, originalPrice: 27990 });
    expect(por('1005006000000002')!.price).toBe(99);
    expect(por('1005006000000003')).toMatchObject({ price: 123450, originalPrice: 199900 });
    expect(por('1005006000000005')).toBeUndefined(); // só USD
    expect(por('1005006000000006')).toBeUndefined(); // moeda alvo não é BRL
  });

  it('discountPct calculado dos preços (não o "discount" da loja)', () => {
    expect(por('1005006000000001')!.discountPct).toBe(46); // (279,90-149,90)/279,90, a loja dizia 50%
    expect(por('1005006000000002')!.discountPct).toBeUndefined(); // preço antigo igual = sem desconto
    expect(por('1005006000000002')!.originalPrice).toBeUndefined();
  });

  it('nota de evaluate_rate (% → 0–5), vendas de lastest_volume, cupom de promo_code_info, imagem e link', () => {
    const o = por('1005006000000001')!;
    expect(o.rating).toBe(4.6);
    expect(o.sales).toBe(5321);
    expect(o.coupon).toBe('BRAE10');
    expect(o.imageUrl).toBe('https://ae-pic-a1.aliexpress-media.com/kf/S0000000000000001.jpg');
    expect(o.affiliateUrl).toBe('https://s.click.aliexpress.com/e/_oFicticio1');
    expect(percentualParaNota('100%')).toBe(5);
    expect(percentualParaNota('abc')).toBeUndefined();
  });

  it('oferta sem imagem vem com imageUrl vazio (o pipeline descarta e conta "sem imagem")', () => {
    expect(por('1005006000000004')).toMatchObject({ imageUrl: '' });
  });

  it('"R$" não duplica ao passar pelo motor de template', () => {
    const texto = renderizar({ template: templatePronto('padrao_if').template, oferta: por('1005006000000001')!, canal: 'whatsapp', semente: 'x' }).texto;
    expect(texto).toContain('R$ 149,90');
    expect(texto).toContain('R$ 279,90');
    expect(texto).not.toMatch(/R\$\s*R\$/);
  });

  it('erro do gateway vira mensagem em português', () => {
    expect(() => separarProdutosAliExpress(AE_ERRO)).toThrow(/assinatura.*App Secret/);
  });
});

describe('AliExpress: erros mapeados', () => {
  it.each([
    ['IncompleteSignature', 'The request signature does not conform', /assinatura/, 'credencial'],
    ['isv.appkey-not-exists', 'Invalid app Key', /App Key não existe/, 'credencial'],
    ['ApiCallLimit', 'This ban will last for 1 more seconds', /App em modo Test.*apply app online/, 'temporario'],
    ['InsufficientISVPermissions', 'Insufficient isv permissions', /App em modo Test.*apply app online/, 'credencial'],
    ['AppCallLimited', 'App call limited', /App em modo Test/, 'temporario'],
  ])('%s', (codigo, msg, esperado, tipo) => {
    const e = traduzirErroAliExpress(codigo, msg);
    expect(e.mensagem).toMatch(esperado);
    expect(e.tipo).toBe(tipo);
  });
});

describe('AliExpress: adaptador', () => {
  it('a busca NÃO chama link.generate (links só para quem entra na fila)', async () => {
    const f = fetchFalso(json(AE_PRODUTOS));
    const ofertas = await criarAdaptadorAliExpress({ fetchFn: f.fn, agora: () => AGORA }).search(CRED_AE, { keyword: 'fone', limite: 10 });
    expect(f.chamadas).toHaveLength(1);
    expect(new URL(f.chamadas[0]!.url).searchParams.get('method')).toBe('aliexpress.affiliate.product.query');
    // a oferta sem promotion_link continua na lista, sem link: o curto sai de linksCurtos
    expect(ofertas.find((o) => o.externalId === '1005006000000003')!.affiliateUrl).toBeUndefined();
  });

  it('busca ordena por volume de vendas (sort=LAST_VOLUME_DESC)', async () => {
    const f = fetchFalso(json(AE_PRODUTOS));
    await criarAdaptadorAliExpress({ fetchFn: f.fn, agora: () => AGORA }).search(CRED_AE, { keyword: 'fone', limite: 10, pagina: 2 });
    const p = new URL(f.chamadas[0]!.url).searchParams;
    expect(p.get('sort')).toBe('LAST_VOLUME_DESC');
    expect(p.get('page_no')).toBe('2');
  });

  it('linksCurtos: link.generate em lote, promotion_link_type=0, só pelas URLs que pedimos', async () => {
    const f = fetchFalso(json(AE_LINKS));
    const todas = separarProdutosAliExpress(AE_PRODUTOS);
    const r = await criarAdaptadorAliExpress({ fetchFn: f.fn, agora: () => AGORA }).linksCurtos!(CRED_AE, [todas[2]!]);
    expect(r.links.get('1005006000000003')).toBe('https://s.click.aliexpress.com/e/_oGerado3');
    expect(r.erro).toBeUndefined();
    const gen = new URL(f.chamadas[0]!.url).searchParams;
    expect(gen.get('method')).toBe('aliexpress.affiliate.link.generate');
    expect(gen.get('promotion_link_type')).toBe('0');
    expect(gen.get('source_values')).toBe('https://pt.aliexpress.com/item/1005006000000003.html');
    expect(gen.get('tracking_id')).toBe('default');
    expect(gen.has('session')).toBe(false);
  });

  it('linksCurtos: 45 ofertas = 3 chamadas de até 20 URLs (não uma por oferta, não a busca inteira)', async () => {
    const base = separarProdutosAliExpress(AE_PRODUTOS)[0]!;
    const muitas = Array.from({ length: 45 }, (_, i) => ({ ...base, externalId: `p${i}`, url: `https://pt.aliexpress.com/item/p${i}.html` }));
    const f = fetchFalso(json(AE_LINKS), json(AE_LINKS), json(AE_LINKS));
    await criarAdaptadorAliExpress({ fetchFn: f.fn, agora: () => AGORA }).linksCurtos!(CRED_AE, muitas);
    expect(f.chamadas).toHaveLength(3);
    const tamanhos = f.chamadas.map((c) => new URL(c.url).searchParams.get('source_values')!.split(',').length);
    expect(tamanhos).toEqual([20, 20, 5]);
  });

  it('linksCurtos: link de outra URL na resposta nunca é atribuído à oferta errada', async () => {
    const f = fetchFalso(json(AE_LINKS)); // a fixture responde só para o item ...0003
    const todas = separarProdutosAliExpress(AE_PRODUTOS);
    const r = await criarAdaptadorAliExpress({ fetchFn: f.fn, agora: () => AGORA }).linksCurtos!(CRED_AE, [todas[0]!]);
    expect(r.links.size).toBe(0);
  });

  it('linksCurtos: link.generate recusado → sem links e erro em português (nunca link sem tag)', async () => {
    const f = fetchFalso(json(AE_ERRO));
    const todas = separarProdutosAliExpress(AE_PRODUTOS);
    const r = await criarAdaptadorAliExpress({ fetchFn: f.fn, agora: () => AGORA }).linksCurtos!(CRED_AE, [todas[2]!]);
    expect(r.links.size).toBe(0);
    expect(r.erro).toMatch(/App Secret/);
  });

  it('testCredentials: ok e assinatura inválida', async () => {
    const ok = await criarAdaptadorAliExpress({ fetchFn: fetchFalso(json(AE_PRODUTOS)).fn }).testCredentials(CRED_AE);
    expect(ok.ok).toBe(true);
    const ruim = await criarAdaptadorAliExpress({ fetchFn: fetchFalso(json(AE_ERRO)).fn }).testCredentials(CRED_AE);
    expect(ruim).toMatchObject({ ok: false, tipo: 'credencial' });
  });

  it('erro de rede: 1 nova tentativa e depois falha temporária (não derruba)', async () => {
    const f = fetchFalso(new TypeError('fetch failed'), new TypeError('fetch failed'));
    const r = await criarAdaptadorAliExpress({ fetchFn: f.fn }).testCredentials(CRED_AE);
    expect(r).toMatchObject({ ok: false, tipo: 'temporario' });
    expect(f.chamadas).toHaveLength(2);
  });

  it('5xx e depois sucesso: usa a segunda resposta', async () => {
    const f = fetchFalso(json({}, 503), json(AE_PRODUTOS));
    expect((await criarAdaptadorAliExpress({ fetchFn: f.fn }).testCredentials(CRED_AE)).ok).toBe(true);
    expect(f.chamadas).toHaveLength(2);
  });

  it('4xx não repete', async () => {
    const f = fetchFalso(json(AE_ERRO, 400), json(AE_PRODUTOS));
    expect((await criarAdaptadorAliExpress({ fetchFn: f.fn }).testCredentials(CRED_AE)).ok).toBe(false);
    expect(f.chamadas).toHaveLength(1);
  });

  it('timeout de 15 s: passa AbortSignal em toda chamada', async () => {
    const f = fetchFalso(json(AE_PRODUTOS));
    await criarAdaptadorAliExpress({ fetchFn: f.fn }).testCredentials(CRED_AE);
    expect(f.chamadas[0]!.init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('timeout de verdade vira falha temporária', async () => {
    const lento: typeof fetch = (_u, init) =>
      new Promise((_ok, falha) => init?.signal?.addEventListener('abort', () => falha(init.signal!.reason)));
    const { chamarJson } = await import('../src/marketplaces/http');
    await expect(chamarJson(() => ({ url: 'https://x.invalid' }), { fetchFn: lento, timeoutMs: 20, loja: 'AliExpress' })).rejects.toThrow(
      /não respondeu em 15 s/,
    );
  });
});

describe('preço sem float', () => {
  it.each([
    ['149.9', 14990],
    ['0.99', 99],
    ['1234.5', 123450],
    ['10', 1000],
    ['19.999', 2000],
    [149.9, 14990],
    [0.1 + 0.2, 30],
  ])('%s → %s centavos', (entrada, esperado) => {
    expect(centavosDeDecimal(entrada)).toBe(esperado);
  });
  it.each(['', 'R$ 10', '1,99', '-1', '0', 'abc', null, undefined])('%s → undefined', (entrada) => {
    expect(centavosDeDecimal(entrada)).toBeUndefined();
  });
});

describe('Shopee: assinatura e requisição', () => {
  const payload = corpoBuscaShopee({ keyword: 'fone', limite: 1 });

  it('vetor fixo calculado com openssl: SHA256(AppId + Timestamp + Payload + Secret)', () => {
    expect(assinarShopee('18300000001', 1759800000, payload, 'SEGREDOFICTICIO0123456789ABCDEF')).toBe(
      '403b1729f07441a7b977b3080e3bcc438642e56295c4a183283bcba5e9eb3930',
    );
  });

  it('assina exatamente a string que vai no body; Timestamp em segundos; header no formato da Shopee', () => {
    const { url, init } = requisicaoShopee(CRED_SHOPEE, payload, 1759800000);
    expect(url).toBe(ENDPOINT_SHOPEE);
    expect(url).toBe('https://open-api.affiliate.shopee.com.br/graphql');
    expect(init.method).toBe('POST');
    expect(init.body).toBe(payload);
    const auth = (init.headers as Record<string, string>).authorization;
    expect(auth).toBe(
      `SHA256 Credential=18300000001, Timestamp=1759800000, Signature=${assinarShopee('18300000001', 1759800000, payload, CRED_SHOPEE.secret)}`,
    );
    expect(auth).not.toContain(CRED_SHOPEE.secret);
  });

  it('query da busca: mais vendidos (sortType 2), SEM listType, palavra-chave escapada, campos pedidos', () => {
    const q = (JSON.parse(corpoBuscaShopee({ keyword: 'fone "x"\\ }', limite: 999, pagina: 3 })) as { query: string }).query;
    expect(q).toContain('sortType: 2');
    expect(q).not.toContain('listType');
    expect(q).toContain('page: 3');
    expect(q).toContain('limit: 500');
    expect(q).toContain('keyword: "fone \\"x\\"\\\\ }"');
    for (const c of ['itemId', 'productName', 'imageUrl', 'priceMin', 'priceDiscountRate', 'ratingStar', 'sales', 'offerLink', 'hasNextPage']) {
      expect(q).toContain(c);
    }
  });

  it('query legada (reserva e teste de credencial): listType 0 + sortType 5, como na 3A', () => {
    const q = (JSON.parse(corpoBuscaShopee({ keyword: 'fone', limite: 1 }, true)) as { query: string }).query;
    expect(q).toContain('listType: 0, sortType: 5');
  });

  it('o adaptador manda Timestamp em segundos do relógio', async () => {
    const f = fetchFalso(json(SHOPEE_PRODUTOS));
    await criarAdaptadorShopee({ fetchFn: f.fn, agora: () => AGORA }).testCredentials(CRED_SHOPEE);
    const h = f.chamadas[0]!.init!.headers as Record<string, string>;
    expect(h.authorization).toContain('Timestamp=1759800000,');
    const body = f.chamadas[0]!.init!.body as string;
    expect(h.authorization).toContain(`Signature=${assinarShopee(CRED_SHOPEE.app_id, 1759800000, body, CRED_SHOPEE.secret)}`);
  });
});

describe('Shopee: parser', () => {
  const ofertas = separarProdutosShopee(SHOPEE_PRODUTOS);
  const por = (id: string) => ofertas.find((o) => o.externalId === id);

  it('centavos de priceMin em texto, sem float', () => {
    expect(por('22000000001')!.price).toBe(14990);
    expect(por('22000000002')!.price).toBe(99);
    expect(por('22000000003')!.price).toBe(123450);
  });

  it('sem preço original e sem cupom; discountPct é o número da loja (em raw também)', () => {
    const o = por('22000000001')!;
    expect(o.originalPrice).toBeUndefined();
    expect(o.coupon).toBeUndefined();
    expect(o.discountPct).toBe(46);
    expect((o.raw as { priceDiscountRate: number }).priceDiscountRate).toBe(46);
    expect(o.affiliateUrl).toBe('https://s.shopee.com.br/Ficticio1');
    expect(o.rating).toBe(4.8);
    expect(o.sales).toBe(1520);
  });

  it('oferta sem imagem e oferta sem offerLink vêm assim mesmo (o pipeline descarta e conta o motivo)', () => {
    expect(por('22000000004')).toMatchObject({ imageUrl: '' });
    expect(por('22000000004')!.affiliateUrl).toBeDefined();
    expect(por('22000000005')!.affiliateUrl).toBeUndefined();
    expect(ofertas).toHaveLength(5);
  });

  it('desconto informado: valor entre 0 e 1 é fração (0,48 → 48); zero e ausente = sem desconto', () => {
    const no = (priceDiscountRate: unknown) =>
      separarProdutosShopee({ data: { productOfferV2: { nodes: [{ itemId: 1, productName: 'X', imageUrl: 'https://x.invalid/a.jpg', priceMin: '10', offerLink: 'https://s.shopee.com.br/a', priceDiscountRate }] } } })[0]!;
    expect(no(48).discountPct).toBe(48);
    expect(no(0.48).discountPct).toBe(48);
    expect(no('35').discountPct).toBe(35);
    expect(no(0).discountPct).toBeUndefined();
    expect(no(undefined).discountPct).toBeUndefined();
    expect(no('').discountPct).toBeUndefined();
    expect(no(48).originalPrice).toBeUndefined(); // nunca vira preço original
  });

  it('busca: a 2ª chamada pede a página seguinte; a nova consulta vazia na 1ª página cai na da 3A uma vez', async () => {
    const vazio = () => json({ data: { productOfferV2: { nodes: [], pageInfo: { hasNextPage: false } } } });
    const f = fetchFalso(vazio(), json(SHOPEE_PRODUTOS));
    const ofertas = await criarAdaptadorShopee({ fetchFn: f.fn, agora: () => AGORA }).search(CRED_SHOPEE, { keyword: 'fone', limite: 20 });
    expect(ofertas.length).toBeGreaterThan(0);
    expect(f.chamadas).toHaveLength(2);
    expect(JSON.parse(f.chamadas[0]!.init!.body as string).query).not.toContain('listType');
    expect(JSON.parse(f.chamadas[1]!.init!.body as string).query).toContain('listType: 0, sortType: 5');
    // página 2 vazia: sem reserva
    const g = fetchFalso(vazio());
    expect(await criarAdaptadorShopee({ fetchFn: g.fn }).search(CRED_SHOPEE, { keyword: 'fone', limite: 20, pagina: 2 })).toEqual([]);
    expect(g.chamadas).toHaveLength(1);
  });

  it('testCredentials continua na consulta validada em produção (listType 0 + sortType 5)', async () => {
    const f = fetchFalso(json(SHOPEE_PRODUTOS));
    await criarAdaptadorShopee({ fetchFn: f.fn }).testCredentials(CRED_SHOPEE);
    expect(JSON.parse(f.chamadas[0]!.init!.body as string).query).toContain('listType: 0, sortType: 5');
  });

  it('sem preço antigo gera "Por R$ X" (sem "De", sem R$ duplicado)', () => {
    const o = por('22000000001')!;
    const wa = renderizar({ template: '{preco_completo}', oferta: o, canal: 'whatsapp', semente: 'x' }).texto;
    expect(wa).toBe('Por *R$ 149,90*');
    const padrao = renderizar({ template: templatePronto('padrao_if').template, oferta: o, canal: 'whatsapp', semente: 'x' }).texto;
    expect(padrao).toContain('R$ 149,90');
    expect(padrao).not.toMatch(/\bDE\b|De ~|R\$\s*R\$/);
  });

  it('erro GraphQL 10020 → credencial recusada em português', () => {
    expect(() => separarProdutosShopee(SHOPEE_ERRO)).toThrow(/AppID e o Secret/);
  });

  it('testCredentials: limite (429) é temporário', async () => {
    const r = await criarAdaptadorShopee({ fetchFn: fetchFalso(json({ errors: [{ message: 'too many' }] }, 429)).fn }).testCredentials(CRED_SHOPEE);
    expect(r).toMatchObject({ ok: false, tipo: 'temporario' });
  });
});
