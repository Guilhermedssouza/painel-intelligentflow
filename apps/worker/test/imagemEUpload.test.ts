// Plano B da foto: baixar a imagem (com trava contra endereço interno) e subir ao Telegram como arquivo;
// mídia do WhatsApp pela Evolution.

import { describe, expect, it, vi } from 'vitest';
import { LIMITE_IMAGEM_BYTES, criarBaixarImagem, urlDeImagemSegura } from '../src/envio/imagem';
import { ErroTelegram, criarUploadFotoTelegram } from '../src/telegram/api';
import { erroDeImagem } from '../src/telegram/envio';
import { criarApiEvolution } from '../src/whatsapp/evolution';
import { CHAVE_EVOLUTION, evolutionFalsa } from './evolutionFalsa';

describe('urlDeImagemSegura (o worker roda ao lado da Evolution e do Postgres)', () => {
  it.each(['https://cf.shopee.com.br/file/abc.jpg', 'https://ae01.alicdn.com/kf/S123.jpg_640x640.jpg', 'https://down-br.img.susercontent.com/file/x'])('aceita %s', (u) => {
    expect(urlDeImagemSegura(u)).not.toBeNull();
  });
  it.each([
    ['http (sem TLS)', 'http://cf.shopee.com.br/a.jpg'],
    ['IP v4', 'https://203.0.113.5/a.jpg'],
    ['IP interno', 'https://10.0.0.5/a.jpg'],
    ['IP v6', 'https://[::1]/a.jpg'],
    ['localhost', 'https://localhost/a.jpg'],
    ['nome interno do Docker (sem ponto)', 'https://evolution/a.jpg'],
    ['nome interno do Docker com porta', 'http://evolution:8080/manager'],
    ['sufixo interno', 'https://api.internal/a.jpg'],
    ['porta fora do padrão', 'https://cf.shopee.com.br:8443/a.jpg'],
    ['usuário na URL', 'https://user:pass@cf.shopee.com.br/a.jpg'],
    ['esquema file', 'file:///etc/passwd'],
    ['lixo', 'isso não é url'],
  ])('recusa %s', (_n, u) => {
    expect(urlDeImagemSegura(u)).toBeNull();
  });
});

describe('criarBaixarImagem', () => {
  const resp = (corpo: ConstructorParameters<typeof Response>[0], init: ResponseInit = {}) => new Response(corpo, { status: 200, headers: { 'content-type': 'image/jpeg' }, ...init });

  it('baixa a imagem e devolve bytes, tipo e nome', async () => {
    const f = vi.fn(async () => resp(new Uint8Array([1, 2, 3, 4])));
    const img = await criarBaixarImagem(f as unknown as typeof fetch)('https://cf.shopee.com.br/a.jpg');
    expect(Array.from(img.bytes)).toEqual([1, 2, 3, 4]);
    expect(img).toMatchObject({ tipo: 'image/jpeg', nome: 'oferta.jpg' });
  });

  it('não segue redirecionamento (redirect: error) e tem timeout', async () => {
    const f = vi.fn(async () => resp(new Uint8Array([1])));
    await criarBaixarImagem(f as unknown as typeof fetch)('https://cf.shopee.com.br/a.jpg');
    const init = (f.mock.calls[0] as unknown as [unknown, RequestInit])[1];
    expect(init.redirect).toBe('error');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    ['endereço interno: nem chama o fetch', 'https://evolution/a.jpg', () => resp(new Uint8Array([1])), /não permitido/],
    ['não é imagem', 'https://cf.shopee.com.br/a', () => resp('<html>', { headers: { 'content-type': 'text/html' } }), /não devolveu uma imagem/],
    ['HTTP 403 da loja', 'https://cf.shopee.com.br/a.jpg', () => resp(null, { status: 403 }), /HTTP 403/],
    ['vazia', 'https://cf.shopee.com.br/a.jpg', () => resp(new Uint8Array([])), /vazia/],
    ['grande demais (cabeçalho)', 'https://cf.shopee.com.br/a.jpg', () => resp(new Uint8Array([1]), { headers: { 'content-type': 'image/png', 'content-length': String(LIMITE_IMAGEM_BYTES + 1) } }), /grande demais/],
  ])('recusa: %s', async (_n, url, resposta, esperado) => {
    const f = vi.fn(async () => resposta());
    await expect(criarBaixarImagem(f as unknown as typeof fetch)(url)).rejects.toThrow(esperado);
    if (_n.startsWith('endereço interno')) expect(f).not.toHaveBeenCalled();
  });

  it('erro de rede vira mensagem sem vazar a exceção original', async () => {
    const f = vi.fn(async () => {
      throw new TypeError('fetch failed: getaddrinfo ENOTFOUND segredo.interno');
    });
    await expect(criarBaixarImagem(f as unknown as typeof fetch)('https://cf.shopee.com.br/a.jpg')).rejects.toThrow('não consegui baixar a imagem');
  });
});

describe('criarUploadFotoTelegram (multipart)', () => {
  const foto = { bytes: new Uint8Array([1, 2, 3]), tipo: 'image/jpeg', nome: 'oferta.jpg' };

  it('manda chat_id, legenda HTML e a foto como arquivo para o sendPhoto', async () => {
    let visto: { url: string; form: FormData } | null = null;
    const f = vi.fn(async (url: string, init: RequestInit) => {
      visto = { url, form: init.body as FormData };
      return Response.json({ ok: true, result: { message_id: 77 } });
    });
    const r = await criarUploadFotoTelegram(f as unknown as typeof fetch, 'https://tg.exemplo.invalid')('123:ABC', '-100111', foto, '<b>Oi</b>');
    expect(r).toEqual({ message_id: 77 });
    expect(visto!.url).toBe('https://tg.exemplo.invalid/bot123:ABC/sendPhoto');
    expect(visto!.form.get('chat_id')).toBe('-100111');
    expect(visto!.form.get('caption')).toBe('<b>Oi</b>');
    expect(visto!.form.get('parse_mode')).toBe('HTML');
    const arquivo = visto!.form.get('photo') as File;
    expect(arquivo.name).toBe('oferta.jpg');
    expect(arquivo.type).toBe('image/jpeg');
    expect(Array.from(new Uint8Array(await arquivo.arrayBuffer()))).toEqual([1, 2, 3]);
  });

  it('sem legenda: não manda caption nem parse_mode', async () => {
    let form!: FormData;
    const f = vi.fn(async (_u: string, init: RequestInit) => {
      form = init.body as FormData;
      return Response.json({ ok: true, result: { message_id: 1 } });
    });
    await criarUploadFotoTelegram(f as unknown as typeof fetch)('1:A', '-1', foto);
    expect(form.has('caption')).toBe(false);
    expect(form.has('parse_mode')).toBe(false);
  });

  it('erro do Telegram vira ErroTelegram com código e parâmetros (migrate_to_chat_id)', async () => {
    const f = vi.fn(async () => Response.json({ ok: false, error_code: 400, description: 'Bad Request: group chat was upgraded', parameters: { migrate_to_chat_id: -100999 } }, { status: 400 }));
    const e = await criarUploadFotoTelegram(f as unknown as typeof fetch)('1:A', '-1', foto).catch((x) => x);
    expect(e).toBeInstanceOf(ErroTelegram);
    expect(e).toMatchObject({ codigo: 400, parametros: { migrate_to_chat_id: -100999 } });
  });

  it('falha de rede: ErroTelegram código 0 sem o token na mensagem', async () => {
    const f = vi.fn(async () => {
      throw new TypeError('fetch failed https://api.telegram.org/bot123:SEGREDO/sendPhoto');
    });
    const e = (await criarUploadFotoTelegram(f as unknown as typeof fetch)('123:SEGREDO', '-1', foto).catch((x) => x)) as ErroTelegram;
    expect(e.codigo).toBe(0);
    expect(e.message).not.toContain('SEGREDO');
  });
});

describe('erroDeImagem: o que o Telegram recusa na imagem × o que é do chat/bot', () => {
  it.each([
    'Bad Request: wrong file identifier/HTTP URL specified',
    'Bad Request: failed to get HTTP URL content',
    'Bad Request: wrong type of the web page content',
    'Bad Request: IMAGE_PROCESS_FAILED',
    'Bad Request: PHOTO_INVALID_DIMENSIONS',
  ])('imagem: %s', (d) => expect(erroDeImagem(new ErroTelegram(400, d))).toBe(true));
  it.each([
    [400, 'Bad Request: chat not found'],
    [400, 'Bad Request: group chat was upgraded to a supergroup chat'],
    [400, 'Bad Request: message caption is too long'],
    [403, 'Forbidden: bot was kicked'],
    [429, 'Too Many Requests: retry after 5'],
    [401, 'Unauthorized'],
  ])('não é imagem: %s %s', (c, d) => expect(erroDeImagem(new ErroTelegram(c, d))).toBe(false));
  it('sem rede (código 0) conta como falha de imagem: o texto vai pelo mesmo caminho e mostra o erro real', () => {
    expect(erroDeImagem(new ErroTelegram(0, 'sem rede'))).toBe(true);
  });
});

describe('Evolution: enviarImagem (sendMedia)', () => {
  it('manda number, mediatype image, mimetype, media (URL), fileName e legenda; devolve o id da mensagem', async () => {
    const evo = evolutionFalsa();
    evo.criar('if-teste', 'open');
    const api = criarApiEvolution({ url: 'http://evolution:8080', apiKey: CHAVE_EVOLUTION, fetchFn: evo.fetchFn });
    const r = await api.enviarImagem('if-teste', '120363000000000001@g.us', { url: 'https://cf.shopee.com.br/file/a.png', legenda: 'Oi *mundo*' });
    expect(r).toEqual({ id: 'MEDIA1' });
    const c = evo.chamadas.at(-1)!;
    expect(c).toMatchObject({ metodo: 'POST', caminho: '/message/sendMedia/if-teste', apikey: CHAVE_EVOLUTION });
    expect(c.corpo).toEqual({ number: '120363000000000001@g.us', mediatype: 'image', mimetype: 'image/png', media: 'https://cf.shopee.com.br/file/a.png', fileName: 'oferta.png', caption: 'Oi *mundo*' });
  });

  it('sem legenda não manda caption; sem extensão conhecida usa jpeg', async () => {
    const evo = evolutionFalsa();
    evo.criar('if-teste', 'open');
    const api = criarApiEvolution({ url: 'http://evolution:8080', apiKey: CHAVE_EVOLUTION, fetchFn: evo.fetchFn });
    await api.enviarImagem('if-teste', 'x@g.us', { url: 'https://ae01.alicdn.com/kf/S123' });
    expect(evo.chamadas.at(-1)!.corpo).toMatchObject({ mimetype: 'image/jpeg', fileName: 'oferta.jpg' });
    expect(evo.chamadas.at(-1)!.corpo).not.toHaveProperty('caption');
  });
});
