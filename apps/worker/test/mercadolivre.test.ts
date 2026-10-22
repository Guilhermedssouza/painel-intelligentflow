// Adaptador do Mercado Livre (EXPERIMENTAL) com fixtures sintéticas: validação, teste de sessão + busca de teste,
// busca pelo hub de afiliados, link de afiliado (short_url) e sessão expirada nos três jeitos que ela aparece.

import { describe, expect, it } from 'vitest';
import { criarAdaptadorMercadoLivre, limparUrlProduto, PAUSA_ENTRE_PAGINAS_MS, PRAZO_LOTE_LINKS_MS, URL_GERAR_LINK, URL_HUB_BUSCA, URL_TAGS, VALIDADE_TAG_MS, type CredencialMl } from '../src/marketplaces/mercadolivre';
import { ML_CERTA, TAG_FICTICIA, mlFalso } from './mlFalso';

const credencial = (extra: Partial<CredencialMl> = {}): CredencialMl => ({ ...ML_CERTA, ...extra });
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
  it('credencial antiga com client_id/client_secret não quebra: os campos desconhecidos são ignorados e não voltam', () => {
    const r = adaptador.validar({ cookie: ML_CERTA.cookie, csrf_token: ML_CERTA.csrf_token, client_id: '1234567890123456', client_secret: 'SEGREDOANTIGO0123456789' });
    expect(r).toEqual({ ok: true, credencial: { cookie: ML_CERTA.cookie, csrf_token: ML_CERTA.csrf_token } });
  });
  it('recusa cookie curto e token curto', () => {
    expect(adaptador.validar({ cookie: 'curto', csrf_token: ML_CERTA.csrf_token })).toMatchObject({ ok: false });
    expect(adaptador.validar({ cookie: ML_CERTA.cookie, csrf_token: 'abc' })).toMatchObject({ ok: false });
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
  it('sessão válida: confirma no `tags` (cookie + X-Csrf-Token) e faz UMA busca de teste ("fone", 1 página) no hub, sem X-Csrf-Token', async () => {
    const { f, adaptador } = preparar();
    const r = await adaptador.testCredentials(credencial());
    expect(r).toMatchObject({ ok: true, mensagem: expect.stringContaining('busca de ofertas e link de afiliado') });
    const interna = f.chamadas.find((c) => c.url === URL_TAGS)!;
    expect(interna.metodo).toBe('GET');
    expect(interna.headers['x-csrf-token']).toBe(ML_CERTA.csrf_token);
    expect(interna.headers.authorization).toBeUndefined();
    const hub = f.chamadas.filter((c) => c.url === URL_HUB_BUSCA);
    expect(hub).toHaveLength(1);
    expect(JSON.parse(hub[0]!.corpo!)).toEqual({ search: 'fone', sort: 'relevance', filters: [], offset: 0 });
    expect(hub[0]!.headers['x-csrf-token']).toBeUndefined();
  });

  it('sessão boa mas o hub falha: erro claro dizendo que foi a BUSCA (403 mantém o código bloqueio_403)', async () => {
    const { f, adaptador } = preparar();
    f.estado.buscaStatus = 403;
    const r = await adaptador.testCredentials(credencial());
    expect(r).toMatchObject({ ok: false, tipo: 'temporario', codigo: 'bloqueio_403', mensagem: expect.stringContaining('a busca de ofertas do Mercado Livre falhou') });
    if (!r.ok) expect(r.mensagem).toContain('A sessão está válida');
  });

  it.each([
    [429, 'excesso de chamadas'],
    [500, 'erro no servidor'],
  ])('hub com HTTP %s no teste: falha temporária, sem repetir a chamada', async (status, trecho) => {
    const { f, adaptador } = preparar();
    f.estado.buscaStatus = status;
    const r = await adaptador.testCredentials(credencial());
    expect(r).toMatchObject({ ok: false, tipo: 'temporario', mensagem: expect.stringContaining(trecho) });
    expect(f.hubChamadas()).toBe(1); // uma tentativa por chamada
  });

  it('hub 200 sem nenhum produto na busca de teste: não confirma', async () => {
    const { f, adaptador } = preparar();
    f.estado.hubVazio = true;
    expect(await adaptador.testCredentials(credencial())).toMatchObject({ ok: false, tipo: 'temporario', mensagem: expect.stringContaining('não trouxe nenhum produto') });
  });

  it('hub respondendo com a sessão vencida (401) mantém a mensagem de renovar o cookie', async () => {
    const { f } = preparar();
    // tags passa e só o hub devolve 401: troca o estado depois da 1ª chamada.
    const original = f.fetchFn;
    const a = criarAdaptadorMercadoLivre({
      fetchFn: (u, i) => (String(u).includes('/hub/search') ? Promise.resolve(new Response('unauthorized', { status: 401 })) : original(u, i)),
      pausa: async () => undefined,
    });
    const r = await a.testCredentials(credencial());
    expect(r).toMatchObject({ ok: false, tipo: 'credencial' });
    if (!r.ok) {
      expect(r.mensagem.startsWith('A sessão do Mercado Livre expirou')).toBe(true);
      expect(r.mensagem).not.toContain('A sessão está válida');
    }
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
    expect(f.hubChamadas()).toBe(0); // sessão vencida no `tags`: nem chega na busca
  });

  it('JSON sem `tags` (array) não prova sessão válida: erro temporário, não "expirada"', async () => {
    const a = criarAdaptadorMercadoLivre({ fetchFn: async () => Response.json({ outra: 'coisa' }), pausa: async () => undefined });
    expect(await a.testCredentials(credencial())).toMatchObject({ ok: false, tipo: 'temporario' });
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
});

describe('search (hub de afiliados)', () => {
  it('POST no hub só com o cookie (sem X-Csrf-Token), com os cabeçalhos testados em 20/10; corpo com palavra e filters vazio', async () => {
    const { f, adaptador } = preparar();
    await adaptador.search(credencial(), { keyword: ' fone bluetooth ', limite: 5 });
    const c = f.chamadas.find((x) => x.url.startsWith('https://www.mercadolivre.com.br/affiliate-program/api/hub/search'))!;
    expect(c.url).toBe('https://www.mercadolivre.com.br/affiliate-program/api/hub/search?is_affiliate=true&device=desktop');
    expect(c.metodo).toBe('POST');
    expect(c.headers['x-csrf-token']).toBeUndefined();
    expect(c.headers.cookie).toBe(ML_CERTA.cookie);
    expect(c.headers.referer).toBe('https://www.mercadolivre.com.br/afiliados/hub');
    expect(JSON.parse(c.corpo!)).toEqual({ search: 'fone bluetooth', sort: 'relevance', filters: [], offset: 0 });
  });

  it('palavra vazia = modo geral = mais vendidos: filters best_seller e search vazio (não lança mais "sem_palavra")', async () => {
    const { f, adaptador } = preparar();
    const ofertas = await adaptador.search(credencial(), { keyword: '', limite: 5 });
    expect(ofertas.length).toBeGreaterThan(0);
    expect(JSON.parse(f.chamadas.at(-1)!.corpo!)).toEqual({ search: '', sort: 'relevance', filters: [{ id: 'best_seller', value: true }], offset: 0 });
  });

  it('página N pede offset (N-1)×18; depois da página 2 não chama mais o hub (máx. 2 páginas por coleta)', async () => {
    const { f, adaptador } = preparar();
    for (const pagina of [1, 2]) await adaptador.search(credencial(), { keyword: 'fone', limite: 5, pagina });
    expect(f.chamadas.map((c) => JSON.parse(c.corpo!).offset)).toEqual([0, 18]);
    expect(await adaptador.search(credencial(), { keyword: 'fone', limite: 5, pagina: 3 })).toEqual([]);
    expect(f.hubChamadas()).toBe(2);
  });

  it('espera pelo menos 1,5 s entre duas chamadas ao hub (e não espera na primeira)', async () => {
    let agora = 10_000;
    const esperas: number[] = [];
    const f = mlFalso();
    const a = criarAdaptadorMercadoLivre({ fetchFn: f.fetchFn, agora: () => agora, pausa: async (ms) => void (esperas.push(ms), (agora += ms)) });
    await a.search(credencial(), { keyword: 'fone', limite: 5, pagina: 1 });
    expect(esperas).toEqual([]);
    agora += 300; // só 300 ms desde o fim da chamada anterior
    await a.search(credencial(), { keyword: 'fone', limite: 5, pagina: 2 });
    expect(esperas).toEqual([PAUSA_ENTRE_PAGINAS_MS - 300]);
    agora += 5_000; // já passou o intervalo: sem pausa
    await a.search(credencial(), { keyword: 'fone', limite: 5, pagina: 3 });
    expect(esperas).toHaveLength(1);
  });

  it('normaliza o hub: centavos, preço antigo só se maior, nota e vendas, imagem .webp, URL limpa e sem tag; descarta o card sem preço', async () => {
    const { f, adaptador } = preparar();
    const ofertas = await adaptador.search(credencial(), { keyword: 'fone', limite: 5 });
    expect(ofertas.map((o) => o.externalId)).toEqual(['MLB000000001', 'MLB000000002', 'MLBU000000003', 'MLB000000004', 'MLB000000005', 'MLB000000007']);
    expect(ofertas[0]).toMatchObject({
      marketplace: 'mercadolivre',
      title: 'Fone Bluetooth Fictício Um',
      price: 5990,
      originalPrice: 11980,
      rating: 4.8,
      sales: 5000,
      url: 'https://www.mercadolivre.com.br/fone-bluetooth-ficticio-um/p/MLB000000001',
      imageUrl: 'https://http2.mlstatic.com/D_NQ_NP_000000-001_102026-F.webp',
      raw: { tipo: 'product', extra_commission: false, comissao_pct: 5, comissao_extra: false },
    });
    expect(ofertas[1]).toMatchObject({ price: 1999, originalPrice: undefined, sales: 250, url: 'https://produto.mercadolivre.com.br/MLB-000000002-fone-com-fio-ficticio-_JM', raw: { tipo: 'item', extra_commission: true, comissao_pct: 31, comissao_extra: true } });
    expect(ofertas[2]).toMatchObject({ price: 12000, originalPrice: 15000, sales: 1_000_000, url: 'https://www.mercadolivre.com.br/fone-gamer-ficticio-tres/up/MLBU000000003' });
    expect(ofertas[3]).toMatchObject({ originalPrice: undefined, rating: undefined, sales: undefined }); // preço antigo igual e sem avaliação
    expect(ofertas[4]).toMatchObject({ price: 10000, originalPrice: undefined, sales: 1000 }); // antigo MENOR que o atual
    expect(ofertas[5]).toMatchObject({ imageUrl: '', sales: 10_000 }); // sem foto: quem descarta é o pipeline
    expect(ofertas.every((o) => o.affiliateUrl === undefined && !o.url.includes('matt_') && !o.url.includes('?'))).toBe(true);
    expect(f.chamadas.some((c) => c.url.includes('createLink'))).toBe(false); // a busca NÃO gera link (wishlist)
    expect(f.linksPedidos()).toBe(0);
  });

  it.each([
    [401, 'sessao_expirada', 'credencial'],
    [403, 'bloqueio_403', 'temporario'],
    [429, 'limite', 'temporario'],
    [500, '5', 'temporario'],
  ])('HTTP %s no hub: erro em português, uma tentativa só (%s)', async (status, codigo, tipo) => {
    const { f, adaptador } = preparar();
    f.estado.buscaStatus = status;
    const e = (await adaptador.search(credencial(), { keyword: 'fone', limite: 5 }).catch((x: Error) => x)) as Error & { codigo?: string; tipo?: string };
    expect(e).toMatchObject({ tipo });
    expect(e.codigo).toContain(codigo === '5' ? 'HTTP 500' : codigo);
    expect(e.message).toMatch(/[a-zç]/);
    expect(e.message).not.toContain(ML_CERTA.cookie);
    expect(f.hubChamadas()).toBe(1);
  });

  it('login por redirecionamento ou HTML vira sessão expirada', async () => {
    for (const modo of ['redirecionamento', 'html_de_login'] as const) {
      const { f, adaptador } = preparar();
      f.estado.sessao = modo;
      await expect(adaptador.search(credencial(), { keyword: 'fone', limite: 5 })).rejects.toMatchObject({ codigo: 'sessao_expirada', tipo: 'credencial' });
    }
  });

  it('resposta sem polycard_client_model: erro temporário de formato; lista vazia: devolve []', async () => {
    const { f, adaptador } = preparar();
    f.estado.hubSemCards = true;
    await expect(adaptador.search(credencial(), { keyword: 'fone', limite: 5 })).rejects.toMatchObject({ codigo: 'formato', tipo: 'temporario' });
    f.estado.hubSemCards = false;
    f.estado.hubVazio = true;
    expect(await adaptador.search(credencial(), { keyword: 'fone', limite: 5 })).toEqual([]);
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
    expect((await c.linksCurtos!(credencial(), [oferta('MLB1')])).links.size).toBe(0);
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
    const r = await a.linksCurtos!(credencial(), [oferta('MLB1')]);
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
