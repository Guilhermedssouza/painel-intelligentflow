// Adaptador do Mercado Livre (EXPERIMENTAL) com fixtures sintéticas: validação, teste de sessão, busca pela API
// oficial (com token do app), link de afiliado (short_url) e sessão expirada nos três jeitos que ela aparece.

import { describe, expect, it } from 'vitest';
import { criarAdaptadorMercadoLivre, limparUrlProduto, normalizarItemMl, PRAZO_LOTE_LINKS_MS, URL_GERAR_LINK, URL_TAGS, VALIDADE_TAG_MS, type CredencialMl } from '../src/marketplaces/mercadolivre';
import { ML_CERTA, TAG_FICTICIA, mlFalso } from './mlFalso';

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
  it('recusa cookie curto, token curto e app pela metade', () => {
    expect(adaptador.validar({ cookie: 'curto', csrf_token: ML_CERTA.csrf_token })).toMatchObject({ ok: false });
    expect(adaptador.validar({ cookie: ML_CERTA.cookie, csrf_token: 'abc' })).toMatchObject({ ok: false });
    expect(adaptador.validar({ cookie: ML_CERTA.cookie, csrf_token: ML_CERTA.csrf_token, client_id: '1234567890123456' })).toMatchObject({
      ok: false,
      erro: expect.stringContaining('juntos'),
    });
  });

  const base = '_d2id=abc123; ssid=ghijkl; ' + 'x'.repeat(30);
  it('cookie com LAST_SEARCH codificado (ASCII): fica inteiro, sem alterar valor', () => {
    const cookie = `${base}; LAST_SEARCH=escrit%C3%B3rio`;
    expect(adaptador.validar({ cookie, csrf_token: ML_CERTA.csrf_token })).toMatchObject({ ok: true, credencial: { cookie } });
  });
  it('cookie com LAST_SEARCH com acento: descarta SÓ esse par e mantém os outros intactos', () => {
    const r = adaptador.validar({ cookie: `${base}; LAST_SEARCH=escritório; _csrf=zz9`, csrf_token: ML_CERTA.csrf_token });
    expect(r).toMatchObject({ ok: true, credencial: { cookie: `${base}; _csrf=zz9` } });
  });
  it('o cookie que sai da validação nunca tem caractere acima de 255 (o fetch do Node recusa) nem fora de 0x20–0x7E', async () => {
    for (const bruto of [`${base}; LAST_SEARCH=escritório`, `LAST_SEARCH=escritório; ${base}`, `${base}; X=日本語; Y=ok`]) {
      const r = adaptador.validar({ cookie: bruto, csrf_token: ML_CERTA.csrf_token });
      if (!r.ok) throw new Error(r.erro);
      expect(/^[\x20-\x7E]+$/.test((r.credencial as CredencialMl).cookie)).toBe(true);
      // De ponta a ponta: um fetch de verdade recusa cabeçalho com caractere > 255; este não pode recusar.
      expect(() => new Headers({ cookie: (r.credencial as CredencialMl).cookie })).not.toThrow();
    }
    expect(() => new Headers({ cookie: 'LAST_SEARCH=escritório\u0141' })).toThrow(); // prova que o guarda faz sentido
  });
  it('se depois de descartar sobrar menos de 20 caracteres, rejeita', () => {
    expect(adaptador.validar({ cookie: 'a=1; LAST_SEARCH=escritório', csrf_token: ML_CERTA.csrf_token })).toMatchObject({ ok: false });
  });
});

describe('testCredentials', () => {
  it('sessão válida + app: confirma os dois, com cookie e X-Csrf-Token e sem Authorization na chamada interna', async () => {
    const { f, adaptador } = preparar();
    const r = await adaptador.testCredentials(credencial());
    expect(r).toMatchObject({ ok: true, mensagem: expect.stringContaining('link de afiliado e busca') });
    const interna = f.chamadas.find((c) => c.url === URL_TAGS)!;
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
    ['http_401', 'HTTP 401'],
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

  it('JSON sem `tags` (array) não prova sessão válida: erro temporário, não "expirada"', async () => {
    const a = criarAdaptadorMercadoLivre({ fetchFn: async () => Response.json({ outra: 'coisa' }), pausa: async () => undefined });
    expect(await a.testCredentials(semApp())).toMatchObject({ ok: false, tipo: 'temporario' });
  });

  it('404 NÃO é sessão expirada: erro temporário dizendo que o endereço de teste pode ter mudado', async () => {
    const { f, adaptador } = preparar();
    f.estado.sessao = 'http_404';
    const r = await adaptador.testCredentials(credencial());
    expect(r).toMatchObject({ ok: false, tipo: 'temporario', mensagem: expect.stringContaining('o endereço de teste do Mercado Livre pode ter mudado') });
    if (!r.ok) expect(r.mensagem).not.toContain('expirou');
  });

  it('403 NÃO é sempre sessão expirada: erro temporário (bloqueio_403) citando as duas causas', async () => {
    const { f, adaptador } = preparar();
    f.estado.sessao = 'http_403';
    const r = await adaptador.testCredentials(credencial());
    expect(r).toMatchObject({ ok: false, tipo: 'temporario', codigo: 'bloqueio_403' });
    if (!r.ok) expect(r.mensagem).toMatch(/expirado.*bloqueando/);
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
    expect([q.get('q'), q.get('limit'), q.get('offset'), q.get('condition')]).toEqual(['fone bluetooth', '5', '5', 'new']);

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
  const item = { id: 'MLB1', title: 'x', price: 10, permalink: 'https://produto.mercadolivre.com.br/MLB1' };
  it('descarta o que não é novo; condition ausente é aceito', () => {
    expect(normalizarItemMl({ ...item, condition: 'used' })).toBeNull();
    expect(normalizarItemMl({ ...item, condition: 'not_specified' })).toBeNull();
    expect(normalizarItemMl({ ...item, condition: 'new' })).not.toBeNull();
    expect(normalizarItemMl(item)).not.toBeNull();
  });
  it('sem imagem vem com imageUrl vazio (quem descarta é o pipeline)', () => {
    expect(normalizarItemMl({ id: 'MLB1', title: 'x', price: 10, permalink: 'https://produto.mercadolivre.com.br/MLB1' })).toMatchObject({ imageUrl: '' });
  });
});

describe('linksCurtos (só depois do filtro)', () => {
  it('publica o short_url COMO VEIO (nunca o long_url); corpo = { urls: [url limpa], tag } com a tag do `tags`', async () => {
    const { f, adaptador } = preparar();
    const r = await adaptador.linksCurtos!(credencial(), [oferta('MLB1'), oferta('MLB2')]);
    expect(r.erro).toBeUndefined();
    expect(r.links.get('MLB1')).toMatch(/^https:\/\/meli\.la\/1AbC1xYz$/);
    expect(r.links.get('MLB2')).toMatch(/^https:\/\/meli\.la\/2AbC1xYz$/);
    for (const l of r.links.values()) expect(l).not.toContain('matt_');
    const post = f.chamadas.filter((c) => c.url === URL_GERAR_LINK);
    expect(post).toHaveLength(2);
    expect(JSON.parse(post[0]!.corpo!)).toEqual({ urls: ['https://produto.mercadolivre.com.br/MLB1-_JM'], tag: TAG_FICTICIA });
    expect(post[0]!.headers['x-csrf-token']).toBe(ML_CERTA.csrf_token);
    expect(post[0]!.headers.authorization).toBeUndefined();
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

describe('createLink: URL limpa, uma por chamada, tag do `tags`, uma tentativa só', () => {
  it('limpa ?query e #fragmento (só esquema + host + caminho)', async () => {
    expect(limparUrlProduto('https://www.mercadolivre.com.br/p/MLB123?pdp_filters=item_id%3AMLB1&a=b#polycard')).toBe('https://www.mercadolivre.com.br/p/MLB123');
    const { f, adaptador } = preparar();
    const o = { ...oferta('MLB1'), url: 'https://www.mercadolivre.com.br/p/MLB1?pdp_filters=x#frag' };
    const r = await adaptador.linksCurtos!(credencial(), [o]);
    expect(r.links.size).toBe(1); // o falso devolve 400 se a URL tiver ? ou #
    expect(JSON.parse(f.chamadas.find((c) => c.url === URL_GERAR_LINK)!.corpo!).urls).toEqual(['https://www.mercadolivre.com.br/p/MLB1']);
  });

  it('origin_url sem https:// na resposta não atrapalha (não comparamos por igualdade)', async () => {
    const { adaptador } = preparar();
    const r = await adaptador.linksCurtos!(credencial(), [oferta('MLB1')]);
    expect(r.links.get('MLB1')).toMatch(/^https:\/\/meli\.la\//);
  });

  it('total_error > 0 ou urls vazia: falha só daquele item (sem_short_url)', async () => {
    const { f, adaptador } = preparar();
    f.estado.semShortUrl.add('MLB2');
    const r = await adaptador.linksCurtos!(credencial(), [oferta('MLB2')]);
    expect(r.links.size).toBe(0);
    expect(r.erro).toContain('short_url');
    const c = criarAdaptadorMercadoLivre({
      fetchFn: async (u) => (String(u).endsWith('/tags') ? Response.json({ tags: [{ tag: TAG_FICTICIA, in_use: true }] }) : Response.json({ status: 200, urls: [{ short_url: 'https://meli.la/x' }], total_error: 1 })),
      pausa: async () => undefined,
    });
    expect((await c.linksCurtos!(semApp(), [oferta('MLB1')])).links.size).toBe(0);
  });

  it('a tag vem do `tags` (a in_use) e fica em memória por 1 h: um GET de tags para vários links', async () => {
    let agora = 5_000_000;
    const { f, adaptador } = preparar(() => agora);
    await adaptador.linksCurtos!(credencial(), [oferta('MLB1'), oferta('MLB2')]);
    await adaptador.linksCurtos!(credencial(), [oferta('MLB3')]);
    expect(f.tagsPedidas()).toBe(1);
    agora += VALIDADE_TAG_MS + 1;
    await adaptador.linksCurtos!(credencial(), [oferta('MLB4')]);
    expect(f.tagsPedidas()).toBe(2);
  });

  it('conta sem tag: erro claro em português, sem chamar o createLink', async () => {
    const { f, adaptador } = preparar();
    f.estado.tagsVazias = true;
    await expect(adaptador.affiliateLink(credencial(), oferta('MLB1'))).rejects.toMatchObject({ codigo: 'sem_tag', mensagem: expect.stringContaining('não tem tag de afiliado') });
    expect(f.linksPedidos()).toBe(0);
  });

  it('o POST do createLink tem UMA tentativa só (timeout ambíguo pode ter criado o link); o GET de tags repete', async () => {
    let posts = 0;
    let gets = 0;
    const a = criarAdaptadorMercadoLivre({
      fetchFn: async (_u, init) => {
        if (init?.method === 'POST') {
          posts++;
          throw new TypeError('fetch failed');
        }
        gets++;
        if (gets === 1) throw new TypeError('fetch failed');
        return Response.json({ tags: [{ tag: TAG_FICTICIA, in_use: true }] });
      },
      pausa: async () => undefined,
    });
    const r = await a.linksCurtos!(semApp(), [oferta('MLB1')]);
    expect(r.links.size).toBe(0);
    expect(posts).toBe(1);
    expect(gets).toBe(2);
  });

  it('403 no createLink para o lote e sinaliza bloqueio403 (sem marcar sessão expirada)', async () => {
    const { f, adaptador } = preparar();
    f.estado.sessao = 'http_403';
    const r = await adaptador.linksCurtos!(credencial(), [oferta('MLB1'), oferta('MLB2')]);
    expect(r).toMatchObject({ bloqueio403: true });
    expect(r.sessaoExpirada).toBeUndefined();
  });
});

describe('affiliateLink', () => {
  it('gera o link curto de um produto', async () => {
    const { adaptador } = preparar();
    expect(await adaptador.affiliateLink(credencial(), { ...oferta('MLB9'), marketplace: 'mercadolivre' })).toMatch(/^https:\/\/meli\.la\//);
  });
  it('sessão expirada sobe como erro de credencial "sessao_expirada"', async () => {
    const { f, adaptador } = preparar();
    f.estado.sessao = 'http_401';
    await expect(adaptador.affiliateLink(credencial(), oferta('MLB9'))).rejects.toMatchObject({ tipo: 'credencial', codigo: 'sessao_expirada' });
  });
});
