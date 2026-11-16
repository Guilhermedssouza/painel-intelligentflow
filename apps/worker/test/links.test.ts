// Links Inteligentes (Fase 9A): redirecionador público + rotas autenticadas.
import { describe, expect, it } from 'vitest';
import { A, B, cenario } from './cenario';

const GO = 'go.exemplo.invalid';
const UA_CELULAR = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
const UA_WHATSAPP = 'WhatsApp/2.23.20.0 A';
const IP_SECRETO = '203.0.113.77';

function mundo(opcoes: Parameters<typeof cenario>[1] = {}) {
  const t = cenario({}, { linksHost: GO, ...opcoes });
  const cliques = () => t.banco.linhas('link_clicks');
  const criar = async (quem = A, corpo: Record<string, unknown> = {}) => {
    const r = await t.pedir(quem, 'POST', '/links', { name: 'Canal', slug: 'canal-ofertas', targets: [{ type: 'url', url: 'https://t.me/ofertasbr' }], ...corpo });
    return (await r.json()) as { ok: boolean; erro?: string; link: { id: string } };
  };
  const clicar = async (slug: string, headers: Record<string, string> = {}, query = '', host = GO) => {
    const r = await t.app.request(`http://${host}/${slug}${query}`, { headers: { 'user-agent': UA_CELULAR, 'x-real-ip': IP_SECRETO, ...headers } });
    await t.aguardarEnvios();
    return r;
  };
  return { ...t, cliques, criar, clicar };
}

describe('redirecionador', () => {
  it('302 para o destino, sem cache, e grava o clique', async () => {
    const t = mundo();
    await t.criar();
    const r = await t.clicar('canal-ofertas', { referer: 'https://instagram.com/' }, '?utm_source=instagram&utm_medium=bio&x=1');
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('https://t.me/ofertasbr');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('referrer-policy')).toBe('no-referrer-when-downgrade');
    expect(t.cliques()).toHaveLength(1);
    expect(t.cliques()[0]).toMatchObject({ utm: { utm_source: 'instagram', utm_medium: 'bio' }, referrer: 'https://instagram.com/', device: 'mobile', country: null });
  });

  it('NÃO grava IP: nem coluna, nem valor em lugar nenhum da linha', async () => {
    const t = mundo();
    await t.criar();
    await t.clicar('canal-ofertas', { 'x-forwarded-for': `${IP_SECRETO}, 10.0.0.1`, forwarded: `for=${IP_SECRETO}` });
    const linha = t.cliques()[0]!;
    expect(Object.keys(linha).sort()).toEqual(['clicked_at', 'country', 'device', 'id', 'kind', 'link_id', 'referrer', 'user_agent', 'utm']);
    expect(JSON.stringify(linha)).not.toContain(IP_SECRETO);
  });

  it('slug inexistente: 404 em HTML, sem revelar nada, sem gravar', async () => {
    const t = mundo();
    await t.criar();
    const r = await t.clicar('nao-existe');
    expect(r.status).toBe(404);
    expect(r.headers.get('content-type')).toContain('text/html');
    const html = await r.text();
    expect(html).toContain('Link não encontrado');
    expect(html).not.toContain('t.me');
    expect(t.cliques()).toHaveLength(0);
    expect((await t.clicar('API')).status).toBe(404); // reservada/ruim: nem consulta o banco
  });

  it('host errado: 404; outras rotas no host de links: 404; o host da API segue normal', async () => {
    const t = mundo();
    await t.criar();
    const noApi = await t.clicar('canal-ofertas', {}, '', 'api.exemplo.invalid');
    expect(noApi.status).not.toBe(302); // no host da API o slug não é rota (cai no 401 de sempre das rotas do painel)
    expect(noApi.headers.get('location')).toBeNull();
    expect(t.cliques()).toHaveLength(0);
    for (const caminho of ['health', 'links', 'tg/x', 'canal-ofertas/extra']) expect((await t.clicar(caminho)).status).toBe(404);
    expect((await t.app.request(`http://${GO}/canal-ofertas`, { method: 'POST' })).status).toBe(404);
    const saude = await t.app.request('http://api.exemplo.invalid/health');
    expect(saude.status).toBe(200);
  });

  it('Host pelo cabeçalho (como atrás do Nginx), com porta ignorada', async () => {
    const t = mundo();
    await t.criar();
    const r = await t.app.request('http://interno:3000/canal-ofertas', { headers: { host: `${GO}:443`, 'user-agent': UA_CELULAR } });
    expect(r.status).toBe(302);
  });

  it('sem LINKS_HOST o redirecionador fica desligado', async () => {
    const t = mundo({ linksHost: undefined });
    await t.criar();
    const r = await t.clicar('canal-ofertas');
    expect(r.status).not.toBe(302);
    expect(r.headers.get('location')).toBeNull();
    expect(t.cliques()).toHaveLength(0);
  });

  it('robô de prévia redireciona mas entra como bot e fica fora dos totais', async () => {
    const t = mundo();
    const { link } = await t.criar();
    await t.clicar('canal-ofertas', { 'user-agent': UA_WHATSAPP });
    await t.clicar('canal-ofertas', { 'user-agent': 'TelegramBot (like TwitterBot)' });
    await t.clicar('canal-ofertas', { 'user-agent': 'facebookexternalhit/1.1' });
    await t.clicar('canal-ofertas'); // gente
    expect(t.cliques().map((c) => c.device)).toEqual(['bot', 'bot', 'bot', 'mobile']);
    const lista = (await (await t.pedir(A, 'GET', '/links')).json()) as { links: { cliques: { hoje: number; sete_dias: number; total: number } }[] };
    expect(lista.links[0]!.cliques).toEqual({ hoje: 1, sete_dias: 1, total: 1 });
    const st = (await (await t.pedir(A, 'GET', `/links/${link.id}/stats`)).json()) as { total: number; por_dispositivo: { rotulo: string }[] };
    expect(st.total).toBe(1);
    expect(st.por_dispositivo.map((d) => d.rotulo)).toEqual(['mobile']);
  });

  it('falha ao gravar o clique não derruba nem atrasa o redirect (só vai para o log)', async () => {
    const t = mundo();
    await t.criar();
    const original = t.banco.from.bind(t.banco);
    t.banco.from = (tabela: string) => (tabela === 'link_clicks' ? { insert: () => Promise.reject(new Error('banco fora do ar')) } : original(tabela)) as never;
    const erros: string[] = [];
    const espia = console.error;
    console.error = (...a: unknown[]) => void erros.push(a.join(' '));
    try {
      const r = await t.clicar('canal-ofertas');
      expect(r.status).toBe(302);
      expect(r.headers.get('location')).toBe('https://t.me/ofertasbr');
    } finally {
      console.error = espia;
    }
    expect(erros.join('\n')).toContain('clique não gravado');
    expect(erros.join('\n')).not.toContain(IP_SECRETO);
  });

  it('erro devolvido pelo banco (sem exceção) também não derruba o redirect', async () => {
    const t = mundo();
    await t.criar();
    const original = t.banco.from.bind(t.banco);
    t.banco.from = (tabela: string) => (tabela === 'link_clicks' ? { insert: () => Promise.resolve({ data: null, error: { message: 'x' } }) } : original(tabela)) as never;
    const espia = console.error;
    console.error = () => undefined;
    try {
      expect((await t.clicar('canal-ofertas')).status).toBe(302);
    } finally {
      console.error = espia;
    }
  });

  it('o redirect não espera a gravação do clique', async () => {
    const t = mundo();
    await t.criar();
    const original = t.banco.from.bind(t.banco);
    t.banco.from = (tabela: string) => (tabela === 'link_clicks' ? { insert: () => new Promise(() => undefined) } : original(tabela)) as never;
    const r = await Promise.race([t.app.request(`http://${GO}/canal-ofertas`, { headers: { 'user-agent': UA_CELULAR } }), new Promise<string>((res) => setTimeout(() => res('travou'), 500))]);
    expect(r).not.toBe('travou');
    expect((r as Response).status).toBe(302);
  });

  it('UTM padrão do link entra no clique; a da requisição vence', async () => {
    const t = mundo();
    await t.criar(A, { utm: { utm_source: 'bio', utm_campaign: 'natal' } });
    await t.clicar('canal-ofertas');
    await t.clicar('canal-ofertas', {}, '?utm_source=story');
    expect(t.cliques()[0]!.utm).toEqual({ utm_source: 'bio', utm_campaign: 'natal' });
    expect(t.cliques()[1]!.utm).toEqual({ utm_source: 'story', utm_campaign: 'natal' });
  });

  it('UTM e referrer/UA são cortados', async () => {
    const t = mundo();
    await t.criar();
    await t.clicar('canal-ofertas', { referer: `https://x.com/${'r'.repeat(500)}`, 'user-agent': `${UA_CELULAR} ${'u'.repeat(500)}` }, `?utm_source=${'s'.repeat(300)}`);
    const c = t.cliques()[0]!;
    expect((c.utm as Record<string, string>).utm_source).toHaveLength(100);
    expect(String(c.referrer)).toHaveLength(300);
    expect(String(c.user_agent)).toHaveLength(300);
  });

  it('rotação aleatória sorteia entre os destinos; única usa sempre o primeiro', async () => {
    const alvos = [
      { type: 'url', url: 'https://t.me/a' },
      { type: 'url', url: 'https://t.me/b' },
      { type: 'url', url: 'https://t.me/c' },
    ];
    const sorteado = mundo({ aleatorio: () => 0.9 });
    await sorteado.criar(A, { targets: alvos, rotation: 'aleatorio' });
    expect((await sorteado.clicar('canal-ofertas')).headers.get('location')).toBe('https://t.me/c');
    const unico = mundo({ aleatorio: () => 0.9 });
    await unico.criar(A, { targets: alvos, rotation: 'unico' });
    expect((await unico.clicar('canal-ofertas')).headers.get('location')).toBe('https://t.me/a');
  });

  it('destino gravado fora da allowlist (dado velho/adulterado) NÃO vira redirect aberto', async () => {
    const t = mundo();
    await t.criar();
    t.banco.linhas('smart_links')[0]!.targets = [{ type: 'url', url: 'https://evil.example/phishing' }];
    const r = await t.clicar('canal-ofertas');
    expect(r.status).toBe(404);
    expect(r.headers.get('location')).toBeNull();
    t.banco.linhas('smart_links')[0]!.targets = 'lixo';
    expect((await t.clicar('canal-ofertas')).status).toBe(404);
  });

  it('limite de taxa por IP: 429 depois de N, outro IP não é afetado', async () => {
    const t = mundo({ limiteCliquesPorMinuto: 3 });
    await t.criar();
    const codigos: number[] = [];
    for (let i = 0; i < 5; i++) codigos.push((await t.clicar('canal-ofertas')).status);
    expect(codigos).toEqual([302, 302, 302, 429, 429]);
    expect(t.cliques()).toHaveLength(3);
    expect((await t.clicar('canal-ofertas', { 'x-real-ip': '198.51.100.9' })).status).toBe(302);
  });

  it('limite de taxa zera na janela seguinte', async () => {
    let agora = Date.UTC(2026, 9, 26, 12);
    const t = mundo({ limiteCliquesPorMinuto: 1, agora: () => agora });
    await t.criar();
    expect((await t.clicar('canal-ofertas')).status).toBe(302);
    expect((await t.clicar('canal-ofertas')).status).toBe(429);
    agora += 61_000;
    expect((await t.clicar('canal-ofertas')).status).toBe(302);
  });

  it('HEAD redireciona mas não conta clique', async () => {
    const t = mundo();
    await t.criar();
    const r = await t.app.request(`http://${GO}/canal-ofertas`, { method: 'HEAD', headers: { 'user-agent': UA_CELULAR } });
    await t.aguardarEnvios();
    expect(r.status).toBe(302);
    expect(t.cliques()).toHaveLength(0);
  });
});

describe('rotas autenticadas /links', () => {
  it('exige login', async () => {
    const t = mundo();
    expect((await t.pedir(null, 'GET', '/links')).status).toBe(401);
    expect((await t.pedir(null, 'POST', '/links', {})).status).toBe(401);
  });

  it('criar valida: slug, allowlist, rotação em breve, limites', async () => {
    const t = mundo();
    const alvo = [{ type: 'url', url: 'https://t.me/x' }];
    const ruim = async (extra: Record<string, unknown>) => {
      const r = await t.pedir(A, 'POST', '/links', { name: 'N', slug: 'bom-slug', targets: alvo, ...extra });
      expect(r.status).toBe(400);
      return ((await r.json()) as { erro: string }).erro;
    };
    expect(await ruim({ slug: 'api' })).toContain('reservado');
    expect(await ruim({ slug: 'Ab' })).toBeTruthy();
    expect(await ruim({ targets: [{ type: 'url', url: 'https://evil.com' }] })).toContain('não permitido');
    expect(await ruim({ targets: [{ type: 'url', url: 'https://go.intelligentflow.app.br/x' }] })).toContain('não permitido');
    expect(await ruim({ targets: [] })).toContain('pelo menos um');
    expect(await ruim({ targets: Array(6).fill(alvo[0]) })).toContain('no máximo 5');
    expect(await ruim({ rotation: 'enche_e_passa' })).toContain('em breve');
    expect(await ruim({ name: '' })).toContain('nome');
    expect(t.banco.linhas('smart_links')).toHaveLength(0);
  });

  it('slug duplicado → 409 com mensagem clara (mesmo entre contas)', async () => {
    const t = mundo();
    expect((await t.criar()).ok).toBe(true);
    const r = await t.pedir(B, 'POST', '/links', { name: 'Outro', slug: 'canal-ofertas', targets: [{ type: 'url', url: 'https://t.me/y' }] });
    expect(r.status).toBe(409);
    expect(((await r.json()) as { erro: string }).erro).toContain('já está em uso');
  });

  it('o account_id vem da sessão, nunca do corpo', async () => {
    const t = mundo();
    await t.criar(A, { account_id: B.conta });
    expect(t.banco.linhas('smart_links')[0]!.account_id).toBe(A.conta);
  });

  it('editar troca nome/destino/rotação mas o endereço fica', async () => {
    const t = mundo();
    const { link } = await t.criar();
    const r = await t.pedir(A, 'POST', `/links/${link.id}`, { name: 'Novo', slug: 'outro-slug', targets: [{ type: 'url', url: 'https://t.me/novo' }], rotation: 'aleatorio' });
    expect(r.status).toBe(200);
    expect(t.banco.linhas('smart_links')[0]).toMatchObject({ name: 'Novo', slug: 'canal-ofertas', rotation: 'aleatorio' });
    expect((await t.clicar('canal-ofertas')).headers.get('location')).toBe('https://t.me/novo');
  });

  it('conta A não lê, edita, apaga nem vê estatística dos links da conta B', async () => {
    const t = mundo();
    const { link: daB } = await t.criar(B, { slug: 'link-da-b' });
    await t.clicar('link-da-b');
    const lista = (await (await t.pedir(A, 'GET', '/links')).json()) as { links: unknown[] };
    expect(lista.links).toHaveLength(0);
    expect((await t.pedir(A, 'GET', `/links/${daB.id}/stats`)).status).toBe(404);
    expect((await t.pedir(A, 'POST', `/links/${daB.id}`, { name: 'x', targets: [{ type: 'url', url: 'https://t.me/x' }] })).status).toBe(404);
    expect((await t.pedir(A, 'DELETE', `/links/${daB.id}`)).status).toBe(404);
    expect(t.banco.linhas('smart_links')).toHaveLength(1);
    expect(t.banco.linhas('smart_links')[0]!.name).toBe('Canal');
    // e a B continua enxergando o seu
    expect(((await (await t.pedir(B, 'GET', '/links')).json()) as { links: unknown[] }).links).toHaveLength(1);
  });

  it('id que não é uuid → 404 (não 500)', async () => {
    const t = mundo();
    expect((await t.pedir(A, 'DELETE', '/links/abc')).status).toBe(404);
    expect((await t.pedir(A, 'GET', '/links/abc/stats')).status).toBe(404);
  });

  it('excluir apaga o link e o redirect passa a dar 404', async () => {
    const t = mundo();
    const { link } = await t.criar();
    expect((await t.pedir(A, 'DELETE', `/links/${link.id}`)).status).toBe(200);
    expect((await t.clicar('canal-ofertas')).status).toBe(404);
  });

  it('lista: cliques hoje / 7 dias / total no fuso de Brasília', async () => {
    const agora = Date.UTC(2026, 9, 26, 15); // 26/10 12:00 BRT
    const t = mundo({ agora: () => agora });
    const { link } = await t.criar();
    const k = (iso: string, device = 'mobile') => t.cliques().push({ id: Math.random(), link_id: link.id, clicked_at: iso, utm: null, device, kind: 'visita' });
    k('2026-10-26T14:00:00.000Z'); // hoje
    k('2026-10-26T02:59:00.000Z'); // 25/10 23:59 BRT → ontem
    k('2026-10-20T12:00:00.000Z'); // dentro dos 7 dias (20/10 é o dia -6)
    k('2026-10-19T12:00:00.000Z'); // fora
    k('2026-10-26T14:00:00.000Z', 'bot'); // robô
    const lista = (await (await t.pedir(A, 'GET', '/links')).json()) as { host: string; links: { cliques: unknown }[] };
    expect(lista.host).toBe(GO);
    expect(lista.links[0]!.cliques).toEqual({ hoje: 1, sete_dias: 3, total: 4 });
  });

  it('clique gravado pelo redirecionador entra como visita', async () => {
    const t = mundo();
    await t.criar();
    await t.clicar('canal-ofertas');
    expect(t.cliques()[0]!.kind).toBe('visita');
  });

  it('estatística: série de 7 dias, por origem e por dispositivo', async () => {
    const agora = Date.UTC(2026, 9, 26, 15);
    const t = mundo({ agora: () => agora });
    const { link } = await t.criar();
    const k = (iso: string, utm: unknown, device: string) => t.cliques().push({ id: Math.random(), link_id: link.id, clicked_at: iso, utm, device, kind: 'visita' });
    k('2026-10-26T14:00:00.000Z', { utm_source: 'instagram' }, 'mobile');
    k('2026-10-26T13:00:00.000Z', { utm_source: 'instagram' }, 'mobile');
    k('2026-10-25T13:00:00.000Z', null, 'desktop');
    k('2026-10-10T13:00:00.000Z', { utm_source: 'velho' }, 'desktop');
    const st = (await (await t.pedir(A, 'GET', `/links/${link.id}/stats`)).json()) as {
      serie: { rotulo: string; total: number }[];
      total: number;
      por_origem: unknown;
      por_dispositivo: unknown;
      truncado: boolean;
    };
    expect(st.serie).toHaveLength(7);
    expect(st.serie.at(-1)).toMatchObject({ rotulo: '26/10', total: 2 });
    expect(st.serie.at(-2)).toMatchObject({ rotulo: '25/10', total: 1 });
    expect(st.total).toBe(3);
    expect(st.por_origem).toEqual([{ rotulo: 'instagram', total: 2 }, { rotulo: '(sem origem)', total: 1 }]);
    expect(st.por_dispositivo).toEqual([{ rotulo: 'mobile', total: 2 }, { rotulo: 'desktop', total: 1 }]);
    expect(st.truncado).toBe(false);
  });
});
