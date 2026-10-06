// Rotas autenticadas do Telegram (Canais > Telegram). A conta vem SEMPRE de contaDaRequisicao(c).

import { Hono } from 'hono';
import { contaDaRequisicao, type ComConta } from '../conta';
import { cifrar, decifrar } from '../cripto';
import {
  botEmOutraConta,
  canalTelegram,
  destino as buscarDestino,
  limparCanalTelegram,
  salvarCanalTelegram,
  salvarDestinoTelegram,
  type Db,
} from '../db';
import { ErroTelegram, idDoBot, type ChamarTelegram, type Chat, type ChatMember, type Usuario } from './api';
import { podePostar } from './chatMember';
import { enviarParaDestino, traduzirErro } from './envio';
import { gerarSegredo, hashSegredo } from './segredo';
import { LimiteTeste, mensagemDeTeste } from './teste';

export interface DepsTelegram {
  db: Db;
  chamar: ChamarTelegram;
  chave: Buffer;
  /** Base pública do worker, ex.: https://api.intelligentflow.app.br */
  urlPublica: string;
  limiteTeste: LimiteTeste;
  agora: () => number;
}

const FORMATO_TOKEN = /^\d{5,}:[A-Za-z0-9_-]{30,}$/;

/** Contexto da cifragem: o token só decifra na linha da própria conta. */
export const contextoToken = (contaId: string) => `channel_telegram.token:${contaId}`;

/** "@canal", "canal", "t.me/canal", "https://t.me/canal" ou "-100123..." → valor para chat_id. */
export function normalizarChat(entrada: string): string | null {
  const s = entrada.trim();
  if (/^-?\d{5,}$/.test(s)) return s;
  const m = /^(?:https?:\/\/)?(?:t\.me\/|telegram\.me\/)?@?([A-Za-z][A-Za-z0-9_]{3,31})\/?$/.exec(s);
  return m ? `@${m[1]}` : null;
}

export function rotasTelegram(deps: DepsTelegram): Hono<ComConta> {
  const app = new Hono<ComConta>();

  async function tokenDaConta(contaId: string): Promise<string | null> {
    const canal = await canalTelegram(deps.db, contaId);
    return canal?.token ? decifrar(canal.token, deps.chave, contextoToken(contaId)) : null;
  }

  // Colar token → getMe → setWebhook → grava token cifrado.
  app.post('/telegram/conectar', async (c) => {
    const contaId = contaDaRequisicao(c);
    const corpo = (await c.req.json().catch(() => ({}))) as { token?: unknown };
    const token = typeof corpo.token === 'string' ? corpo.token.trim() : '';
    if (!FORMATO_TOKEN.test(token)) {
      return c.json({ ok: false, erro: 'Token em formato inválido. Ele é parecido com 123456789:AAH... e vem do @BotFather.' }, 400);
    }

    let bot: Usuario;
    try {
      bot = await deps.chamar<Usuario>(token, 'getMe');
    } catch (e) {
      if (e instanceof ErroTelegram && (e.codigo === 401 || e.codigo === 404)) {
        return c.json({ ok: false, erro: 'O Telegram recusou esse token. Confira no @BotFather e cole de novo.' }, 400);
      }
      throw e;
    }
    if (!bot.is_bot || !bot.username) return c.json({ ok: false, erro: 'Esse token não é de um bot.' }, 400);
    if (await botEmOutraConta(deps.db, contaId, bot.username)) {
      return c.json({ ok: false, erro: `O bot @${bot.username} já está conectado em outra conta.` }, 409);
    }

    // Trocando de bot: tira o webhook do bot antigo (melhor esforço).
    const antigo = await tokenDaConta(contaId).catch(() => null);
    if (antigo && antigo !== token) await deps.chamar(antigo, 'deleteWebhook').catch(() => undefined);

    const segredo = gerarSegredo();
    try {
      await deps.chamar(token, 'setWebhook', {
        url: `${deps.urlPublica}/tg/${contaId}`,
        secret_token: segredo,
        allowed_updates: ['my_chat_member'],
        drop_pending_updates: true,
      });
    } catch (e) {
      if (e instanceof ErroTelegram) return c.json({ ok: false, erro: `Não consegui ligar o webhook: ${traduzirErro(e)}` }, 502);
      throw e;
    }

    try {
      await salvarCanalTelegram(deps.db, contaId, {
        botUsername: bot.username,
        token: cifrar(token, deps.chave, contextoToken(contaId)),
        webhookSecretHash: hashSegredo(segredo),
      });
    } catch (e) {
      await deps.chamar(token, 'deleteWebhook').catch(() => undefined);
      throw e;
    }
    return c.json({ ok: true, bot_username: bot.username });
  });

  // Desconectar: deleteWebhook + apaga token. Os destinos ficam (histórico).
  app.post('/telegram/desconectar', async (c) => {
    const contaId = contaDaRequisicao(c);
    const token = await tokenDaConta(contaId).catch(() => null);
    if (token) await deps.chamar(token, 'deleteWebhook', { drop_pending_updates: true }).catch(() => undefined);
    await limparCanalTelegram(deps.db, contaId);
    return c.json({ ok: true });
  });

  // Adicionar por @canal ou chat_id → getChat + getChatMember(bot).
  app.post('/telegram/destinos', async (c) => {
    const contaId = contaDaRequisicao(c);
    const corpo = (await c.req.json().catch(() => ({}))) as { chat?: unknown };
    const chat = typeof corpo.chat === 'string' ? normalizarChat(corpo.chat) : null;
    if (!chat) {
      return c.json({ ok: false, erro: 'Informe o @ do canal/grupo público (ex.: @meucanal) ou o chat_id (ex.: -1001234567890).' }, 400);
    }
    const token = await tokenDaConta(contaId);
    if (!token) return c.json({ ok: false, erro: 'Conecte o bot primeiro.' }, 400);

    let info: Chat;
    let membro: ChatMember;
    try {
      info = await deps.chamar<Chat>(token, 'getChat', { chat_id: chat });
      membro = await deps.chamar<ChatMember>(token, 'getChatMember', { chat_id: info.id, user_id: idDoBot(token) });
    } catch (e) {
      if (e instanceof ErroTelegram && (e.codigo === 400 || e.codigo === 403)) {
        return c.json(
          { ok: false, erro: 'Não achei esse grupo/canal pelo bot. Confira o @ ou o chat_id e se o bot já foi adicionado nele.' },
          404,
        );
      }
      if (e instanceof ErroTelegram) return c.json({ ok: false, erro: traduzirErro(e) }, 502);
      throw e;
    }

    const pode = podePostar(info, membro);
    if (!pode.ok) return c.json({ ok: false, erro: pode.erro }, 400);
    const d = await salvarDestinoTelegram(deps.db, contaId, {
      chatId: String(info.id),
      nome: info.title ?? (info.username ? `@${info.username}` : String(info.id)),
      admin: pode.admin,
    });
    return c.json({ ok: true, destino: d });
  });

  // Mensagem de teste por destino (1 a cada 10 s por conta).
  app.post('/telegram/destinos/:id/teste', async (c) => {
    const contaId = contaDaRequisicao(c);
    const d = await buscarDestino(deps.db, contaId, c.req.param('id')).catch(() => null);
    if (!d || d.channel !== 'telegram') return c.json({ ok: false, erro: 'Destino não encontrado.' }, 404);
    if (!d.active) return c.json({ ok: false, erro: 'Esse destino está inativo. Adicione o bot de novo ao grupo/canal.' }, 400);

    const espera = deps.limiteTeste.tentar(contaId, deps.agora());
    if (espera > 0) {
      return c.json({ ok: false, erro: `Aguarde ${Math.ceil(espera / 1000)} s para enviar outro teste.` }, 429);
    }
    const token = await tokenDaConta(contaId);
    if (!token) return c.json({ ok: false, erro: 'Conecte o bot primeiro.' }, 400);

    const r = await enviarParaDestino({ db: deps.db, chamar: deps.chamar, contaId, token }, d, { texto: mensagemDeTeste() });
    if (!r.ok) return c.json({ ok: false, erro: r.erro, destino_desativado: r.destinoDesativado }, 502);
    return c.json({ ok: true });
  });

  return app;
}
