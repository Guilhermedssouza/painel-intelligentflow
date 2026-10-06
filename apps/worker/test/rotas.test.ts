import { describe, expect, it } from 'vitest';
import { decifrar, deBytea } from '../src/cripto';
import { ErroTelegram } from '../src/telegram/api';
import { contextoToken, normalizarChat } from '../src/telegram/rotas';
import { segredoConfere } from '../src/telegram/segredo';
import { A, DESTINO_A, TOKEN_A, cenario } from './cenario';

const TOKEN_NOVO = '3333333:CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC_c';
const BOT_NOVO = { id: 3333333, is_bot: true, username: 'bot_novo', first_name: 'Bot' };
const json = async (r: Response) => (await r.json()) as { ok: boolean; erro?: string; bot_username?: string };

describe('conectar', () => {
  it('getMe → setWebhook com segredo e my_chat_member → grava token cifrado', async () => {
    const { pedir, tg, canal, chave } = cenario({ getMe: BOT_NOVO });
    const r = await pedir(A, 'POST', '/telegram/conectar', { token: `  ${TOKEN_NOVO} ` });
    expect(r.status).toBe(200);
    expect(await json(r)).toEqual({ ok: true, bot_username: 'bot_novo' });

    const set = tg.chamadas.find((c) => c.metodo === 'setWebhook')!;
    expect(set.token).toBe(TOKEN_NOVO);
    expect(set.params).toMatchObject({ url: `https://api.exemplo.invalid/tg/${A.conta}`, allowed_updates: ['my_chat_member'] });
    const segredo = set.params.secret_token as string;
    expect(segredo).toMatch(/^[A-Za-z0-9_-]{32,256}$/);

    const linha = canal(A.conta);
    expect(linha.status).toBe('conectado');
    expect(linha.bot_username).toBe('bot_novo');
    expect(JSON.stringify(linha)).not.toContain('CCCCCCCC'); // token não fica em texto puro
    expect(linha.webhook_secret).not.toBe(segredo); // só o hash
    expect(segredoConfere(segredo, linha.webhook_secret as string)).toBe(true);
    const token = decifrar(
      { ciphertext: deBytea(linha.token_ciphertext), iv: deBytea(linha.token_iv), tag: deBytea(linha.token_tag) },
      chave,
      contextoToken(A.conta),
    );
    expect(token).toBe(TOKEN_NOVO);
  });

  it('troca de bot: tira o webhook do bot antigo', async () => {
    const { pedir, tg } = cenario({ getMe: BOT_NOVO });
    await pedir(A, 'POST', '/telegram/conectar', { token: TOKEN_NOVO });
    expect(tg.chamadas.some((c) => c.metodo === 'deleteWebhook' && c.token === TOKEN_A)).toBe(true);
  });

  it('token em formato errado → 400 sem chamar o Telegram', async () => {
    const { pedir, tg } = cenario();
    const r = await pedir(A, 'POST', '/telegram/conectar', { token: 'abc' });
    expect(r.status).toBe(400);
    expect(tg.chamadas).toHaveLength(0);
  });

  it('token recusado pelo Telegram → 400 e não grava', async () => {
    const { pedir, canal } = cenario({ getMe: new ErroTelegram(401, 'Unauthorized') });
    const r = await pedir(A, 'POST', '/telegram/conectar', { token: TOKEN_NOVO });
    expect(r.status).toBe(400);
    expect((await json(r)).erro).toMatch(/BotFather/);
    expect(canal(A.conta).bot_username).toBe('bot_da_a');
  });

  it('bot já conectado em outra conta → 409', async () => {
    const { pedir, tg } = cenario({ getMe: { ...BOT_NOVO, username: 'bot_da_b' } });
    const r = await pedir(A, 'POST', '/telegram/conectar', { token: TOKEN_NOVO });
    expect(r.status).toBe(409);
    expect(tg.chamadas.some((c) => c.metodo === 'setWebhook')).toBe(false);
  });

  it('setWebhook falhou → 502 e não grava', async () => {
    const { pedir, canal } = cenario({ getMe: BOT_NOVO, setWebhook: new ErroTelegram(400, 'Bad Request: bad webhook') });
    const r = await pedir(A, 'POST', '/telegram/conectar', { token: TOKEN_NOVO });
    expect(r.status).toBe(502);
    expect(canal(A.conta).bot_username).toBe('bot_da_a');
  });
});

describe('desconectar', () => {
  it('deleteWebhook e apaga token e segredo', async () => {
    const { pedir, tg, canal } = cenario();
    const r = await pedir(A, 'POST', '/telegram/desconectar');
    expect(r.status).toBe(200);
    expect(tg.chamadas).toEqual([{ token: TOKEN_A, metodo: 'deleteWebhook', params: { drop_pending_updates: true } }]);
    expect(canal(A.conta)).toMatchObject({ token_ciphertext: null, token_iv: null, token_tag: null, webhook_secret: null, bot_username: null, status: 'desconectado' });
  });

  it('apaga o token mesmo se o Telegram falhar', async () => {
    const { pedir, canal } = cenario({ deleteWebhook: new ErroTelegram(401, 'Unauthorized') });
    expect((await pedir(A, 'POST', '/telegram/desconectar')).status).toBe(200);
    expect(canal(A.conta).token_ciphertext).toBeNull();
  });
});

describe('adicionar por @canal ou chat_id', () => {
  it('normaliza as formas aceitas', () => {
    expect(normalizarChat('@meucanal')).toBe('@meucanal');
    expect(normalizarChat('meucanal')).toBe('@meucanal');
    expect(normalizarChat('https://t.me/meucanal')).toBe('@meucanal');
    expect(normalizarChat('t.me/meucanal/')).toBe('@meucanal');
    expect(normalizarChat(' -1001234567890 ')).toBe('-1001234567890');
    expect(normalizarChat('https://t.me/+AbCdEf')).toBeNull(); // link de convite privado não serve
    expect(normalizarChat('a b')).toBeNull();
  });

  it('confere com getChatMember usando o id do bot', async () => {
    const { pedir, tg, banco } = cenario({
      getChat: { id: -100999, type: 'channel', title: 'Canal X' },
      getChatMember: { status: 'administrator', user: { id: 1111111, is_bot: true }, can_post_messages: true },
    });
    const r = await pedir(A, 'POST', '/telegram/destinos', { chat: '@canalx' });
    expect(r.status).toBe(200);
    expect(tg.chamadas.map((c) => [c.metodo, c.params])).toEqual([
      ['getChat', { chat_id: '@canalx' }],
      ['getChatMember', { chat_id: -100999, user_id: 1111111 }],
    ]);
    expect(banco.linhas('destinations').find((l) => l.external_id === '-100999')).toMatchObject({ name: 'Canal X', active: true });
  });

  it('bot sem permissão → 400 com erro claro e não grava', async () => {
    const { pedir, banco } = cenario({
      getChat: { id: -100999, type: 'channel', title: 'Canal X' },
      getChatMember: { status: 'member', user: { id: 1111111, is_bot: true } },
    });
    const r = await pedir(A, 'POST', '/telegram/destinos', { chat: '@canalx' });
    expect(r.status).toBe(400);
    expect((await json(r)).erro).toMatch(/administrador/);
    expect(banco.linhas('destinations')).toHaveLength(2);
  });

  it('chat que o bot não enxerga → 404', async () => {
    const { pedir } = cenario({ getChat: new ErroTelegram(400, 'Bad Request: chat not found') });
    const r = await pedir(A, 'POST', '/telegram/destinos', { chat: '@naoexiste' });
    expect(r.status).toBe(404);
  });

  it('sem bot conectado → 400', async () => {
    const { pedir, canal } = cenario();
    canal(A.conta).token_ciphertext = null;
    const r = await pedir(A, 'POST', '/telegram/destinos', { chat: '@canalx' });
    expect(r.status).toBe(400);
  });
});

describe('mensagem de teste', () => {
  it('envia o template Padrão com a oferta fictícia, em HTML', async () => {
    const { pedir, tg } = cenario({ sendMessage: { message_id: 1 } });
    const r = await pedir(A, 'POST', `/telegram/destinos/${DESTINO_A}/teste`);
    expect(r.status).toBe(200);
    const p = tg.chamadas[0]!.params;
    expect(p.parse_mode).toBe('HTML');
    expect(p.text).toContain('Mensagem de teste');
    expect(p.text).toContain('R$ 149,90');
    expect(p.text).not.toContain('R$ R$');
    expect(p.text).toContain('TESTE10');
  });

  it('no máximo 1 a cada 10 s por conta', async () => {
    let agora = 1_000_000;
    const { pedir, tg } = cenario({ sendMessage: { message_id: 1 } }, { agora: () => agora });
    expect((await pedir(A, 'POST', `/telegram/destinos/${DESTINO_A}/teste`)).status).toBe(200);
    agora += 9_000;
    const r = await pedir(A, 'POST', `/telegram/destinos/${DESTINO_A}/teste`);
    expect(r.status).toBe(429);
    expect((await json(r)).erro).toMatch(/1 s/);
    agora += 1_000;
    expect((await pedir(A, 'POST', `/telegram/destinos/${DESTINO_A}/teste`)).status).toBe(200);
    expect(tg.chamadas).toHaveLength(2);
  });

  it('o limite de uma conta não segura a outra', async () => {
    const { pedir } = cenario({ sendMessage: { message_id: 1 } }, { agora: () => 5 });
    expect((await pedir(A, 'POST', `/telegram/destinos/${DESTINO_A}/teste`)).status).toBe(200);
    expect((await pedir({ jwt: 'jwt-da-b' }, 'POST', '/telegram/destinos/db000000-0000-4000-a000-000000000002/teste')).status).toBe(200);
  });

  it('id que não é uuid → 404', async () => {
    const { pedir } = cenario();
    expect((await pedir(A, 'POST', '/telegram/destinos/abc/teste')).status).toBe(404);
  });

  it('destino inativo → 400 sem enviar', async () => {
    const { pedir, destino, tg } = cenario();
    destino(DESTINO_A).active = false;
    expect((await pedir(A, 'POST', `/telegram/destinos/${DESTINO_A}/teste`)).status).toBe(400);
    expect(tg.chamadas).toHaveLength(0);
  });
});
