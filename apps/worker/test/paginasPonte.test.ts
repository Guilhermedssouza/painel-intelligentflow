// Páginas Ponte (Fase 9B): rotas autenticadas + página servida pelo redirecionador.
import { describe, expect, it } from 'vitest';
import { A, B, cenario } from './cenario';

const GO = 'go.exemplo.invalid';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
const PAGINA = { title: 'Ofertas BR', body: 'Entre e receba ofertas.', button_text: 'Quero entrar', image_url: 'https://img.exemplo.invalid/a.jpg', meta_pixel_id: '123456789' };

function mundo() {
  const t = cenario({}, { linksHost: GO });
  const cliques = () => t.banco.linhas('link_clicks');
  const json = async <T = Record<string, any>>(r: Response) => (await r.json()) as T; // eslint-disable-line @typescript-eslint/no-explicit-any
  const criarPagina = async (quem = A, corpo: Record<string, unknown> = {}) => (await json(await t.pedir(quem, 'POST', '/paginas-ponte', { ...PAGINA, ...corpo }))).pagina as { id: string };
  const criarLink = async (quem = A, corpo: Record<string, unknown> = {}) =>
    json(await t.pedir(quem, 'POST', '/links', { name: 'Canal', slug: 'canal-ofertas', targets: [{ type: 'url', url: 'https://t.me/ofertasbr' }], ...corpo }));
  const ver = async (caminho: string, method = 'GET') => {
    const r = await t.app.request(`http://${GO}/${caminho}`, { method, headers: { 'user-agent': UA, 'x-real-ip': '203.0.113.9' } });
    await t.aguardarEnvios();
    return r;
  };
  return { ...t, cliques, json, criarPagina, criarLink, ver };
}

describe('rotas de páginas ponte', () => {
  it('cria com slug automático, lista com quantos links usam, edita e exclui', async () => {
    const t = mundo();
    const p = await t.criarPagina();
    const linha = t.banco.linhas('bridge_pages')[0]!;
    expect(linha.slug).toMatch(/^p-[a-z0-9]{8}$/);
    expect(linha.account_id).toBe(A.conta);
    expect((await t.criarLink(A, { bridge_page_id: p.id })).ok).toBe(true);

    const lista = await t.json(await t.pedir(A, 'GET', '/paginas-ponte'));
    expect(lista.paginas).toHaveLength(1);
    expect(lista.paginas[0]).toMatchObject({ id: p.id, title: 'Ofertas BR', links_em_uso: 1 });

    const ed = await t.pedir(A, 'POST', `/paginas-ponte/${p.id}`, { ...PAGINA, title: 'Novo título' });
    expect(ed.status).toBe(200);
    expect(t.banco.linhas('bridge_pages')[0]!.title).toBe('Novo título');
  });

  it('recusa corpo inválido em português (pixel com letra, imagem javascript:)', async () => {
    const t = mundo();
    for (const [extra, trecho] of [[{ meta_pixel_id: '12a45' }, 'pixel'], [{ image_url: 'javascript:alert(1)' }, 'imagem'], [{ title: '' }, 'título']] as const) {
      const r = await t.pedir(A, 'POST', '/paginas-ponte', { ...PAGINA, ...extra });
      expect(r.status).toBe(400);
      expect((await t.json(r)).erro).toContain(trecho);
    }
    expect(t.banco.linhas('bridge_pages')).toHaveLength(0);
  });

  it('exige login e isola contas: B não vê, não edita e não exclui a página de A', async () => {
    const t = mundo();
    const p = await t.criarPagina(A);
    expect((await t.pedir(null, 'GET', '/paginas-ponte')).status).toBe(401);
    expect((await t.json(await t.pedir(B, 'GET', '/paginas-ponte'))).paginas).toEqual([]);
    expect((await t.pedir(B, 'POST', `/paginas-ponte/${p.id}`, PAGINA)).status).toBe(404);
    expect((await t.pedir(B, 'DELETE', `/paginas-ponte/${p.id}`)).status).toBe(404);
    expect(t.banco.linhas('bridge_pages')).toHaveLength(1);
    expect(t.banco.linhas('bridge_pages')[0]!.title).toBe('Ofertas BR');
  });

  it('link só aceita página DA MESMA CONTA (criar e editar)', async () => {
    const t = mundo();
    const deB = await t.criarPagina(B);
    const r = await t.criarLink(A, { bridge_page_id: deB.id });
    expect(r.ok).toBe(false);
    expect(r.erro).toContain('Página ponte não encontrada');
    expect(t.banco.linhas('smart_links')).toHaveLength(0);

    const { link } = await t.criarLink(A);
    const ed = await t.pedir(A, 'POST', `/links/${link.id}`, { name: 'Canal', targets: [{ type: 'url', url: 'https://t.me/ofertasbr' }], bridge_page_id: deB.id });
    expect(ed.status).toBe(400);
    expect(t.banco.linhas('smart_links')[0]!.bridge_page_id).toBeNull();
    expect((await t.pedir(A, 'POST', '/links', { name: 'x', slug: 'outro-link', targets: [{ type: 'url', url: 'https://t.me/x' }], bridge_page_id: 'não-é-uuid' })).status).toBe(400);
  });

  it('editar o link sem o campo mantém a página; com null tira a página', async () => {
    const t = mundo();
    const p = await t.criarPagina();
    const { link } = await t.criarLink(A, { bridge_page_id: p.id });
    const corpo = { name: 'Canal', targets: [{ type: 'url', url: 'https://t.me/ofertasbr' }] };
    await t.pedir(A, 'POST', `/links/${link.id}`, corpo);
    expect(t.banco.linhas('smart_links')[0]!.bridge_page_id).toBe(p.id);
    await t.pedir(A, 'POST', `/links/${link.id}`, { ...corpo, bridge_page_id: null });
    expect(t.banco.linhas('smart_links')[0]!.bridge_page_id).toBeNull();
  });

  it('excluir página em uso solta os links, que voltam a redirecionar direto', async () => {
    const t = mundo();
    const p = await t.criarPagina();
    await t.criarLink(A, { bridge_page_id: p.id });
    expect((await t.ver('canal-ofertas')).status).toBe(200);
    expect((await t.pedir(A, 'DELETE', `/paginas-ponte/${p.id}`)).status).toBe(200);
    expect(t.banco.linhas('bridge_pages')).toHaveLength(0);
    expect(t.banco.linhas('smart_links')[0]!.bridge_page_id).toBeNull();
    const r = await t.ver('canal-ofertas');
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('https://t.me/ofertasbr');
  });
});

describe('redirecionador com página ponte', () => {
  it('link com página: 200 HTML com CSP, sem cache, e o clique é gravado UMA vez', async () => {
    const t = mundo();
    const p = await t.criarPagina();
    await t.criarLink(A, { bridge_page_id: p.id });
    const r = await t.ver('canal-ofertas?utm_source=instagram');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/html');
    expect(r.headers.get('location')).toBeNull();
    expect(r.headers.get('content-security-policy')).toBe(
      "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline' https://connect.facebook.net https://www.googletagmanager.com; connect-src https://www.facebook.com https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    const html = await r.text();
    expect(html).toContain('<title>Ofertas BR</title>');
    expect(html).toContain('href="/canal-ofertas/entrar"');
    expect(html).toContain(`<meta property="og:url" content="https://${GO}/canal-ofertas">`);
    expect(html).toContain("fbq('init','123456789')");
    expect(t.cliques()).toHaveLength(1);
    expect(t.cliques()[0]).toMatchObject({ device: 'mobile', utm: { utm_source: 'instagram' } });
  });

  it('/entrar: 302 para o destino da allowlist e grava UM clique de botão, separado da visita', async () => {
    const t = mundo();
    const p = await t.criarPagina();
    await t.criarLink(A, { bridge_page_id: p.id });
    await t.ver('canal-ofertas');
    const r = await t.ver('canal-ofertas/entrar?utm_source=instagram');
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('https://t.me/ofertasbr');
    expect(t.cliques().map((c) => c.kind)).toEqual(['visita', 'botao']);
    expect(t.cliques()[1]).toMatchObject({ device: 'mobile', utm: { utm_source: 'instagram' }, country: null });
    expect(Object.keys(t.cliques()[1]!).some((k) => /ip|address|remote/i.test(k))).toBe(false);
    expect(JSON.stringify(t.cliques()[1])).not.toContain('203.0.113.9');
  });

  it('clique de botão NÃO entra em nenhuma contagem atual (lista e estatística) e aparece à parte', async () => {
    const t = mundo();
    const p = await t.criarPagina();
    const { link } = await t.criarLink(A, { bridge_page_id: p.id });
    type Lista = { links: { cliques: unknown }[] };
    type Stats = { total: number; serie: { total: number }[]; por_origem: unknown; por_dispositivo: unknown; botao: number };
    const ler = async () => ({
      lista: (await t.json<Lista>(await t.pedir(A, 'GET', '/links'))).links[0]!.cliques,
      st: await t.json<Stats>(await t.pedir(A, 'GET', `/links/${link.id}/stats`)),
    });
    await t.ver('canal-ofertas?utm_source=instagram');
    await t.ver('canal-ofertas');
    const antes = await ler();
    expect(antes.lista).toEqual({ hoje: 2, sete_dias: 2, total: 2 });
    expect(antes.st.botao).toBe(0);

    for (let i = 0; i < 3; i++) await t.ver('canal-ofertas/entrar?utm_source=botao');
    const depois = await ler();
    expect(t.cliques()).toHaveLength(5);
    expect(depois.lista).toEqual(antes.lista);
    expect(depois.st.total).toBe(2);
    expect(depois.st.serie).toEqual(antes.st.serie);
    expect(depois.st.por_origem).toEqual(antes.st.por_origem);
    expect(depois.st.por_dispositivo).toEqual(antes.st.por_dispositivo);
    expect(depois.st.botao).toBe(3);
  });

  it('robô no /entrar grava como bot e não conta como clique de botão; HEAD não grava', async () => {
    const t = mundo();
    const p = await t.criarPagina();
    const { link } = await t.criarLink(A, { bridge_page_id: p.id });
    const r = await t.app.request(`http://${GO}/canal-ofertas/entrar`, { headers: { 'user-agent': 'facebookexternalhit/1.1' } });
    await t.aguardarEnvios();
    expect(r.status).toBe(302);
    expect(t.cliques()).toHaveLength(1);
    expect(t.cliques()[0]).toMatchObject({ kind: 'botao', device: 'bot' });
    expect((await t.ver('canal-ofertas/entrar', 'HEAD')).status).toBe(302);
    expect(t.cliques()).toHaveLength(1);
    expect((await t.json(await t.pedir(A, 'GET', `/links/${link.id}/stats`))).botao).toBe(0);
  });

  it('falha ao gravar o clique do botão não derruba nem espera: o 302 sai igual', async () => {
    const t = mundo();
    const p = await t.criarPagina();
    await t.criarLink(A, { bridge_page_id: p.id });
    const original = t.banco.from.bind(t.banco);
    t.banco.from = (tabela: string) => (tabela === 'link_clicks' ? { insert: () => Promise.reject(new Error('banco fora do ar')) } : original(tabela)) as never;
    const espia = console.error;
    const erros: string[] = [];
    console.error = (...a: unknown[]) => void erros.push(a.join(' '));
    try {
      const r = await t.ver('canal-ofertas/entrar');
      expect(r.status).toBe(302);
      expect(r.headers.get('location')).toBe('https://t.me/ofertasbr');
    } finally {
      console.error = espia;
    }
    expect(erros.join('\n')).toContain('clique não gravado');

    // Gravação que nunca termina: o redirect não espera por ela.
    t.banco.from = (tabela: string) => (tabela === 'link_clicks' ? { insert: () => new Promise(() => undefined) } : original(tabela)) as never;
    const r2 = await t.app.request(`http://${GO}/canal-ofertas/entrar`, { headers: { 'user-agent': UA } });
    expect(r2.status).toBe(302);
  });

  it('/entrar respeita a allowlist: destino fora dela (dado gravado por fora) dá 404, nunca redirect', async () => {
    const t = mundo();
    const p = await t.criarPagina();
    await t.criarLink(A, { bridge_page_id: p.id });
    t.banco.linhas('smart_links')[0]!.targets = [{ type: 'url', url: 'https://evil.invalid/phishing' }];
    for (const c of ['canal-ofertas', 'canal-ofertas/entrar']) {
      const r = await t.ver(c);
      expect(r.status).toBe(404);
      expect(r.headers.get('location')).toBeNull();
    }
  });

  it('/entrar de link sem página também redireciona; slug inexistente é 404', async () => {
    const t = mundo();
    await t.criarLink();
    const r = await t.ver('canal-ofertas/entrar');
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('https://t.me/ofertasbr');
    // Sem página não existe botão: abrir /entrar na mão não vira "clique de botão".
    expect(t.cliques()).toHaveLength(0);
    expect((await t.ver('nao-existe/entrar')).status).toBe(404);
    expect((await t.ver('canal-ofertas/outra')).status).toBe(404);
  });

  it('/entrar usa a rotação aleatória do link', async () => {
    const t = cenario({}, { linksHost: GO, aleatorio: () => 0.99 });
    await t.pedir(A, 'POST', '/links', { name: 'x', slug: 'dois-destinos', rotation: 'aleatorio', targets: [{ type: 'url', url: 'https://t.me/a' }, { type: 'url', url: 'https://t.me/b' }] });
    const r = await t.app.request(`http://${GO}/dois-destinos/entrar`, { headers: { 'user-agent': UA } });
    expect(r.headers.get('location')).toBe('https://t.me/b');
  });

  it('página de OUTRA conta nunca é servida: link de A apontando para página de B redireciona direto', async () => {
    const t = mundo();
    const deB = await t.criarPagina(B, { title: 'Página secreta de B' });
    await t.criarLink(A);
    t.banco.linhas('smart_links')[0]!.bridge_page_id = deB.id; // dado gravado por fora, sem passar pela validação da rota
    const r = await t.ver('canal-ofertas');
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('https://t.me/ofertasbr');
    expect(await r.text()).not.toContain('secreta');
  });

  it('página apagada por fora (bridge_page_id pendurado): redireciona direto', async () => {
    const t = mundo();
    await t.criarLink();
    t.banco.linhas('smart_links')[0]!.bridge_page_id = 'eeeeeeee-0000-4000-a000-000000000009';
    expect((await t.ver('canal-ofertas')).status).toBe(302);
  });

  it('falha ao ler a página não derruba o link: cai no redirect direto', async () => {
    const t = mundo();
    const p = await t.criarPagina();
    await t.criarLink(A, { bridge_page_id: p.id });
    const original = t.banco.from.bind(t.banco);
    t.banco.from = (tabela: string) => (tabela === 'bridge_pages' ? { select: () => { throw new Error('fora do ar'); } } : original(tabela)) as never;
    const espia = console.error;
    console.error = () => undefined;
    try {
      expect((await t.ver('canal-ofertas')).status).toBe(302);
    } finally {
      console.error = espia;
    }
  });

  it('HTML da página vem escapado (título malicioso)', async () => {
    const t = mundo();
    const p = await t.criarPagina(A, { title: '<script>alert(1)</script>', body: '"><img src=x onerror=alert(2)>' });
    await t.criarLink(A, { bridge_page_id: p.id });
    const html = await (await t.ver('canal-ofertas')).text();
    expect(html).not.toContain('<script>alert');
    expect(html).not.toContain('<img src=x');
  });

  it('link sem página continua 302 com o clique gravado uma vez', async () => {
    const t = mundo();
    await t.criarLink();
    const r = await t.ver('canal-ofertas');
    expect(r.status).toBe(302);
    expect(r.headers.get('content-security-policy')).toBeNull();
    expect(t.cliques()).toHaveLength(1);
  });
});
