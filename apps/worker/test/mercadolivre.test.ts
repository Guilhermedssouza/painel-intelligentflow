// Adaptador do Mercado Livre (EXPERIMENTAL) com fixtures sintéticas: validação, teste de sessão, busca pela API
// oficial (com token do app), link de afiliado (short_url) e sessão expirada nos três jeitos que ela aparece.

import { describe, expect, it } from 'vitest';
import { criarAdaptadorMercadoLivre, normalizarItemMl, PRAZO_LOTE_LINKS_MS, URL_GERAR_LINK, type CredencialMl } from '../src/marketplaces/mercadolivre';
import { ML_CERTA, SHORT_URL, mlFalso } from './mlFalso';

const credencial = (extra: Partial<CredencialMl> = {}): CredencialMl => ({ ...ML_CERTA, ...extra });
const semApp = (): CredencialMl => ({ cookie: ML_CERTA.cookie, csrf_token: ML_CERTA.csrf_token });
const oferta = (id: string) => ({ marketplace: 'mercadolivre' as const, externalId: id, title: id, url: `https://produto.mercadolivre.com.br/${id}-_JM`, imageUrl: '', price: 100 });

function preparar(agora?: () => number) {
  const f = mlFalso();
  const adaptador = criarAdaptadorMercadoLivre({ fetchFn: f.fetchFn, pausa: async () => undefined, agora });
  return { f, adaptador };
}

describe('validar', () => {
  const { adaptador } = preparar();
  it('tira o rótulo "Cookie:" e as quebras de linha do que foi colado do DevTools', () => {
    const r = adaptador.validar({ cookie: 'Cookie: a=1; b=2;\n c=3; ' + 'x'.repeat(30), csrf_token: ' csrf-0123456789 ' });
    expect(r).toMatchObject({ ok: true, credencial: { cookie: 'a=1; b=2; c=3; ' + 'x'.repeat(30), csrf_token: 'csrf-0123456789' } });
  });
  it('aceita só a sessão (sem o app) e devolve a credencial sem client_id', () => {
    const r = adaptador.validar({ cookie: ML_CERTA.cookie, csrf_token: ML_CERTA.csrf_token, client_id: '', client_secret: '' });
    expect(r).toEqual({ ok: true, credencial: { cookie: ML_CERTA.cookie, csrf_token: ML_CERTA.csrf_token } });
  });
  it('recusa cookie curto ou com acento, token curto e app pela metade', () => {
    expect(adaptador.validar({ cookie: 'curto', csrf_token: ML_CERTA.csrf_token })).toMatchObject({ ok: false });
    expect(adaptador.validar({ cookie: ML_CERTA.cookie + 'ç', csrf_token: ML_CERTA.csrf_token })).toMatchObject({ ok: false });
    expect(adaptador.validar({ cookie: ML_CERTA.cookie, csrf_token: 'abc' })).toMatchObject({ ok: false });
    expect(adaptador.validar({ cookie: ML_CERTA.cookie, csrf_token: ML_CERTA.csrf_token, client_id: '1837130730024759' })).toMatchObject({
      ok: false,
      erro: expect.stringContaining('juntos'),
    });
  });
});

describe('testCredentials', () => {
  it('sessão válida + app: confirma os dois, com cookie e X-Csrf-Token e sem Authorization na chamada interna', async () => {
    const { f, adaptador } = preparar();
    const r = await adaptador.testCredentials(credencial());
    expect(r).toMatchObject({ ok: true, mensagem: expect.stringContaining('link de afiliado e busca') });
    const interna = f.chamadas.find((c) => c.url.includes('/affiliates/coupons?items_per_page=14&page=1'))!;
    expect(interna.metodo).toBe('GET');
    expect(interna.headers.authorization).toBeUndefined();
  });

  it('sem o app: confirma só a sessão e avisa que falta o app para buscar', async () => {
    const { f, adaptador } = preparar();
    const r = await adaptador.testCredentials(semApp());
    expect(r).toMatchObject({ ok: true, mensagem: expect.stringContaining('Falta o app') });
    expect(f.chamadas.some((c) => c.url.includes('api.mercadolibre.com'))).toBe(false);
  });

  it.each([
    ['html_de_login', 'página de login'],
    ['http_403', 'HTTP 403'],
    ['redirecionamento', 'mandou para a página de login'],
  ] as const)('sessão expirada (%s): falha como credencial, em português, dizendo como renovar', async (modo, trecho) => {
    const { f, adaptador } = preparar();
    f.estado.sessao = modo;
    const r = await adaptador.testCredentials(credencial());
    expect(r).toMatchObject({ ok: false, tipo: 'credencial' });
    if (r.ok) return;
    expect(r.mensagem).toContain('A sessão do Mercado Livre expirou');
    expect(r.mensagem).toContain(trecho);
    expect(r.mensagem).toContain('DevTools');
    expect(r.mensagem).toContain('X-Csrf-Token');
    expect(f.chamadas.some((c) => c.url.includes('api.mercadolibre.com'))).toBe(false); // nem chega no app
  });

  it('JSON sem total_items não prova sessão válida: erro temporário, não "expirada"', async () => {
    const a = criarAdaptadorMercadoLivre({ fetchFn: async () => Response.json({ outra: 'coisa' }), pausa: async () => undefined });
    expect(await a.testCredentials(semApp())).toMatchObject({ ok: false, tipo: 'temporario' });
  });

  it('app recusado (secret errado): falha como credencial citando o Client ID/Secret', async () => {
    const { adaptador } = preparar();
    const r = await adaptador.testCredentials(credencial({ client_secret: 'OUTROSEGREDO0123456789ABCDEFGH' }));
    expect(r).toMatchObject({ ok: false, tipo: 'credencial', mensagem: expect.stringContaining('Client ID') });
  });
});

describe('search (API oficial, com token do app)', () => {
  it('manda Bearer, pagina por offset e normaliza: centavos, preço antigo, imagem https; descarta USD, sem link e sem preço', async () => {
    const { f, adaptador } = preparar();
    const ofertas = await adaptador.search(credencial(), { keyword: 'fone bluetooth', limite: 5, pagina: 2 });

    const busca = f.chamadas.find((c) => c.url.startsWith('https://api.mercadolibre.com/sites/MLB/search'))!;
    expect(busca.headers.authorization).toMatch(/^Bearer APP_USR-/);
    const q = new URL(busca.url).searchParams;
    expect([q.get('q'), q.get('limit'), q.get('offset')]).toEqual(['fone bluetooth', '5', '5']);

    expect(ofertas.map((o) => o.externalId)).toEqual(['MLB1111111111', 'MLB2222222222', 'MLB5555555555']);
    expect(ofertas[0]).toMatchObject({
      marketplace: 'mercadolivre',
      title: 'Fone De Ouvido Bluetooth Sem Fio',
      price: 5990,
      originalPrice: 11980,
      sales: 5000,
      imageUrl: 'http://http2.mlstatic.com/D_NQ_NP_111111-MLB11111111111_111111-I.jpg'.replace('http:', 'https:'),
      url: 'https://produto.mercadolivre.com.br/MLB-1111111111-fone-bluetooth-_JM',
    });
    expect(ofertas[0]!.rating).toBeUndefined(); // a busca do ML não traz nota
    expect(ofertas[1]).toMatchObject({ price: 1999, originalPrice: undefined, imageUrl: expect.stringMatching(/^https:/) });
    // Preço antigo MENOR que o atual não vira "De R$ X".
    expect(ofertas[2]).toMatchObject({ price: 10000, originalPrice: undefined, sales: 1200 });
  });

  it('o link devolvido na busca é a URL do produto SEM tag e a busca NÃO chama o gerador de link (wishlist)', async () => {
    const { f, adaptador } = preparar();
    const ofertas = await adaptador.search(credencial(), { keyword: 'fone', limite: 5 });
    expect(ofertas.every((o) => o.affiliateUrl === undefined && !o.url.includes('matt_'))).toBe(true);
    expect(f.chamadas.some((c) => c.url.includes('/affiliate-program/'))).toBe(false);
    expect(f.linksPedidos()).toBe(0);
  });

  it('reaproveita o token entre buscas e pede outro quando vence', async () => {
    let agora = 1_000_000;
    const { f, adaptador } = preparar(() => agora);
    await adaptador.search(credencial(), { keyword: 'fone', limite: 5 });
    await adaptador.search(credencial(), { keyword: 'fone', limite: 5, pagina: 2 });
    expect(f.tokensPedidos()).toBe(1);
    agora += 6 * 3600 * 1000; // passou das 6 h do token
    await adaptador.search(credencial(), { keyword: 'fone', limite: 5 });
    expect(f.tokensPedidos()).toBe(2);
  });

  it('sem Client ID/Secret: erro de credencial pedindo o app; não chama a API', async () => {
    const { f, adaptador } = preparar();
    await expect(adaptador.search(semApp(), { keyword: 'fone', limite: 5 })).rejects.toMatchObject({ tipo: 'credencial', codigo: 'sem_app' });
    expect(f.chamadas).toHaveLength(0);
  });

  it('API recusando a busca (403 mesmo com token) vira erro de credencial em português, sem vazar o secret', async () => {
    const { f, adaptador } = preparar();
    f.estado.buscaStatus = 403;
    const e = await adaptador.search(credencial(), { keyword: 'fone', limite: 5 }).catch((x: Error) => x);
    expect(e).toMatchObject({ tipo: 'credencial' });
    expect((e as Error).message).toContain('HTTP 403');
    expect((e as Error).message).not.toContain(ML_CERTA.client_secret);
  });

  it('exige palavra-chave', async () => {
    const { adaptador } = preparar();
    await expect(adaptador.search(credencial(), { keyword: ' ', limite: 5 })).rejects.toMatchObject({ codigo: 'sem_palavra' });
  });
});

describe('normalizarItemMl', () => {
  it('sem imagem vem com imageUrl vazio (quem descarta é o pipeline)', () => {
    expect(normalizarItemMl({ id: 'MLB1', title: 'x', price: 10, permalink: 'https://produto.mercadolivre.com.br/MLB1' })).toMatchObject({ imageUrl: '' });
  });
});

describe('linksCurtos (só depois do filtro)', () => {
  it('publica o short_url COMO VEIO (nunca o long_url) e manda a URL do produto no corpo', async () => {
    const { f, adaptador } = preparar();
    const r = await adaptador.linksCurtos!(credencial(), [oferta('MLB1'), oferta('MLB2')]);
    expect(r.erro).toBeUndefined();
    expect(r.links.get('MLB1')).toMatch(/^https:\/\/meli\.la\/1/);
    expect(r.links.get('MLB2')).toMatch(/^https:\/\/meli\.la\/2/);
    for (const l of r.links.values()) expect(l).not.toContain('matt_');
    const post = f.chamadas.filter((c) => c.url === URL_GERAR_LINK);
    expect(post).toHaveLength(2);
    expect(JSON.parse(post[0]!.corpo!)).toEqual({ url: 'https://produto.mercadolivre.com.br/MLB1-_JM' });
    expect(post[0]!.headers['x-csrf-token']).toBe(ML_CERTA.csrf_token);
    expect(post[0]!.headers.authorization).toBeUndefined();
    expect(SHORT_URL).toMatch(/meli\.la/);
  });

  it('resposta sem short_url: aquele item fica sem link e o resto do lote segue', async () => {
    const { f, adaptador } = preparar();
    f.estado.semShortUrl.add('MLB2');
    const r = await adaptador.linksCurtos!(credencial(), [oferta('MLB1'), oferta('MLB2'), oferta('MLB3')]);
    expect([...r.links.keys()]).toEqual(['MLB1', 'MLB3']);
    expect(r.sessaoExpirada).toBeUndefined();
    expect(r.erro).toContain('short_url');
  });

  it('sessão cai no meio do lote: devolve o que já saiu, marca sessaoExpirada e para de chamar', async () => {
    const { f, adaptador } = preparar();
    f.estado.sessaoCaiNoLink = 2;
    const r = await adaptador.linksCurtos!(credencial(), [oferta('MLB1'), oferta('MLB2'), oferta('MLB3')]);
    expect(r.sessaoExpirada).toBe(true);
    expect([...r.links.keys()]).toEqual(['MLB1']);
    expect(r.erro).toContain('A sessão do Mercado Livre expirou');
    expect(f.linksPedidos()).toBe(2); // não insistiu no terceiro
  });

  it('HTML de login com status 200 também é sessão expirada', async () => {
    const { f, adaptador } = preparar();
    f.estado.sessao = 'html_de_login';
    const r = await adaptador.linksCurtos!(credencial(), [oferta('MLB1')]);
    expect(r).toMatchObject({ sessaoExpirada: true });
    expect(r.links.size).toBe(0);
  });

  it('lote que passa do prazo para antes de estourar os 35 s da rodada, devolvendo o que já tem', async () => {
    let agora = 0;
    const f = mlFalso();
    const a = criarAdaptadorMercadoLivre({
      fetchFn: f.fetchFn,
      agora: () => agora,
      pausa: async () => void (agora += PRAZO_LOTE_LINKS_MS / 2 + 1),
    });
    const r = await a.linksCurtos!(credencial(), [oferta('MLB1'), oferta('MLB2'), oferta('MLB3'), oferta('MLB4')]);
    expect(r.links.size).toBeGreaterThanOrEqual(1);
    expect(r.links.size).toBeLessThan(4);
    expect(r.erro).toContain('demorou');
  });
});

describe('affiliateLink', () => {
  it('gera o link curto de um produto', async () => {
    const { adaptador } = preparar();
    expect(await adaptador.affiliateLink(credencial(), { ...oferta('MLB9'), marketplace: 'mercadolivre' })).toMatch(/^https:\/\/meli\.la\//);
  });
  it('sessão expirada sobe como erro de credencial "sessao_expirada"', async () => {
    const { f, adaptador } = preparar();
    f.estado.sessao = 'http_403';
    await expect(adaptador.affiliateLink(credencial(), oferta('MLB9'))).rejects.toMatchObject({ tipo: 'credencial', codigo: 'sessao_expirada' });
  });
});
