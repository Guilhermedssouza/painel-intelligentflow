// POST /wa/webhook/:accountId — webhook da instância da Evolution (rede interna: http://if-worker:3000).
// Rota sem JWT: a conta vem da URL e é autenticada pelo header x-if-webhook-secret daquela conta
// (segredo aleatório por conta, guardado cifrado em channel_whatsapp). A Evolution 2.3.7 manda os
// headers configurados em webhook.headers em todo evento (webhook.controller.ts da tag).
//
// Respostas: 401 sem segredo / segredo errado / conta inexistente (mesma resposta, não revela contas);
// 403 evento de instância que não é a da conta. A Evolution não reenvia 401/403
// (WEBHOOK_RETRY_NON_RETRYABLE_STATUS_CODES). Evento não usado → 200.

import { Hono } from 'hono';
import { decifrar } from '../cripto';
import { atualizarStatusWa, whatsappPorConta, type Db } from '../db';
import { hashSegredo, segredoConfere } from '../telegram/segredo';
import { HEADER_SEGREDO_WA } from './evolution';
import { interpretarEventoWa } from './eventos';
import type { CacheQr } from './qr';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Contexto da cifragem: o segredo só decifra na linha da própria conta. */
export const contextoSegredoWa = (contaId: string) => `channel_whatsapp.webhook_secret:${contaId}`;

export function rotasWebhookWa(deps: { db: Db; chave: Buffer; qrs: CacheQr; agora: () => number }): Hono {
  const app = new Hono();

  app.post('/wa/webhook/:accountId', async (c) => {
    const contaId = c.req.param('accountId');
    const header = c.req.header(HEADER_SEGREDO_WA);
    if (!header || !UUID.test(contaId)) return c.json({ ok: false }, 401);

    const canal = await whatsappPorConta(deps.db, contaId);
    let segredo: string | null = null;
    try {
      segredo = canal?.segredo ? decifrar(canal.segredo, deps.chave, contextoSegredoWa(contaId)) : null;
    } catch {
      segredo = null; // chave trocada ou linha adulterada: recusa
    }
    // Compara os SHA-256 em tempo constante (segredoConfere usa timingSafeEqual).
    if (!canal || !segredo || !segredoConfere(header, hashSegredo(segredo))) return c.json({ ok: false }, 401);

    const corpo = await c.req.json().catch(() => null);
    const acao = interpretarEventoWa(corpo, canal.instancia);
    if (acao.tipo === 'recusar') {
      console.warn(`[worker] webhook WA recusado para a conta ${contaId}: ${acao.motivo}`);
      return c.json({ ok: false }, 403);
    }
    if (acao.tipo === 'qr') {
      deps.qrs.guardar(contaId, acao, deps.agora());
      if (canal.status !== 'conectando') await atualizarStatusWa(deps.db, contaId, { status: 'conectando' });
    } else if (acao.tipo === 'qr_esgotado') {
      deps.qrs.limpar(contaId);
    } else if (acao.tipo === 'estado') {
      if (acao.status !== 'conectando') deps.qrs.limpar(contaId);
      // Sem acesso ao WhatsApp a Evolution reconecta em loop e manda dezenas de "connecting" por segundo
      // (visto com a 2.3.7): só grava quando o status muda, ou ao conectar (número, nome e foto).
      if (acao.status !== canal.status || acao.status === 'conectado') await atualizarStatusWa(deps.db, contaId, acao);
    }
    return c.json({ ok: true });
  });

  return app;
}
