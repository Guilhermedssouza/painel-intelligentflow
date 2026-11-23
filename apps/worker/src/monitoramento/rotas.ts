// Rota do Monitoramento (painel). Só leitura: os eventos chegam pelo webhook do WhatsApp e as fotos pelo tick.
//
// POST /monitoramento/resumo { destination_id?, dias? (7 | 30) } → grupos de WhatsApp da conta + resumo do escolhido (`resumo`)
// e os resumos de todos os períodos (`resumos`, indexados por dias), para a tela trocar de período sem nova chamada

import { PERIODOS_MONITORAMENTO } from '@intelligentflow/core';
import { Hono } from 'hono';
import { contaDaRequisicao, type ComConta } from '../conta';
import type { Db } from '../db';
import { gruposMonitorados, resumosDoGrupo } from './servico';

export function rotasMonitoramento(deps: { db: Db; agora: () => number }): Hono<ComConta> {
  const app = new Hono<ComConta>();

  app.post('/monitoramento/resumo', async (c) => {
    const contaId = contaDaRequisicao(c);
    const b = ((await c.req.json().catch(() => ({}))) ?? {}) as { destination_id?: unknown; dias?: unknown };
    const dias = (PERIODOS_MONITORAMENTO as readonly number[]).includes(Number(b.dias)) ? Number(b.dias) : 7;
    const grupos = await gruposMonitorados(deps.db, contaId);
    if (b.destination_id !== undefined && b.destination_id !== null && !grupos.some((g) => g.id === b.destination_id)) {
      return c.json({ ok: false, erro: 'Grupo não encontrado.' }, 404);
    }
    const grupo = grupos.find((g) => g.id === b.destination_id) ?? grupos.find((g) => g.active) ?? grupos[0];
    if (!grupo) return c.json({ ok: true, grupos: [], destination_id: null, resumo: null });
    const resumos = await resumosDoGrupo(deps.db, contaId, grupo, deps.agora());
    // `resumo` (o período pedido) continua na resposta para painéis antigos; `resumos` traz 7 e 30 de uma vez.
    return c.json({ ok: true, grupos, destination_id: grupo.id, resumo: resumos[dias], resumos });
  });

  return app;
}
