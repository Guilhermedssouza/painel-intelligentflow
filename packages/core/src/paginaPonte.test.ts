import { describe, expect, it } from 'vitest';
import { renderizarPaginaPonte, TEMA_PONTE_PADRAO, temaDaPagina, validarPaginaPonte, type PaginaPonte } from './paginaPonte';

const base: PaginaPonte = { title: 'Ofertas BR', body: 'Linha 1\nLinha 2\n\nSegundo parágrafo', image_url: null, button_text: 'Entrar no grupo', theme: {}, meta_pixel_id: null, ga_id: null };
const render = (p: Partial<PaginaPonte> = {}, o: Partial<Parameters<typeof renderizarPaginaPonte>[1]> = {}) =>
  renderizarPaginaPonte({ ...base, ...p }, { urlBotao: '/canal/entrar', urlDaPagina: 'https://go.exemplo.invalid/canal', ...o });

describe('renderizarPaginaPonte', () => {
  it('monta página completa: título, parágrafos, <br>, botão, noindex, viewport, sem fonte externa', () => {
    const h = render();
    expect(h.startsWith('<!doctype html>')).toBe(true);
    expect(h).toContain('<title>Ofertas BR</title>');
    expect(h).toContain('<p>Linha 1<br>Linha 2</p><p>Segundo parágrafo</p>');
    expect(h).toContain('href="/canal/entrar"');
    expect(h).toContain('>Entrar no grupo</a>');
    expect(h).toContain('<meta name="robots" content="noindex">');
    expect(h).toContain('name="viewport"');
    expect(h).not.toMatch(/fonts\.googleapis|<link /);
    expect(h).not.toContain('<script'); // sem pixel, sem script
  });

  it('Open Graph: título, descrição (começo do texto) e imagem', () => {
    const h = render({ image_url: 'https://img.exemplo.invalid/a.jpg', body: 'x'.repeat(300) });
    expect(h).toContain('<meta property="og:title" content="Ofertas BR">');
    expect(h).toContain(`<meta property="og:description" content="${'x'.repeat(157)}...">`);
    expect(h).toContain('<meta property="og:image" content="https://img.exemplo.invalid/a.jpg">');
    expect(h).toContain('<meta property="og:url" content="https://go.exemplo.invalid/canal">');
    expect(h).toContain('<img src="https://img.exemplo.invalid/a.jpg" alt="Ofertas BR" loading="lazy">');
  });

  it('sem texto, a descrição é o título; sem imagem, nada de og:image nem <img>', () => {
    const h = render({ body: '' });
    expect(h).toContain('<meta property="og:description" content="Ofertas BR">');
    expect(h).not.toContain('og:image');
    expect(h).not.toContain('<img');
  });

  it('ESCAPE: título, texto e botão com <script> e aspas não viram HTML', () => {
    const h = render({ title: '<script>alert(1)</script>', body: '"><img src=x onerror=alert(2)>', button_text: `</a><script>x</script>'"` });
    expect(h).not.toContain('<script>alert');
    expect(h).not.toContain('<img src=x');
    expect(h).not.toContain('<script>x');
    expect(h).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(h).toContain('&quot;&gt;&lt;img src=x onerror=alert(2)&gt;');
    expect(h).not.toMatch(/<img/i);
  });

  it('ESCAPE em atributo: image_url com aspas não escapa do atributo', () => {
    const h = render({ image_url: 'https://x.invalid/a.jpg?q="><img onerror=alert(1)>' });
    expect(h.match(/<img/g)).toHaveLength(1); // só a nossa
    expect(h).not.toContain('"><img');
    expect(h).toMatch(/<img src="https:\/\/x\.invalid\/a\.jpg\?q=[^" <>]*" alt=/);
  });

  it('imagem javascript:/http:/data: não entra', () => {
    for (const u of ['javascript:alert(1)', 'http://x.invalid/a.jpg', 'data:image/png;base64,AAAA', 'https://u:p@x.invalid/a.jpg']) {
      const h = render({ image_url: u });
      expect(h).not.toContain('<img');
      expect(h).not.toContain('og:image');
    }
  });

  it('urlBotao perigosa vira "#"; relativa e https passam; // é recusada', () => {
    expect(render({}, { urlBotao: 'javascript:alert(1)' })).toContain('href="#"');
    expect(render({}, { urlBotao: '//evil.invalid' })).toContain('href="#"');
    expect(render({}, { urlBotao: 'data:text/html,x' })).toContain('href="#"');
    expect(render({}, { urlBotao: 'https://t.me/x' })).toContain('href="https://t.me/x"');
    expect(render({}, { urlBotao: '#' })).toContain('href="#"');
  });

  it('tema: só #RRGGBB; inválido usa o padrão (nada de CSS injetado)', () => {
    const h = render({ theme: { fundo: '#112233', texto: 'red;}</style><script>x</script>', botao: 'url(x)', textoBotao: '#abc' } });
    expect(h).toContain('background:#112233');
    expect(h).toContain(`color:${TEMA_PONTE_PADRAO.texto}`);
    expect(h).toContain(`background:${TEMA_PONTE_PADRAO.botao}`);
    expect(h).not.toContain('<script>x');
    expect(temaDaPagina(null)).toEqual(TEMA_PONTE_PADRAO);
    expect(TEMA_PONTE_PADRAO.botao).toBe('#3B82F6');
  });

  it('pixel Meta válido: PageView, Lead no clique, ID só no init', () => {
    const h = render({ meta_pixel_id: '1234567890' });
    expect(h).toContain("fbq('init','1234567890')");
    expect(h).toContain("fbq('track','PageView')");
    expect(h).toContain("fbq('track','Lead')");
    expect(h).toContain('https://connect.facebook.net/en_US/fbevents.js');
  });

  it('GA4 válido: gtag com o ID', () => {
    const h = render({ ga_id: 'G-AB12CD34' });
    expect(h).toContain('googletagmanager.com/gtag/js?id=G-AB12CD34');
    expect(h).toContain("gtag('config','G-AB12CD34')");
  });

  it('ID de pixel/GA inválido NUNCA entra no script (mesmo vindo direto do banco)', () => {
    for (const id of ["123'); alert(1);//", '12a45', '1234', '1'.repeat(21), '</script><script>x']) {
      const h = render({ meta_pixel_id: id });
      expect(h).not.toContain('<script');
    }
    for (const id of ["G-AB'); alert(1)", 'g-abcd', 'G-AB', 'UA-12345', 'G-' + 'A'.repeat(16)]) {
      const h = render({ ga_id: id });
      expect(h).not.toContain('<script');
    }
  });

  it('prévia: pixelLigado=false remove os scripts mesmo com IDs válidos', () => {
    expect(render({ meta_pixel_id: '1234567890', ga_id: 'G-ABCD1234' }, { pixelLigado: false })).not.toContain('<script');
  });
});

describe('validarPaginaPonte', () => {
  const ok = { title: ' Ofertas ', body: 'Oi', button_text: 'Vem', image_url: 'https://x.invalid/a.png', theme: { fundo: '#000000' }, meta_pixel_id: '12345', ga_id: 'g-abcd1234' };

  it('aceita e normaliza', () => {
    const r = validarPaginaPonte(ok);
    expect(r).toMatchObject({ ok: true, valor: { title: 'Ofertas', body: 'Oi', button_text: 'Vem', image_url: 'https://x.invalid/a.png', meta_pixel_id: '12345', ga_id: 'G-ABCD1234' } });
    expect(r.ok && r.valor.theme).toEqual({ ...TEMA_PONTE_PADRAO, fundo: '#000000' });
  });

  it('botão padrão, texto e opcionais vazios', () => {
    const r = validarPaginaPonte({ title: 'A' });
    expect(r).toMatchObject({ ok: true, valor: { body: '', button_text: 'Entrar no grupo', image_url: null, meta_pixel_id: null, ga_id: null } });
  });

  it.each([
    [{ title: '' }, 'título'],
    [{ title: 'a'.repeat(81) }, 'título'],
    [{ title: 'A', body: 'a'.repeat(601) }, 'texto'],
    [{ title: 'A', button_text: '   ' }, 'botão'],
    [{ title: 'A', button_text: 'a'.repeat(31) }, 'botão'],
    [{ title: 'A', image_url: 'javascript:alert(1)' }, 'imagem'],
    [{ title: 'A', image_url: 'http://x.invalid/a.png' }, 'imagem'],
    [{ title: 'A', image_url: 'https://x.invalid/' + 'a'.repeat(500) }, 'imagem'],
    [{ title: 'A', theme: { fundo: 'red' } }, 'Cor'],
    [{ title: 'A', theme: { botao: '#12345' } }, 'Cor'],
    [{ title: 'A', meta_pixel_id: '12a45' }, 'pixel'],
    [{ title: 'A', meta_pixel_id: '1234' }, 'pixel'],
    [{ title: 'A', ga_id: 'UA-1234' }, 'Analytics'],
    [{ title: 'A', ga_id: 'G-AB' }, 'Analytics'],
  ])('recusa %j', (corpo, trecho) => {
    const r = validarPaginaPonte(corpo);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toContain(trecho);
  });

  it('recusa corpo que não é objeto', () => {
    expect(validarPaginaPonte(null).ok).toBe(false);
    expect(validarPaginaPonte([]).ok).toBe(false);
  });
});
