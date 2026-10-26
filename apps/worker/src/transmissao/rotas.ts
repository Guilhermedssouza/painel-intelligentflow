// Rotas da Transmissão (painel). A lista o painel lê direto do Supabase (RLS: só membro da conta); criar, cancelar e
// excluir passam por aqui (o navegador não grava em broadcasts: migration 0012).
//
// POST   /transmissoes              { text, destination_ids?, scheduled_at?, interval_seconds? }  → agenda ou envia agora
// POST   /transmissoes/:id/cancelar  agendada → cancelada
// DELETE /transmissoes/:id           qualquer uma que não esteja 'enviando'

import { validarTransmissao } from '@intelligentflow/core';
import { Hono } from 'hono';
import { contaDaRequisicao, type ComConta } from '../conta';
import { checar } from '../db';
import { ehUuid } from '../uuid';
import { destinosAtivosTransmissao, executarTransmissao, type DepsTransmissao, type LinhaTransmissao } from './servico';

const COLUNAS = 'id, account_id, text, destination_ids, scheduled_at, interval_seconds, status';

export function rotasTransmissao(deps: DepsTransmissao): Hono<ComConta> {
  const app = new Hono<ComConta>();

  app.post('/transmissoes', async (c) => {
    const contaId = contaDaRequisicao(c);
    const corpo = await c.req.json().catch(() => null);
    const ativos = await destinosAtivosTransmissao(deps.db, contaId);
    const v = validarTransmissao(corpo, {
      destinosTelegramAtivos: new Set(ativos.filter((d) => d.channel === 'telegram').map((d) => d.id)),
      destinosWhatsappAtivos: new Set(ativos.filter((d) => d.channel === 'whatsapp').map((d) => d.id)),
      agoraMs: deps.agora(),
    });
    if (!v.ok) return c.json({ ok: false, erro: v.erros[0], erros: v.erros }, 400);

    const agora = !v.dados.scheduled_at;
    const r = await deps.db
      .from('broadcasts')
      .insert({
        account_id: contaId,
        text: v.dados.text,
        destination_ids: v.dados.destination_ids,
        scheduled_at: v.dados.scheduled_at,
        interval_seconds: v.dados.interval_seconds,
        status: agora ? 'enviando' : 'agendada',
        results: [],
      })
      .select(COLUNAS);
    const t = (checar(r) as LinhaTransmissao[])[0]!;
    if (agora) (deps.segundoPlano ?? ((p) => void p))(executarTransmissao(deps, t));
    return c.json({ ok: true, transmissao: { id: t.id, status: t.status } });
  });

  app.post('/transmissoes/:id/cancelar', async (c) => {
    const contaId = contaDaRequisicao(c);
    const id = c.req.param('id');
    if (!ehUuid(id)) return c.json({ ok: false, erro: 'Transmissão não encontrada.' }, 404);
    const r = await deps.db.from('broadcasts').update({ status: 'cancelada' }).eq('account_id', contaId).eq('id', id).eq('status', 'agendada').select('id');
    if ((checar(r) as unknown[]).length === 0) return c.json({ ok: false, erro: 'Só dá para cancelar transmissão agendada que ainda não começou.' }, 409);
    return c.json({ ok: true });
  });

  app.delete('/transmissoes/:id', async (c) => {
    const contaId = contaDaRequisicao(c);
    const id = c.req.param('id');
    if (!ehUuid(id)) return c.json({ ok: false, erro: 'Transmissão não encontrada.' }, 404);
    const r = await deps.db.from('broadcasts').delete().eq('account_id', contaId).eq('id', id).neq('status', 'enviando').select('id');
    if ((checar(r) as unknown[]).length === 0) return c.json({ ok: false, erro: 'Transmissão não encontrada ou ainda enviando.' }, 409);
    return c.json({ ok: true });
  });

  return app;
}
