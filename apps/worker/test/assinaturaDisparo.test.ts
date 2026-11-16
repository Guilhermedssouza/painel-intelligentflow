// Item 4a (critérios W3, W4, W5): conta com a assinatura bloqueada (ou suspensa) NÃO dispara e NÃO agenda nada.
// Rodada (agenda e "Rodar agora"), agendador, transmissão agendada e convite automático; as outras contas seguem normais.

import type { Offer } from '@intelligentflow/core';
import { describe, expect, it } from 'vitest';
import { A, B, DESTINO_A, DESTINO_B, GRUPO_WA_A, INSTANCIA_A, JID_A, cenario } from './cenario';
import { adaptadorFalso, conectarLoja, corpoGrupo, oferta } from './ajudas';

/** 07/10/2026 10:00 em Brasília. Dia +7 de carência: vencimento 30/09. Dia +8 (bloqueada): 29/09. */
const T0 = Date.parse('2026-10-07T10:00:00-03:00');
const MIN = 60_000;
const VENCE_BLOQUEADA = '2026-09-29';
const VENCE_CARENCIA = '2026-09-30';
const VENCE_FUTURO = '2026-12-01';

async function montar(opcoes: { vencimentoA?: string | null } = {}) {
  let relogio = T0;
  let n = 0;
  const loja = adaptadorFalso('shopee', () => Array.from({ length: 12 }, () => oferta(`p${++n}`)) as Offer[]);
  const c = cenario({ sendPhoto: () => ({ message_id: 11 }), sendMessage: () => ({ message_id: 12 }) } as never, {
    agora: () => relogio,
    gruposWa: true,
    planoA: 'profissional',
    adaptadores: { shopee: loja },
    esperarRodada: async (ms) => void (relogio += ms),
    evolution: { linksConvite: { [JID_A]: 'https://chat.whatsapp.com/AbCdEfGhIjKlMnOpQrStUv', '120363000000000002@g.us': 'https://chat.whatsapp.com/ZzZzZzZzZzZzZzZzZzZzZz' } },
  });
  await conectarLoja(c.pedir, A, 'shopee');
  await conectarLoja(c.pedir, B, 'shopee');
  c.canalWa(A.conta)!.status = 'conectado';
  c.evo.criar(INSTANCIA_A, 'open');
  const contaA = c.banco.linhas('accounts').find((l) => l.id === A.conta)!;
  contaA.plan_expires_on = opcoes.vencimentoA === undefined ? VENCE_FUTURO : opcoes.vencimentoA;

  const grupo = async (quem: 'A' | 'B') => {
    const r = await c.pedir(quem === 'A' ? A : B, 'POST', '/groups', corpoGrupo(quem, { destination_ids: quem === 'A' ? [DESTINO_A] : [DESTINO_B], max_offers_day: 50 }));
    return ((await r.json()) as { grupo: { id: string } }).grupo.id;
  };
  const automacao = async (groupId: string, quem = A) => {
    const r = await c.pedir(quem, 'POST', '/automations', { kind: 'grupo', group_id: groupId, dispatch_enabled: true, items_per_round_tg: 2, send_whatsapp: false });
    return ((await r.json()) as { automacao: { id: string } }).automacao.id;
  };
  const postsTg = () => c.tg.chamadas.filter((x) => ['sendPhoto', 'sendMessage'].includes(x.metodo));
  return { ...c, loja, grupo, automacao, postsTg, contaA, agora: () => relogio, passar: (ms: number) => (relogio += ms) };
}

describe('W3 rodada de conta bloqueada não começa (agenda e "Rodar agora")', () => {
  it('bloqueada: nada é buscado, enviado nem gravado como rodada; a mensagem diz que é a assinatura', async () => {
    const t = await montar();
    const id = await t.automacao(await t.grupo('A')); // criada com a conta em dia (as rotas do painel recusam conta bloqueada)
    t.contaA.plan_expires_on = VENCE_BLOQUEADA;
    for (const gatilho of ['agenda', 'manual'] as const) {
      const r = await t.automacoes.rodar(A.conta, id, gatilho, T0);
      expect(r).toMatchObject({ iniciada: false });
      expect((r as { motivo: string }).motivo).toMatch(/assinatura venceu/i);
    }
    expect(t.banco.linhas('automation_runs')).toHaveLength(0);
    expect(t.loja.buscas).toHaveLength(0);
    expect(t.postsTg()).toHaveLength(0);
    expect(t.banco.linhas('dispatches')).toHaveLength(0);
  });

  it('carência (dia +7) e ativa: a rodada acontece normalmente', async () => {
    for (const venc of [VENCE_CARENCIA, VENCE_FUTURO, null]) {
      const t = await montar({ vencimentoA: venc });
      const id = await t.automacao(await t.grupo('A'));
      const r = await t.automacoes.rodar(A.conta, id, 'agenda', T0);
      expect(r, String(venc)).toMatchObject({ iniciada: true, status: 'concluida' });
      expect(t.postsTg().length, String(venc)).toBeGreaterThan(0);
    }
  });

  it('o dia +8 chega à meia-noite de Brasília: 23:59 do dia +7 roda, 00:00 do dia +8 não', async () => {
    const t = await montar({ vencimentoA: VENCE_CARENCIA });
    const id = await t.automacao(await t.grupo('A'));
    t.passar(Date.parse('2026-10-07T23:59:00-03:00') - T0);
    expect(await t.automacoes.rodar(A.conta, id, 'agenda', t.agora())).toMatchObject({ iniciada: true });
    t.passar(Date.parse('2026-10-08T00:00:00-03:00') - t.agora());
    expect(await t.automacoes.rodar(A.conta, id, 'agenda', t.agora())).toMatchObject({ iniciada: false });
  });

  it('conta suspensa continua sem rodar', async () => {
    const t = await montar();
    const id = await t.automacao(await t.grupo('A'));
    t.contaA.suspended_at = '2026-10-01T00:00:00Z';
    const r = await t.automacoes.rodar(A.conta, id, 'agenda', T0);
    expect(r).toMatchObject({ iniciada: false });
    expect((r as { motivo: string }).motivo).toMatch(/suspensa/);
  });
});

describe('W4 o agendador não enfileira conta bloqueada e segue com as outras', () => {
  it('A bloqueada e B livre, as duas com rodada vencida: só a de B entra na fila; a agenda de A anda; renovar volta a enfileirar', async () => {
    const t = await montar();
    const idA = await t.automacao(await t.grupo('A'));
    const idB = await t.automacao(await t.grupo('B'), B);
    t.contaA.plan_expires_on = VENCE_BLOQUEADA;
    t.passar(4 * 60 * MIN); // as duas passam do intervalo (3 h) e ainda dentro da janela (14:00)
    const r = await t.automacoes.tick();
    expect(r.enfileiradas.map((p) => p.contaId)).toEqual([B.conta]);
    const autoA = t.banco.linhas('automations').find((a) => a.id === idA)!;
    expect(Date.parse(autoA.next_cycle_at as string)).toBeGreaterThan(t.agora()); // a agenda andou, nada acumulou
    await t.aguardarEnvios();
    expect(t.banco.linhas('dispatches').filter((d) => d.account_id === A.conta)).toHaveLength(0);
    expect(t.banco.linhas('dispatches').filter((d) => d.account_id === B.conta && d.status === 'enviado').length).toBeGreaterThan(0);

    // renovou: no próximo vencimento da agenda, A volta
    t.contaA.plan_expires_on = VENCE_FUTURO;
    t.passar(3 * 60 * MIN + MIN);
    const r2 = await t.automacoes.tick();
    expect(r2.enfileiradas.map((p) => p.contaId)).toContain(A.conta);
    expect(idB).toBeTruthy();
  });
});

describe('W5 transmissão agendada de conta bloqueada ou suspensa não sai', () => {
  const daqui = (ms: number) => new Date(T0 + ms).toISOString();

  it('bloqueada: continua agendada; a de outra conta sai no mesmo tick; ao renovar a de A sai', async () => {
    const t = await montar();
    const a = (await (await t.pedir(A, 'POST', '/transmissoes', { text: 'da A', scheduled_at: daqui(10 * MIN) })).json()) as { transmissao: { id: string } };
    const b = (await (await t.pedir(B, 'POST', '/transmissoes', { text: 'da B', scheduled_at: daqui(10 * MIN) })).json()) as { transmissao: { id: string } };
    t.contaA.plan_expires_on = VENCE_BLOQUEADA;
    t.passar(11 * MIN);
    await t.automacoes.tick();
    await t.aguardarEnvios();
    const status = (id: string) => t.banco.linhas('broadcasts').find((x) => x.id === id)!.status;
    expect(status(a.transmissao.id)).toBe('agendada');
    expect(status(b.transmissao.id)).toBe('concluida');
    expect(t.tg.chamadas.filter((x) => x.metodo === 'sendMessage' && String(x.params.text).includes('da A'))).toHaveLength(0);

    t.contaA.plan_expires_on = VENCE_FUTURO;
    await t.automacoes.tick();
    await t.aguardarEnvios();
    expect(status(a.transmissao.id)).toBe('concluida');
  });

  it('suspensa: a transmissão agendada também não sai (a brecha antiga: só a rodada checava a suspensão)', async () => {
    const t = await montar();
    const a = (await (await t.pedir(A, 'POST', '/transmissoes', { text: 'da A', scheduled_at: daqui(10 * MIN) })).json()) as { transmissao: { id: string } };
    t.contaA.suspended_at = '2026-10-07T09:00:00Z';
    t.passar(11 * MIN);
    await t.automacoes.tick();
    await t.aguardarEnvios();
    expect(t.banco.linhas('broadcasts').find((x) => x.id === a.transmissao.id)!.status).toBe('agendada');
    expect(t.tg.chamadas.filter((x) => x.metodo === 'sendMessage')).toHaveLength(0);
  });

  it('muitas transmissões vencidas de conta bloqueada não prendem a fila das outras contas', async () => {
    const t = await montar({ vencimentoA: VENCE_BLOQUEADA });
    for (let i = 0; i < 30; i++) t.banco.linhas('broadcasts').push({ id: `ab000000-0000-4000-a000-0000000001${String(i).padStart(2, '0')}`, account_id: A.conta, text: 'velha', destination_ids: [DESTINO_A], interval_seconds: 20, status: 'agendada', scheduled_at: new Date(T0 - 3_600_000 + i).toISOString(), results: [] });
    const b = (await (await t.pedir(B, 'POST', '/transmissoes', { text: 'da B', scheduled_at: daqui(10 * MIN) })).json()) as { transmissao: { id: string } };
    t.passar(11 * MIN);
    await t.automacoes.tick();
    await t.aguardarEnvios();
    expect(t.banco.linhas('broadcasts').find((x) => x.id === b.transmissao.id)!.status).toBe('concluida');
    expect(t.banco.linhas('broadcasts').filter((x) => x.account_id === A.conta && x.status === 'agendada')).toHaveLength(30);
  });
});

describe('W5 convite automático de conta bloqueada ou suspensa não sai', () => {
  const salvar = (t: Awaited<ReturnType<typeof montar>>) => t.pedir(A, 'POST', '/convite', { active: true, destination_ids: [GRUPO_WA_A], message: '🔥 Entra: {link}', hours: [10] });
  const envios = (t: Awaited<ReturnType<typeof montar>>) => t.evo.chamadas.filter((c) => c.caminho.startsWith('/message/'));

  it('bloqueada: nada sai e a vaga não é gasta; se a conta voltar na mesma hora, sai', async () => {
    const t = await montar();
    expect((await salvar(t)).status).toBe(200);
    t.contaA.plan_expires_on = VENCE_BLOQUEADA;
    await t.automacoes.tick();
    await t.aguardarEnvios();
    expect(envios(t)).toHaveLength(0);
    expect(t.banco.linhas('invite_settings')[0]!.last_slot ?? '').toBe('');
    t.contaA.plan_expires_on = VENCE_FUTURO;
    await t.automacoes.tick();
    await t.aguardarEnvios();
    expect(envios(t)).toHaveLength(1);
  });

  it('a conta bloqueada não segura o convite das outras (A é a primeira da lista; B, em dia, ainda envia)', async () => {
    const JID_B = '120363000000000002@g.us';
    const t = await montar();
    t.canalWa(B.conta) ?? t.banco.linhas('channel_whatsapp').push({ account_id: B.conta, instance_name: 'if-bbbbbbbb', status: 'conectado' });
    t.canalWa(B.conta)!.status = 'conectado';
    t.evo.criar('if-bbbbbbbb', 'open');
    expect((await salvar(t)).status).toBe(200);
    const rb = await t.pedir(B, 'POST', '/convite', { active: true, destination_ids: ['dd000000-0000-4000-a000-000000000002'], message: '🔥 Entra: {link}', hours: [10] });
    expect(rb.status).toBe(200);
    t.contaA.plan_expires_on = VENCE_BLOQUEADA;
    await t.automacoes.tick();
    await t.aguardarEnvios();
    const instancias = envios(t).map((c) => c.caminho);
    expect(instancias.some((c) => c.includes('if-bbbbbbbb'))).toBe(true);
    expect(instancias.some((c) => c.includes(INSTANCIA_A))).toBe(false);
    expect(JID_B).toBeTruthy();
  });

  it('suspensa: não sai', async () => {
    const t = await montar();
    await salvar(t);
    t.contaA.suspended_at = '2026-10-07T09:00:00Z';
    await t.automacoes.tick();
    await t.aguardarEnvios();
    expect(envios(t)).toHaveLength(0);
  });

  it('ativa e em carência: sai', async () => {
    for (const venc of [VENCE_FUTURO, VENCE_CARENCIA]) {
      const t = await montar({ vencimentoA: venc });
      await salvar(t);
      await t.automacoes.tick();
      await t.aguardarEnvios();
      expect(envios(t), venc).toHaveLength(1);
    }
  });
});
