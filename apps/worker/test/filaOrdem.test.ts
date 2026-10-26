// Fase 5C: ordem manual da fila (rota + reserva da rodada), "exigir aprovação" em todas as lojas e origem no Histórico.

import { describe, expect, it } from 'vitest';
import { tick } from '../src/automacoes/agendador';
import type { Db } from '../src/db';
import { A, B, DESTINO_A, cenario } from './cenario';
import { adaptadorFalso, conectarLoja, corpoGrupo } from './ajudas';

const T0 = Date.parse('2026-10-07T10:00:00-03:00');
const H = 3600_000;

async function montar() {
  const c = cenario({ sendPhoto: () => ({ message_id: 11 }), sendMessage: () => ({ message_id: 12 }) } as never, {
    agora: () => T0,
    adaptadores: { shopee: adaptadorFalso('shopee', [[]]), mercadolivre: adaptadorFalso('mercadolivre', []) },
    esperarRodada: async () => {},
  });
  await conectarLoja(c.pedir, A, 'shopee');
  const grupo = async (extra: Record<string, unknown> = {}) => {
    const r = await c.pedir(A, 'POST', '/groups', corpoGrupo('A', { destination_ids: [DESTINO_A], max_offers_day: 50, ...extra }));
    return ((await r.json()) as { grupo: { id: string } }).grupo.id;
  };
  const automacao = async (groupId: string, porRodada = 1) => {
    const r = await c.pedir(A, 'POST', '/automations', { kind: 'grupo', group_id: groupId, dispatch_enabled: true, send_whatsapp: false, items_per_round_tg: porRodada });
    return ((await r.json()) as { automacao: { id: string } }).automacao.id;
  };
  let n = 0;
  const item = (groupId: string, status: string, idadeH: number, extra: Record<string, unknown> = {}, conta = A.conta) => {
    const id = crypto.randomUUID();
    c.banco.linhas('queue_items').push({
      id, account_id: conta, group_id: groupId, marketplace: 'shopee', external_id: `s-${++n}`, title: `Produto ${n}`,
      url: `https://exemplo.test/${n}`, affiliate_url: `https://exemplo.test/a/${n}`, image_url: null, price_cents: 10_000,
      original_price_cents: 20_000, discount_pct: 50, discount_source: 'calculado', source: 'automacao', status, error: null,
      run_id: null, created_at: new Date(T0 - idadeH * H).toISOString(), ...extra,
    });
    return id;
  };
  const linha = (id: string) => c.banco.linhas('queue_items').find((i) => i.id === id)!;
  const ordem = (id: string, acao: string, quem = A) => c.pedir(quem, 'POST', `/queue/${id}/ordem`, { acao });
  const rodar = (id: string) => c.automacoes.rodar(A.conta, id, 'agenda', T0);
  return { ...c, grupo, automacao, item, linha, ordem, rodar };
}

describe('ordem manual: rodada', () => {
  it('"Enviar primeiro" faz um pendente mais novo sair ANTES de um aprovado mais antigo', async () => {
    const t = await montar();
    const g = await t.grupo();
    const aprovadoVelho = t.item(g, 'aprovado', 10);
    const novo = t.item(g, 'pendente', 1);
    expect((await t.ordem(novo, 'primeiro')).status).toBe(200);
    await t.rodar(await t.automacao(g, 1));
    expect(t.linha(novo).status).toBe('enviado');
    expect(t.linha(aprovadoVelho).status).toBe('aprovado');
  });

  it('a ordem NÃO libera: grupo que exige aprovação, item pendente com posição não sai; o aprovado sai', async () => {
    const t = await montar();
    const g = await t.grupo({ require_approval: true });
    const pend = t.item(g, 'pendente', 1, { position: 1 });
    const ok = t.item(g, 'aprovado', 5);
    await t.rodar(await t.automacao(g, 5));
    expect(t.linha(pend).status).toBe('pendente');
    expect(t.linha(ok).status).toBe('enviado');
  });

  it('exigir aprovação em todas as lojas: pendente fica; depois de aprovado (rota) sai na rodada seguinte', async () => {
    const t = await montar();
    const g = await t.grupo({ require_approval: true });
    const sp = t.item(g, 'pendente', 2);
    const auto = await t.automacao(g, 5);
    await t.rodar(auto);
    expect(t.linha(sp).status).toBe('pendente');
    expect((await t.pedir(A, 'POST', `/queue/${sp}/aprovar`, { aprovar: true })).status).toBe(200);
    await t.rodar(auto);
    expect(t.linha(sp).status).toBe('enviado');
  });

  it('item posicionado no fundo de uma fila de 250 ainda entra na reserva (consulta por position)', async () => {
    const t = await montar();
    const g = await t.grupo();
    for (let i = 0; i < 250; i++) t.item(g, 'pendente', 50 - i * 0.1);
    const alvo = t.item(g, 'pendente', 0.5, { position: 1 });
    await t.rodar(await t.automacao(g, 1));
    expect(t.linha(alvo).status).toBe('enviado');
  });
});

describe('POST /queue/:id/ordem', () => {
  it('persiste position e a ordem de subir/descer', async () => {
    const t = await montar();
    const g = await t.grupo();
    const a = t.item(g, 'pendente', 3);
    const b = t.item(g, 'pendente', 2);
    const c = t.item(g, 'pendente', 1);
    await t.ordem(c, 'primeiro');
    expect([a, b, c].map((i) => t.linha(i).position)).toEqual([2, 3, 1]);
    await t.ordem(c, 'descer');
    expect([a, b, c].map((i) => t.linha(i).position)).toEqual([1, 3, 2]);
  });

  it('não mexe em item de outra conta (404) nem na posição dele, nem o usa como vizinho', async () => {
    const t = await montar();
    const g = await t.grupo();
    const deB = t.item(g, 'pendente', 5, {}, B.conta); // mais antigo: viria ANTES do meu na fila misturada
    const meu = t.item(g, 'pendente', 1);
    const meu2 = t.item(g, 'pendente', 0.5);
    expect((await t.ordem(deB, 'primeiro')).status).toBe(404);
    expect(t.linha(deB).position ?? null).toBeNull();
    // mover o meu item não pode renumerar nem usar o da B como vizinho
    expect((await t.ordem(meu2, 'primeiro')).status).toBe(200);
    expect([meu, meu2].map((i) => t.linha(i).position)).toEqual([2, 1]);
    expect(t.linha(deB).position ?? null).toBeNull();
  });

  it('só pendente/aprovado livre; ação e id inválidos', async () => {
    const t = await montar();
    const g = await t.grupo();
    for (const st of ['enviado', 'pulado', 'enviando', 'falhou']) expect((await t.ordem(t.item(g, st, 1), 'primeiro')).status).toBe(404);
    const ok = t.item(g, 'pendente', 1);
    expect((await t.ordem(ok, 'voar')).status).toBe(400);
    expect((await t.ordem('nao-uuid', 'primeiro')).status).toBe(404);
  });
});

describe('Histórico: origem', () => {
  it('filtro por origem no servidor, valor fora da lista = 400, linha traz a origem', async () => {
    const t = await montar();
    const base = { account_id: A.conta, channel: 'telegram', marketplace: 'shopee', status: 'enviado', error: null };
    t.banco.linhas('dispatches').push(
      { id: 'd0000000-0000-4000-8000-000000000001', ...base, title: 'auto', source: 'automacao', created_at: '2026-10-01T10:00:00Z' },
      { id: 'd0000000-0000-4000-8000-000000000002', ...base, title: 'manual', source: 'disparo_manual', created_at: '2026-10-01T11:00:00Z' },
      { id: 'd0000000-0000-4000-8000-000000000003', ...base, title: 'antigo', source: null, created_at: '2026-10-01T12:00:00Z' },
    );
    const r = (await (await t.pedir(A, 'POST', '/history', { origem: 'disparo_manual' })).json()) as { total: number; linhas: { title: string; source: string }[] };
    expect(r.total).toBe(1);
    expect(r.linhas[0]).toMatchObject({ title: 'manual', source: 'disparo_manual' });
    expect(((await (await t.pedir(A, 'POST', '/history', {})).json()) as { total: number }).total).toBe(3);
    expect((await t.pedir(A, 'POST', '/history', { origem: 'hacker' })).status).toBe(400);
  });

  it('o envio grava a origem do item no dispatch', async () => {
    const t = await montar();
    const g = await t.grupo();
    const i = t.item(g, 'pendente', 1, { source: 'disparo_manual' });
    await t.rodar(await t.automacao(g, 1));
    expect(t.banco.linhas('dispatches').find((d) => d.queue_item_id === i)?.source).toBe('disparo_manual');
  });
});

describe('aviso aprovacao_pendente', () => {
  it('abre com pendentes há > 6 h em grupo que exige aprovação e fecha quando aprovados', async () => {
    const t = await montar();
    const g = await t.grupo({ require_approval: true });
    const velho = t.item(g, 'pendente', 8);
    t.item(g, 'pendente', 1); // recente: não conta
    const naoExige = await t.grupo({ require_approval: false });
    t.item(naoExige, 'pendente', 9); // grupo que não exige: não conta
    t.banco.linhas('marketplace_credentials').push({ account_id: A.conta, marketplace: 'shopee', status: 'conectado' });
    const db = t.banco as unknown as Db;
    await tick({ db, agora: () => T0, enfileirarRodada: async () => {} });
    const abertos = () => t.banco.linhas('alerts').filter((a) => a.account_id === A.conta && a.code === 'aprovacao_pendente' && a.resolved_at == null);
    expect(abertos()).toHaveLength(1);
    expect(String(abertos()[0]!.message)).toContain('1 oferta esperando');
    await t.pedir(A, 'POST', `/queue/${velho}/aprovar`, { aprovar: true });
    await tick({ db, agora: () => T0 + 1000, enfileirarRodada: async () => {} });
    expect(abertos()).toHaveLength(0);
  });
});
