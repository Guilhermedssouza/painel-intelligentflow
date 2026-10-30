// 30/10/2026: o worker ficou fora do ar durante a troca da senha do banco e perdeu o aviso "conectado" da Evolution.
// O banco ficou em "conectando" e as rodadas mandaram só no Telegram por horas, com o número conectado de verdade.

import { describe, expect, it } from 'vitest';
import { A, DESTINO_A, GRUPO_WA_A, INSTANCIA_A, cenario } from './cenario';
import { adaptadorFalso, conectarLoja, corpoGrupo } from './ajudas';

const T0 = Date.parse('2026-10-30T14:00:00-03:00');

async function montar(estadoNaEvolution: 'open' | 'connecting' | 'close', statusNoBanco = 'conectando') {
  const t = cenario(
    { sendPhoto: () => ({ message_id: 11 }), sendMessage: () => ({ message_id: 12 }) } as never,
    { agora: () => T0, gruposWa: true, adaptadores: { shopee: adaptadorFalso('shopee', []) }, esperarRodada: async () => {} },
  );
  t.evo.criar(INSTANCIA_A, estadoNaEvolution);
  t.banco.linhas('channel_whatsapp').find((l) => l.account_id === A.conta)!.status = statusNoBanco;
  await conectarLoja(t.pedir, A, 'shopee');
  const g = ((await (await t.pedir(A, 'POST', '/groups', corpoGrupo('A', { destination_ids: [DESTINO_A, GRUPO_WA_A] }))).json()) as { grupo: { id: string } }).grupo.id;
  t.banco.linhas('queue_items').push({
    id: crypto.randomUUID(), account_id: A.conta, group_id: g, marketplace: 'shopee', external_id: 'sp-1', title: 'Fone teste 1', url: 'https://exemplo.test/1',
    affiliate_url: 'https://s.shopee.com.br/1', image_url: null, price_cents: 10_000, original_price_cents: 20_000, discount_pct: 50, discount_source: 'calculado',
    ml_catalog: false, source: 'automacao', status: 'pendente', error: null, run_id: null, created_at: new Date(T0 - 3600_000).toISOString(),
  });
  const ra = await t.pedir(A, 'POST', '/automations', { kind: 'grupo', group_id: g, dispatch_enabled: true, send_whatsapp: true, items_per_round_tg: 3, items_per_round_wa: 3 });
  const idAuto = ((await ra.json()) as { automacao: { id: string } }).automacao.id;
  return { ...t, idAuto, statusWa: () => t.banco.linhas('channel_whatsapp').find((l) => l.account_id === A.conta)!.status };
}

describe('WhatsApp com status preso no banco', () => {
  it('banco diz "conectando", Evolution diz "open": a rodada confere, corrige o status e manda no WhatsApp', async () => {
    const t = await montar('open');
    await t.automacoes.rodar(A.conta, t.idAuto, 'agenda', T0);
    const run = t.banco.linhas('automation_runs').find((r) => r.automation_id === t.idAuto)!;
    expect(run.sent_wa).toBeGreaterThan(0);
    expect(run.notes as string[]).not.toContain('WhatsApp desconectado: a rodada seguiu só no Telegram.');
    expect(t.statusWa()).toBe('conectado');
  });

  it('desconectado de verdade na Evolution: segue só no Telegram, como antes, e não inventa "conectado"', async () => {
    const t = await montar('close');
    await t.automacoes.rodar(A.conta, t.idAuto, 'agenda', T0);
    const run = t.banco.linhas('automation_runs').find((r) => r.automation_id === t.idAuto)!;
    expect(run.sent_wa).toBe(0);
    expect(run.notes as string[]).toContain('WhatsApp desconectado: a rodada seguiu só no Telegram.');
    expect(t.statusWa()).not.toBe('conectado');
  });

  it('status já "conectado" no banco: não consulta a Evolution à toa', async () => {
    const t = await montar('open', 'conectado');
    const antes = t.evo.chamadas.filter((c) => c.caminho.startsWith('/instance/connectionState')).length;
    await t.automacoes.rodar(A.conta, t.idAuto, 'agenda', T0);
    expect(t.evo.chamadas.filter((c) => c.caminho.startsWith('/instance/connectionState')).length).toBe(antes);
  });
});
