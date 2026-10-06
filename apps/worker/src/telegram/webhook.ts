// POST /tg/:accountId — webhook do Telegram. Rota pública, sem JWT:
// a conta vem da URL e é autenticada pelo header X-Telegram-Bot-Api-Secret-Token daquela conta.

import { Hono } from 'hono';
import { desativarDestinoTelegram, rebaixarDestinoTelegram, salvarDestinoTelegram, telegramPorConta, type Db } from '../db';
import type { Update } from './api';
import { interpretarUpdate } from './chatMember';
import { segredoConfere } from './segredo';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function rotasWebhook(deps: { db: Db }): Hono {
  const app = new Hono();

  app.post('/tg/:accountId', async (c) => {
    const contaId = c.req.param('accountId');
    const header = c.req.header('x-telegram-bot-api-secret-token');
    // Mesma resposta para conta inexistente e segredo errado: não revela quais contas existem.
    if (!header || !UUID.test(contaId)) return c.json({ ok: false }, 401);
    const canal = await telegramPorConta(deps.db, contaId);
    if (!canal || !segredoConfere(header, canal.webhook_secret)) return c.json({ ok: false }, 401);

    const update = (await c.req.json().catch(() => null)) as Update | null;
    if (!update) return c.json({ ok: true }); // corpo inválido: responde 200 para o Telegram não reenviar

    const acao = interpretarUpdate(update);
    if (acao.tipo === 'ativar') await salvarDestinoTelegram(deps.db, contaId, acao);
    else if (acao.tipo === 'desativar') await desativarDestinoTelegram(deps.db, contaId, acao.chatId);
    else if (acao.tipo === 'rebaixar') await rebaixarDestinoTelegram(deps.db, contaId, acao.chatId);
    return c.json({ ok: true });
  });

  return app;
}
