// Limites do plano aplicados no servidor (30/10/2026): antes só a tela esmaecia os recursos e nada era limitado.

import { describe, expect, it } from 'vitest';
import { A, B, cenario } from './cenario';

describe('recursos de plano bloqueados na API', () => {
  it('conta no Teste Gratuito não cria link, página ponte nem transmissão, e não lê o monitoramento (403 com o plano mínimo)', async () => {
    const { pedir } = cenario({}, { planoA: 'trial' });
    const casos: [string, string][] = [
      ['/links', 'Profissional'],
      ['/links/00000000-0000-4000-8000-000000000001', 'Profissional'],
      ['/paginas-ponte', 'Premium'],
      ['/transmissoes', 'Profissional'],
      ['/monitoramento/resumo', 'Profissional'],
    ];
    for (const [caminho, plano] of casos) {
      const r = await pedir(A, 'POST', caminho, {});
      expect(r.status, caminho).toBe(403);
      expect(((await r.json()) as { erro: string }).erro).toBe(`Disponível a partir do plano ${plano}.`);
    }
  });

  it('o mesmo pedido na conta com o recurso passa do bloqueio (a validação da rota responde)', async () => {
    const { pedir } = cenario({}, { planoA: 'trial' });
    const r = await pedir(B, 'POST', '/links', {});
    expect(r.status).not.toBe(403);
  });

  it('Profissional tem Transmissão mas não Links', async () => {
    const { pedir } = cenario({}, { planoA: 'profissional' });
    expect((await pedir(A, 'POST', '/transmissoes', {})).status).not.toBe(403);
    expect((await pedir(A, 'POST', '/links', {})).status).toBe(403);
  });

  it('listar e excluir continuam livres para quem não tem o recurso (para limpar o que já tinha)', async () => {
    const { pedir } = cenario({}, { planoA: 'trial' });
    expect((await pedir(A, 'GET', '/links')).status).toBe(200);
    expect((await pedir(A, 'GET', '/paginas-ponte')).status).toBe(200);
  });

  it('conta sem plano válido cai no mais restrito, nunca no ilimitado', async () => {
    const t = cenario();
    t.banco.linhas('accounts').find((x) => x.id === A.conta)!.plan_id = 'plano-que-nao-existe';
    expect((await t.pedir(A, 'POST', '/links', {})).status).toBe(403);
  });
});

import { adaptadorFalso, conectarLoja, corpoGrupo } from './ajudas';
import { DESTINO_A } from './cenario';

describe('limites de quantidade e de intervalo', () => {
  const cena = (plano: 'trial' | 'basico' | 'owner') =>
    cenario({}, { planoA: plano, adaptadores: { shopee: adaptadorFalso('shopee', []), aliexpress: adaptadorFalso('aliexpress', []) } });

  it('Teste Gratuito: o 2º grupo é recusado (403 com o motivo), e duplicar também', async () => {
    const t = cena('trial');
    await conectarLoja(t.pedir, A, 'shopee');
    const r1 = await t.pedir(A, 'POST', '/groups', corpoGrupo('A', { destination_ids: [DESTINO_A] }));
    expect(r1.status).toBe(201);
    const id = ((await r1.json()) as { grupo: { id: string } }).grupo.id;
    const r2 = await t.pedir(A, 'POST', '/groups', corpoGrupo('A', { name: 'Outro', destination_ids: [DESTINO_A] }));
    expect(r2.status).toBe(403);
    expect(((await r2.json()) as { erro: string }).erro).toContain('permite 1 grupo de disparo');
    expect((await t.pedir(A, 'POST', `/groups/${id}/duplicate`)).status).toBe(403);
    expect(t.banco.linhas('dispatch_groups').filter((g) => g.account_id === A.conta)).toHaveLength(1);
  });

  it('plano Dono não tem limite de grupos', async () => {
    const t = cena('owner');
    await conectarLoja(t.pedir, A, 'shopee');
    for (let i = 0; i < 4; i++) expect((await t.pedir(A, 'POST', '/groups', corpoGrupo('A', { name: `G${i}`, destination_ids: [DESTINO_A] }))).status).toBe(201);
  });

  it('Teste Gratuito: 2ª loja nova é recusada (reconectar a mesma é regra do core, testada lá)', async () => {
    const t = cena('trial');
    await conectarLoja(t.pedir, A, 'shopee');
    await expect(conectarLoja(t.pedir, A, 'aliexpress')).rejects.toThrow(/permite 1 marketplace/);
    expect(t.banco.linhas('marketplace_credentials').filter((l) => l.account_id === A.conta && l.marketplace === 'aliexpress')).toHaveLength(0);
  });

  it('Básico: rodada a cada 30 min é recusada; a cada 1 h passa', async () => {
    const t = cena('basico');
    await conectarLoja(t.pedir, A, 'shopee');
    const g = ((await (await t.pedir(A, 'POST', '/groups', corpoGrupo('A', { destination_ids: [DESTINO_A] }))).json()) as { grupo: { id: string } }).grupo.id;
    const r30 = await t.pedir(A, 'POST', '/automations', { kind: 'grupo', group_id: g, interval_min: 30 });
    expect(r30.status).toBe(403);
    expect(((await r30.json()) as { erro: string }).erro).toBe('Seu plano Básico permite rodadas a cada 1 h no mínimo.');
    expect((await t.pedir(A, 'POST', '/automations', { kind: 'grupo', group_id: g, interval_min: 60 })).status).toBe(201);
  });
});

describe('disparos por dia do plano (rodada e envio manual)', () => {
  const T0 = Date.parse('2026-10-30T10:00:00-03:00');
  const montar = async (jaEnviadosHoje: number) => {
    const t = cenario(
      { sendPhoto: () => ({ message_id: 11 }), sendMessage: () => ({ message_id: 12 }) } as never,
      { planoA: 'basico', agora: () => T0, adaptadores: { shopee: adaptadorFalso('shopee', []) }, esperarRodada: async () => {} },
    );
    await conectarLoja(t.pedir, A, 'shopee');
    const g = ((await (await t.pedir(A, 'POST', '/groups', corpoGrupo('A', { destination_ids: [DESTINO_A], max_offers_day: 100 }))).json()) as { grupo: { id: string } }).grupo.id;
    for (let i = 0; i < jaEnviadosHoje; i++) {
      t.banco.linhas('dispatches').push({ id: crypto.randomUUID(), account_id: A.conta, status: 'enviado', created_at: new Date(T0 - 60_000).toISOString() });
    }
    // de ontem: não conta
    t.banco.linhas('dispatches').push({ id: crypto.randomUUID(), account_id: A.conta, status: 'enviado', created_at: new Date(T0 - 24 * 3600_000).toISOString() });
    const item = () => {
      const id = crypto.randomUUID();
      t.banco.linhas('queue_items').push({
        id, account_id: A.conta, group_id: g, marketplace: 'shopee', external_id: `sp-${id}`, title: `Fone ${id}`, url: 'https://exemplo.test/x',
        affiliate_url: 'https://s.shopee.com.br/x', image_url: null, price_cents: 10_000, original_price_cents: 20_000, discount_pct: 50,
        discount_source: 'calculado', ml_catalog: false, source: 'automacao', status: 'pendente', error: null, run_id: null, created_at: new Date(T0 - 3600_000).toISOString(),
      });
      return id;
    };
    const ra = await t.pedir(A, 'POST', '/automations', { kind: 'grupo', group_id: g, interval_min: 60, dispatch_enabled: true, send_whatsapp: false, items_per_round_tg: 5 });
    const idAuto = ((await ra.json()) as { automacao: { id: string } }).automacao.id;
    return { ...t, g, item, idAuto, enviadosHoje: () => t.banco.linhas('dispatches').filter((d) => d.status === 'enviado' && Date.parse(d.created_at as string) >= T0 - 10 * 3600_000).length };
  };

  it('Básico (50/dia) com 49 já enviados: a rodada manda só 1, explica na nota e não pausa a automação', async () => {
    const t = await montar(49);
    const ids = [t.item(), t.item(), t.item()];
    await t.automacoes.rodar(A.conta, t.idAuto, 'agenda', T0);
    expect(t.enviadosHoje()).toBe(50);
    expect(ids.filter((id) => t.banco.linhas('queue_items').find((i) => i.id === id)!.status === 'pendente')).toHaveLength(2);
    const run = t.banco.linhas('automation_runs').find((r) => r.automation_id === t.idAuto)!;
    expect(run.notes as string[]).toContain('Limite de 50 disparos por dia do plano Básico atingido; o resto sai amanhã.');
    const auto = t.banco.linhas('automations').find((a) => a.id === t.idAuto)!;
    expect(auto.dispatch_enabled).toBe(true);
    expect(auto.paused_reason ?? null).toBeNull();
  });

  it('com o limite já atingido, "Enviar agora" não posta e diz o motivo', async () => {
    const t = await montar(50);
    const id = t.item();
    await t.pedir(A, 'POST', `/queue/${id}/send`);
    await t.aguardarEnvios();
    expect(t.enviadosHoje()).toBe(50);
    expect(String(t.banco.linhas('queue_items').find((i) => i.id === id)!.error)).toContain('Limite de 50 disparos por dia');
  });

  it('o envio de ontem não conta para hoje', async () => {
    const t = await montar(0);
    t.item();
    await t.automacoes.rodar(A.conta, t.idAuto, 'agenda', T0);
    expect(t.enviadosHoje()).toBe(1);
  });
});
