import { describe, expect, it } from 'vitest';
import {
  contarPor,
  deviceDoUserAgent,
  escolherDestino,
  inicioDiaBrtIso,
  montarClique,
  TIPOS_CLIQUE,
  utmDaQuery,
  utmDoClique,
  validarDestino,
  validarDestinos,
  validarLink,
  validarSlug,
} from './links';

const url = (u: string) => ({ type: 'url', url: u });

describe('validarSlug', () => {
  it('aceita slug válido e normaliza para minúsculas', () => {
    expect(validarSlug('Ofertas-BR')).toEqual({ ok: true, valor: 'ofertas-br' });
  });
  it.each(['ab', 'a'.repeat(41), 'com espaço', 'açaí', '-ofertas', 'ofertas-', 'of_ertas', '', 'a/b'])('recusa %j', (s) => {
    expect(validarSlug(s).ok).toBe(false);
  });
  it.each(['api', 'admin', 'www', 'go', 'login', 'painel', 'app', 'static', 'assets', 'API'])('recusa reservada %s', (s) => {
    // "go", "l", "r" têm menos de 3 letras ou são reservados: de qualquer jeito não passam
    expect(validarSlug(s).ok).toBe(false);
  });
  it('recusa não-texto', () => {
    expect(validarSlug(123).ok).toBe(false);
    expect(validarSlug(null).ok).toBe(false);
  });
});

describe('validarDestino (allowlist anti-phishing)', () => {
  it.each([
    'https://chat.whatsapp.com/ABC123',
    'https://wa.me/5511999999999',
    'https://t.me/ofertasbr',
    'https://telegram.me/ofertasbr',
    'https://whatsapp.com/channel/xyz',
    'https://instagram.com/ofertas',
    'https://www.instagram.com/ofertas',
    'https://painel-intelligentflow.netlify.app/x',
    'https://painel.intelligentflow.app.br/x',
    'https://intelligentflow.apponline.app.br/x',
    'https://T.ME/ofertasbr',
  ])('aceita %s', (u) => {
    expect(validarDestino(url(u)).ok).toBe(true);
  });
  it.each([
    'https://evil.com/t.me',
    'https://t.me.evil.com/x',
    'https://evilt.me/x',
    'https://sub.t.me/x',
    'https://t.me@evil.com/x',
    'https://user:pw@t.me/x',
    'https://t.me:8443/x',
    'http://t.me/ofertasbr',
    'javascript:alert(1)',
    'https://go.intelligentflow.app.br/outro',
    'https://intelligentflow.app.br/x',
    'https://painel.intelligentflow.app.br.evil.com/x',
    'https://outro.painel.intelligentflow.app.br/x',
    'https://intelligentflow.apponline.app.br.evil.com/x',
    'https://outro.intelligentflow.apponline.app.br/x',
    'https://apponline.app.br/x',
    'https://shopee.com.br/produto',
    'https://mercadolivre.com.br/x',
    'ftp://t.me/x',
    't.me/ofertasbr',
    '',
  ])('recusa %s', (u) => {
    expect(validarDestino(url(u)).ok).toBe(false);
  });
  it('só aceita type url nesta fase', () => {
    expect(validarDestino({ type: 'wa_group', destination_id: 'x' }).ok).toBe(false);
    expect(validarDestino(null).ok).toBe(false);
  });
  it('limites: 1 a 5 destinos', () => {
    expect(validarDestinos([]).ok).toBe(false);
    expect(validarDestinos([url('https://t.me/a')]).ok).toBe(true);
    expect(validarDestinos(Array(5).fill(url('https://t.me/a'))).ok).toBe(true);
    expect(validarDestinos(Array(6).fill(url('https://t.me/a'))).ok).toBe(false);
    expect(validarDestinos('https://t.me/a').ok).toBe(false);
  });
  it('um destino ruim no meio derruba a lista e diz qual', () => {
    const r = validarDestinos([url('https://t.me/a'), url('https://evil.com/x')]);
    expect(r).toMatchObject({ ok: false });
    expect((r as { erro: string }).erro).toContain('Destino 2');
  });
});

describe('escolherDestino', () => {
  const l = ['a', 'b', 'c'];
  it('unico: sempre o primeiro, ignora o sorteio', () => {
    expect(escolherDestino(l, 'unico', 0.99)).toBe('a');
  });
  it('aleatorio: sorteio escolhe o índice', () => {
    expect(escolherDestino(l, 'aleatorio', 0)).toBe('a');
    expect(escolherDestino(l, 'aleatorio', 0.34)).toBe('b');
    expect(escolherDestino(l, 'aleatorio', 0.99)).toBe('c');
  });
  it('sorteio fora de [0,1) não estoura o índice', () => {
    expect(escolherDestino(l, 'aleatorio', 1)).toBe('c');
    expect(escolherDestino(l, 'aleatorio', -1)).toBe('a');
  });
  it('lista vazia → null; rotação desconhecida → primeiro', () => {
    expect(escolherDestino([], 'unico', 0)).toBeNull();
    expect(escolherDestino(l, 'enche_e_passa', 0.9)).toBe('a');
  });
});

describe('deviceDoUserAgent', () => {
  const casos: [string, string][] = [
    ['WhatsApp/2.23.20.0 A', 'bot'],
    ['TelegramBot (like TwitterBot)', 'bot'],
    ['facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', 'bot'],
    ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'bot'],
    ['Twitterbot/1.0', 'bot'],
    ['curl/8.4.0', 'bot'],
    ['', 'bot'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1', 'mobile'],
    ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36', 'mobile'],
    ['Mozilla/5.0 (Linux; Android 13) Instagram 300.0 Android', 'mobile'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36', 'desktop'],
  ];
  it.each(casos)('%s → %s', (ua, esperado) => {
    expect(deviceDoUserAgent(ua)).toBe(esperado);
  });
  it('null/undefined → bot', () => {
    expect(deviceDoUserAgent(null)).toBe('bot');
    expect(deviceDoUserAgent(undefined)).toBe('bot');
  });
});

describe('utmDaQuery / utmDoClique', () => {
  it('só as 5 chaves utm_*, cortadas em 100', () => {
    const q = new URLSearchParams({ utm_source: 'instagram', utm_term: 'x'.repeat(150), foo: 'bar', fbclid: 'zzz' });
    const r = utmDaQuery(q);
    expect(Object.keys(r).sort()).toEqual(['utm_source', 'utm_term']);
    expect(r.utm_term).toHaveLength(100);
  });
  it('ignora vazio, remove controle', () => {
    expect(utmDaQuery(new URLSearchParams('utm_source=&utm_medium=a%0Ab'))).toEqual({ utm_medium: 'ab' });
  });
  it('aceita objeto (padrão do link) e rejeita lixo', () => {
    expect(utmDaQuery({ utm_source: 'bio', utm_medium: 5, outro: 'x' })).toEqual({ utm_source: 'bio' });
    expect(utmDaQuery(null)).toEqual({});
  });
  it('padrão do link preenche só o que a requisição não trouxe', () => {
    const q = new URLSearchParams('utm_source=story');
    expect(utmDoClique(q, { utm_source: 'bio', utm_campaign: 'natal' })).toEqual({ utm_source: 'story', utm_campaign: 'natal' });
  });
  it('sem nada → null', () => {
    expect(utmDoClique(new URLSearchParams(), {})).toBeNull();
  });
});

describe('montarClique', () => {
  it('trunca referrer e UA, não tem campo de IP e country é null', () => {
    const c = montarClique({
      tipo: 'visita',
      query: new URLSearchParams('utm_source=ig'),
      utmPadrao: {},
      referrer: 'https://x.com/' + 'r'.repeat(400),
      userAgent: 'Mozilla/5.0 (iPhone) Mobile ' + 'u'.repeat(400),
    });
    expect(c.referrer).toHaveLength(300);
    expect(c.user_agent).toHaveLength(300);
    expect(c.device).toBe('mobile');
    expect(c.country).toBeNull();
    expect(Object.keys(c).sort()).toEqual(['country', 'device', 'kind', 'referrer', 'user_agent', 'utm']);
  });
  it('referrer vazio vira null', () => {
    expect(montarClique({ tipo: 'visita', query: new URLSearchParams(), utmPadrao: {}, referrer: '', userAgent: 'Chrome Windows' }).referrer).toBeNull();
  });
  it('grava o tipo pedido: visita ao link ou clique no botão da página ponte', () => {
    const base = { query: new URLSearchParams(), utmPadrao: {}, userAgent: 'Chrome Windows' };
    expect(montarClique({ ...base, tipo: 'visita' }).kind).toBe('visita');
    expect(montarClique({ ...base, tipo: 'botao' }).kind).toBe('botao');
    expect(TIPOS_CLIQUE).toEqual(['visita', 'botao']);
  });
});

describe('validarLink', () => {
  const base = { name: 'Canal', slug: 'canal-ofertas', targets: [url('https://t.me/ofertasbr')] };
  it('criar: aceita e normaliza', () => {
    const r = validarLink({ ...base, rotation: 'aleatorio', utm: { utm_source: 'bio' } }, { exigirSlug: true });
    expect(r).toMatchObject({ ok: true, dados: { slug: 'canal-ofertas', rotation: 'aleatorio', utm: { utm_source: 'bio' } } });
  });
  it('rotação padrão é unico', () => {
    expect(validarLink(base, { exigirSlug: true })).toMatchObject({ ok: true, dados: { rotation: 'unico' } });
  });
  it('enche_e_passa: erro "em breve"', () => {
    const r = validarLink({ ...base, rotation: 'enche_e_passa' }, { exigirSlug: true });
    expect(r).toMatchObject({ ok: false });
    expect((r as { erro: string }).erro).toContain('em breve');
  });
  it('recusa nome vazio, slug ruim, destino fora da allowlist, utm estranho', () => {
    expect(validarLink({ ...base, name: ' ' }, { exigirSlug: true }).ok).toBe(false);
    expect(validarLink({ ...base, slug: 'api' }, { exigirSlug: true }).ok).toBe(false);
    expect(validarLink({ ...base, targets: [url('https://evil.com')] }, { exigirSlug: true }).ok).toBe(false);
    expect(validarLink({ ...base, utm: { gclid: 'x' } }, { exigirSlug: true }).ok).toBe(false);
    expect(validarLink(null, { exigirSlug: true }).ok).toBe(false);
  });
  it('editar não exige slug', () => {
    expect(validarLink({ name: 'x', targets: base.targets }, { exigirSlug: false }).ok).toBe(true);
  });
});

describe('inicioDiaBrtIso / contarPor', () => {
  it('meia-noite de Brasília em UTC', () => {
    const agora = Date.parse('2026-10-26T02:00:00Z'); // 25/10 23:00 em Brasília
    expect(inicioDiaBrtIso(agora, 0)).toBe('2026-10-25T03:00:00.000Z');
    expect(inicioDiaBrtIso(agora, 6)).toBe('2026-10-19T03:00:00.000Z');
  });
  it('contarPor ordena e usa rótulo para vazio', () => {
    const r = contarPor([{ s: 'ig' }, { s: 'ig' }, { s: null }, { s: 'wa' }], (l) => l.s, '(sem origem)');
    expect(r).toEqual([
      { rotulo: 'ig', total: 2 },
      { rotulo: '(sem origem)', total: 1 },
      { rotulo: 'wa', total: 1 },
    ]);
  });
});
