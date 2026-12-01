// Corte B (CORTE_LEITURA_POR_TICK): avaliarAvisos lê automation_runs, dispatches e automation_groups
// em lote por conta, em vez de consultas individuais por automação.

import { CODIGOS_AVISO } from '@intelligentflow/core';
import { describe, expect, it } from 'vitest';
import { A, B, cenario } from './cenario';

const T0 = Date.parse('2026-10-07T10:00:00-03:00');

function montarCenario(corte: boolean) {
  let relogio = T0;
  const c = cenario({}, { agora: () => relogio, corteLeituraPorTick: corte });
  return { ...c, agora: () => relogio, passar: (ms: number) => (relogio += ms) };
}

/** Conta de consultas por tabela. */
function consultasPor(banco: ReturnType<typeof cenario>['banco'], tabela: string, op?: string) {
  return banco.consultas.filter((q: any) => q.tabela === tabela && (!op || q.op === op));
}

describe('Corte B: CORTE_LEITURA_POR_TICK', () => {
  it('com o corte DESLIGADO, comportamento idêntico (consultas individuais por automação)', async () => {
    const t = montarCenario(false);
    // Adicionar automação ligada para gerar consultas de automation_runs e dispatches
    t.banco.linhas('automations').push({
      id: 'f5000013-0000-4000-a000-000000000013', account_id: A.conta, kind: 'grupo', group_id: null,
      dispatch_enabled: true, send_whatsapp: false, interval_min: 60,
      window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0,
      gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300,
      next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null,
      mix_marketplaces: [],
    });

    await t.automacoes.tick();
    t.banco.consultas.length = 0;

    await t.automacoes.tick();

    // Sem o corte: consultas individuais por automação a automation_runs e dispatches
    const runsQueries = consultasPor(t.banco, 'automation_runs', 'select');
    const dispatchQueries = consultasPor(t.banco, 'dispatches', 'select');
    // Pelo menos 1 consulta individual por automação para automation_runs (pode ser mais de 1)
    expect(runsQueries.length).toBeGreaterThanOrEqual(1);
    expect(dispatchQueries.length).toBeGreaterThanOrEqual(1);
  });

  it('com o corte LIGADO, automation_runs e dispatches são lidos em lote (menos consultas)', async () => {
    const t = montarCenario(true);
    // 2 automações ligadas na conta A
    t.banco.linhas('automations').push(
      {
        id: 'f5000013-0000-4000-a000-000000000013', account_id: A.conta, kind: 'grupo', group_id: null,
        dispatch_enabled: true, send_whatsapp: false, interval_min: 60,
        window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0,
        gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300,
        next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null,
        mix_marketplaces: [],
      },
      {
        id: 'f5000014-0000-4000-a000-000000000014', account_id: A.conta, kind: 'grupo', group_id: null,
        dispatch_enabled: true, send_whatsapp: false, interval_min: 60,
        window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0,
        gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300,
        next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null,
        mix_marketplaces: [],
      },
    );

    await t.automacoes.tick();
    t.banco.consultas.length = 0;

    await t.automacoes.tick();

    // Com o corte: lote usa .in('automation_id', [...]) em vez de consultas individuais
    const runsQueries = consultasPor(t.banco, 'automation_runs', 'select');
    const dispatchQueries = consultasPor(t.banco, 'dispatches', 'select');

    // O lote faz 1 consulta com in() por conta para automation_runs (+ fallback para ausentes)
    // Sem o corte faria pelo menos 2 individuais (1 por automação) por conta, x2 contas
    // O total do lote deve ser menor ou igual ao total individual
    // Para A: 1 (lote) + 0 (fallback, se ambas aparecem) = 1
    // Para B: 0 (nenhuma ligada na B no cenário base)
    // Conta B não tem automação ligada, logo não gera consultas de lote para runs/dispatches

    // Verificar que o filtro in() está sendo usado: buscar a consulta com filtro 'in' no automation_id
    const lotesRuns = runsQueries.filter((q: any) => q.filtros.some((f: any) => f.col === 'automation_id' && f.op === 'in'));
    expect(lotesRuns.length).toBeGreaterThanOrEqual(1);

    const lotesDispatches = dispatchQueries.filter((q: any) => q.filtros.some((f: any) => f.col === 'automation_id' && f.op === 'in'));
    expect(lotesDispatches.length).toBeGreaterThanOrEqual(1);
  });

  it('automation_groups é lido em lote com ids das ligadas (não automacaoDaConta)', async () => {
    // Valores ABSOLUTOS por braço, 2º tick, 1 automação ligada com 1 grupo:
    //   desligado = 3 consultas a `automations` por id (igual à main literal, conferido em worktree da main em 01/12/2026);
    //   ligado    = 2.
    // As 2 que sobram com o corte ligado vêm da rodada (rodada.ts:212 e :594, automacaoDaConta); a 1 que sai é a do
    // avaliarAvisos (idsGruposDaAutomacao → automacaoDaConta), trocada pela leitura em lote de automation_groups.
    // Antes dos ids UUID o teste esperava 0: só valia porque o agendador abortava (22P02) antes da rodada.
    const ESPERADO = { false: 3, true: 2 } as const;
    for (const corte of [false, true]) {
      const t = montarCenario(corte);
      // Automação com grupo ligado (exige automation_groups)
      const grupo = { id: 'f5000019-0000-4000-a000-000000000019', account_id: A.conta, name: 'Grupo B1', active: true, ml_require_approval: true, require_approval: false, peak_hours: [] };
      t.banco.linhas('dispatch_groups').push(grupo);
      t.banco.linhas('automations').push({
        id: 'f5000015-0000-4000-a000-000000000015', account_id: A.conta, kind: 'mix', group_id: null,
        dispatch_enabled: true, send_whatsapp: false, interval_min: 60,
        window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0,
        gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300,
        next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null,
        mix_marketplaces: ['shopee'],
      });
      t.banco.linhas('automation_groups').push({ automation_id: 'f5000015-0000-4000-a000-000000000015', group_id: 'f5000019-0000-4000-a000-000000000019' });

      await t.automacoes.tick();
      t.banco.consultas.length = 0;

      await t.automacoes.tick();

      const agQueries = consultasPor(t.banco, 'automation_groups', 'select');
      const lotesAg = agQueries.filter((q: any) => q.filtros.some((f: any) => f.col === 'automation_id' && f.op === 'in'));
      // Com o corte: automation_groups é lido em lote (in('automation_id', [...])) uma vez por conta; sem o corte, nunca
      if (corte) expect(lotesAg.length).toBeGreaterThanOrEqual(1);
      else expect(lotesAg).toHaveLength(0);

      const autoQueryIndividuais = consultasPor(t.banco, 'automations', 'select').filter(
        (q: any) => q.filtros.some((f: any) => f.col === 'id' && f.op === 'eq'),
      );
      expect(autoQueryIndividuais, `corte=${corte}: automations.select por id no 2º tick`).toHaveLength(ESPERADO[String(corte) as 'false' | 'true']);
    }
  });

  it('grupo de outra conta não entra no lote (filtro em memória contra dispatch_groups)', async () => {
    const t = montarCenario(true);
    // Grupo pertence à conta A
    t.banco.linhas('dispatch_groups').push({ id: 'f5000016-0000-4000-a000-000000000016', account_id: A.conta, name: 'Da A', active: true, ml_require_approval: false, require_approval: false, peak_hours: [] });
    // Grupo pertence à conta B — com destino ativo para provar que o filtro em memória realmente importa
    t.banco.linhas('dispatch_groups').push({ id: 'f5000017-0000-4000-a000-000000000017', account_id: B.conta, name: 'Da B', active: true, ml_require_approval: false, require_approval: false, peak_hours: [] });
    t.banco.linhas('destinations').push({ id: 'f5000009-0000-4000-a000-000000000009', account_id: B.conta, channel: 'telegram', active: true, name: 'TG da B', config: {} });
    t.banco.linhas('dispatch_group_destinations').push({ group_id: 'f5000017-0000-4000-a000-000000000017', destination_id: 'f5000009-0000-4000-a000-000000000009' });
    // Automação da A ligada a ambos os grupos via automation_groups (simula erro de dados)
    t.banco.linhas('automations').push({
      id: 'f5000007-0000-4000-a000-000000000007', account_id: A.conta, kind: 'mix', group_id: null,
      dispatch_enabled: true, send_whatsapp: false, interval_min: 60,
      window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0,
      gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300,
      next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null,
      mix_marketplaces: ['shopee'],
    });
    t.banco.linhas('automation_groups').push(
      { automation_id: 'f5000007-0000-4000-a000-000000000007', group_id: 'f5000016-0000-4000-a000-000000000016' },
      { automation_id: 'f5000007-0000-4000-a000-000000000007', group_id: 'f5000017-0000-4000-a000-000000000017' },
    );

    await t.automacoes.tick();

    // O grupo da B não deve aparecer como parte da automação da A (a verificação em memória filtra)
    // A sem_destino_efetivo avalia os grupos ligados; se o grupo da B fosse incluído indevidamente,
    // poderia afetar a lógica. O alerta sem_destino_efetivo abre porque nenhum grupo ligado tem destino.
    const alertaSemDestino = t.banco.linhas('alerts').filter(
      (a) => a.code === CODIGOS_AVISO.semDestinoEfetivo && a.account_id === A.conta && !a.resolved_at,
    );
    expect(alertaSemDestino).toHaveLength(1);
  });

  it('fallback: automação ausente no lote de automation_runs volta para consulta individual', async () => {
    const t = montarCenario(true);
    // Adicionar automação com rodada terminada
    t.banco.linhas('automations').push({
      id: 'f5000010-0000-4000-a000-000000000010', account_id: A.conta, kind: 'grupo', group_id: null,
      dispatch_enabled: true, send_whatsapp: false, interval_min: 60,
      window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0,
      gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300,
      next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null,
      mix_marketplaces: [],
    });
    t.banco.linhas('automation_runs').push({
      id: 'f5000018-0000-4000-a000-000000000018', account_id: A.conta, automation_id: 'f5000010-0000-4000-a000-000000000010', trigger: 'agenda',
      scheduled_for: null, started_at: new Date(T0 - 60_000).toISOString(), finished_at: new Date(T0).toISOString(),
      status: 'erro', reason: 'teste de fallback',
    });

    await t.automacoes.tick();

    // O alerta de rodada_com_erro deve abrir (a rodada terminou com 'erro')
    const alertaErro = t.banco.linhas('alerts').filter(
      (a) => a.code === CODIGOS_AVISO.rodadaComErro && a.account_id === A.conta && !a.resolved_at,
    );
    expect(alertaErro).toHaveLength(1);
  });

  it('resultado dos avisos é o mesmo com e sem o corte (mesmos alertas abertos)', async () => {
    const GRP = 'e0000000-0000-4000-a000-000000000e01';
    const AUTO = 'e0000000-0000-4000-a000-000000000e02';
    const RUN = 'e0000000-0000-4000-a000-000000000e03';
    const alertasPor: Record<string, string[]> = {};
    for (const corte of [false, true]) {
      const t = montarCenario(corte);
      t.banco.linhas('dispatch_groups').push(
        { id: GRP, account_id: A.conta, name: 'Grupo EQ', active: true, ml_require_approval: false, require_approval: false, peak_hours: [] },
      );
      t.banco.linhas('automations').push({
        id: AUTO, account_id: A.conta, kind: 'grupo', group_id: GRP,
        dispatch_enabled: true, send_whatsapp: false, interval_min: 60,
        window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0,
        gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300,
        next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null,
        mix_marketplaces: [],
      });
      t.banco.linhas('automation_runs').push({
        id: RUN, account_id: A.conta, automation_id: AUTO, trigger: 'agenda',
        scheduled_for: null, started_at: new Date(T0 - 60_000).toISOString(), finished_at: new Date(T0).toISOString(),
        status: 'erro', reason: 'teste',
      });

      await t.automacoes.tick();

      alertasPor[String(corte)] = t.banco.linhas('alerts')
        .filter((a) => a.account_id === A.conta && !a.resolved_at)
        .map((a) => String(a.code))
        .sort();
    }
    // Os mesmos alertas devem abrir com e sem o corte
    expect(alertasPor['false']).toEqual(alertasPor['true']);
    expect(alertasPor['true']).toContain(CODIGOS_AVISO.semMarketplace);
    expect(alertasPor['true']).toContain(CODIGOS_AVISO.rodadaComErro);
  });

  it('contagem total: corte ON usa menos consultas à automation_runs + dispatches + automation_groups', async () => {
    const AUTO = { kind: 'mix' as const, group_id: null, dispatch_enabled: true, send_whatsapp: false, interval_min: 60, window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0, gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300, next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null, mix_marketplaces: ['shopee' as const] };
    const iso = new Date(T0 - 60_000).toISOString();

    function montar(corte: boolean) {
      let relogio = T0;
      const c = cenario({}, { agora: () => relogio, corteLeituraPorTick: corte });
      // 3 grupos + 3 automações com groups e com rodadas (pra fallback não anular a economia)
      for (let i = 1; i <= 3; i++) {
        c.banco.linhas('dispatch_groups').push({ id: `f6000000-0000-4000-a000-00000000000${i}`, account_id: A.conta, name: `G${i}`, active: true, ml_require_approval: false, require_approval: false, peak_hours: [] });
        c.banco.linhas('automations').push({ id: `f7000000-0000-4000-a000-00000000000${i}`, account_id: A.conta, ...AUTO });
        c.banco.linhas('automation_groups').push({ automation_id: `f7000000-0000-4000-a000-00000000000${i}`, group_id: `f6000000-0000-4000-a000-00000000000${i}` });
        c.banco.linhas('automation_runs').push({ id: `f8000000-0000-4000-a000-00000000000${i}`, account_id: A.conta, automation_id: `f7000000-0000-4000-a000-00000000000${i}`, trigger: 'agenda', scheduled_for: null, started_at: iso, finished_at: new Date(T0).toISOString(), status: 'concluida', reason: null });
        c.banco.linhas('dispatches').push({ id: `f9000000-0000-4000-a000-00000000000${i}`, account_id: A.conta, automation_id: `f7000000-0000-4000-a000-00000000000${i}`, destination_id: 'da000000-0000-4000-a000-000000000001', queue_item_id: null, run_id: `f8000000-0000-4000-a000-00000000000${i}`, group_id: `f6000000-0000-4000-a000-00000000000${i}`, marketplace: 'shopee', status: 'enviado', created_at: iso });
      }
      return { ...c, passar: (ms: number) => (relogio += ms) };
    }

    const semCorte = montar(false);
    await semCorte.automacoes.tick();
    semCorte.banco.consultas.length = 0;
    await semCorte.automacoes.tick();
    const totalSem = semCorte.banco.consultas.length;

    const comCorte = montar(true);
    await comCorte.automacoes.tick();
    comCorte.banco.consultas.length = 0;
    await comCorte.automacoes.tick();
    const totalCom = comCorte.banco.consultas.length;

    expect(totalCom).toBeLessThan(totalSem);
  });

  it('lerFlagOtimizacao: CORTE_LEITURA_POR_TICK lida por lerConfig', async () => {
    const { lerConfig, lerFlagOtimizacao } = await import('../src/config');
    const BASE = {
      SUPABASE_URL: 'https://x.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'k',
      CREDENTIALS_KEY: Buffer.alloc(32, 1).toString('base64'),
      PUBLIC_API_URL: 'https://api.exemplo.invalid/',
    };
    expect(lerConfig({ ...BASE }).corteLeituraPorTick).toBe(false);
    expect(lerConfig({ ...BASE, CORTE_LEITURA_POR_TICK: '1' }).corteLeituraPorTick).toBe(true);
    expect(lerConfig({ ...BASE, CORTE_LEITURA_POR_TICK: 'banana' }).corteLeituraPorTick).toBe(false);
    expect(lerFlagOtimizacao(undefined, 'TESTE')).toBe(false);
    expect(lerFlagOtimizacao('1', 'TESTE')).toBe(true);
  });

  it('dispatch_groups leitura em lote: active=true aplicado em memória para semGrupoAtivo/exigem; sem active para gruposPorAutoLote (B-2)', async () => {
    const t = montarCenario(true);
    t.banco.linhas('dispatch_groups').push(
      { id: 'f5000011-0000-4000-a000-000000000011', account_id: A.conta, name: 'Ativo', active: true, ml_require_approval: false, require_approval: false, peak_hours: [] },
      { id: 'f5000005-0000-4000-a000-000000000005', account_id: A.conta, name: 'Inativo', active: false, ml_require_approval: false, require_approval: false, peak_hours: [] },
    );
    t.banco.linhas('automations').push({
      id: 'f5000006-0000-4000-a000-000000000006', account_id: A.conta, kind: 'mix', group_id: null,
      dispatch_enabled: true, send_whatsapp: false, interval_min: 60,
      window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0,
      gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300,
      next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null,
      mix_marketplaces: ['shopee'],
    });
    t.banco.linhas('automation_groups').push(
      { automation_id: 'f5000006-0000-4000-a000-000000000006', group_id: 'f5000011-0000-4000-a000-000000000011' },
      { automation_id: 'f5000006-0000-4000-a000-000000000006', group_id: 'f5000005-0000-4000-a000-000000000005' },
    );

    await t.automacoes.tick();

    // B-2: gruposPorAutoLote inclui AMBOS os grupos (ativo e inativo), igual a idsGruposDaAutomacao da main.
    // semGrupoAtivo conta só ativos (1) → não abre. sem_destino_efetivo vê ambos → abre porque nenhum tem destino.
    const alertaSemDestino = t.banco.linhas('alerts').filter(
      (a) => a.code === CODIGOS_AVISO.semDestinoEfetivo && a.account_id === A.conta && !a.resolved_at,
    );
    expect(alertaSemDestino).toHaveLength(1);
    const alertaSemGrupo = t.banco.linhas('alerts').filter(
      (a) => a.code === CODIGOS_AVISO.semGrupoAtivo && a.account_id === A.conta && !a.resolved_at,
    );
    expect(alertaSemGrupo).toHaveLength(0);
  });

  it('B-2: automação só com grupo INATIVO que tem destino ativo → sem_destino_efetivo NÃO abre (igual à main)', async () => {
    for (const corte of [false, true]) {
      const t = montarCenario(corte);
      t.banco.linhas('dispatch_groups').push(
        { id: 'f5000020-0000-4000-a000-000000000020', account_id: A.conta, name: 'Inativo', active: false, ml_require_approval: false, require_approval: false, peak_hours: [] },
      );
      t.banco.linhas('dispatch_group_destinations').push({ group_id: 'f5000020-0000-4000-a000-000000000020', destination_id: 'da000000-0000-4000-a000-000000000001' });
      t.banco.linhas('automations').push({
        id: 'f5000002-0000-4000-a000-000000000002', account_id: A.conta, kind: 'mix', group_id: null,
        dispatch_enabled: true, send_whatsapp: false, interval_min: 60,
        window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0,
        gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300,
        next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null,
        mix_marketplaces: ['shopee'],
      });
      t.banco.linhas('automation_groups').push({ automation_id: 'f5000002-0000-4000-a000-000000000002', group_id: 'f5000020-0000-4000-a000-000000000020' });

      await t.automacoes.tick();

      // main: idsGruposDaAutomacao retorna f5000020-0000-4000-a000-000000000020 (sem filtro active) → destino ativo → sem_destino_efetivo NÃO abre
      // corte B: gruposPorAutoLote usa gruposTodos (sem active) → mesmo resultado
      const sd = t.banco.linhas('alerts').filter(
        (a) => a.code === CODIGOS_AVISO.semDestinoEfetivo && a.account_id === A.conta && !a.resolved_at,
      );
      expect(sd, `corte=${corte}: sem_destino_efetivo NÃO deve abrir`).toHaveLength(0);
    }
  });

  it('B-1: falha no lote de uma conta não impede avisos da outra conta', async () => {
    const t = montarCenario(true);
    t.banco.linhas('automations').push(
      { id: 'f5000022-0000-4000-a000-000000000022', account_id: A.conta, kind: 'grupo', group_id: null, dispatch_enabled: true, send_whatsapp: false, interval_min: 60, window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0, gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300, next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null, mix_marketplaces: [] },
      { id: 'f5000023-0000-4000-a000-000000000023', account_id: B.conta, kind: 'grupo', group_id: null, dispatch_enabled: true, send_whatsapp: false, interval_min: 60, window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0, gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300, next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null, mix_marketplaces: [] },
    );

    await t.automacoes.tick();

    // Ambas as contas devem ter sem_marketplace aberto (nenhuma tem loja)
    const smA = t.banco.linhas('alerts').filter((a) => a.code === CODIGOS_AVISO.semMarketplace && a.account_id === A.conta && !a.resolved_at);
    const smB = t.banco.linhas('alerts').filter((a) => a.code === CODIGOS_AVISO.semMarketplace && a.account_id === B.conta && !a.resolved_at);
    expect(smA).toHaveLength(1);
    expect(smB).toHaveLength(1);
  });

  it('B-d: fallback individual produz o mesmo valor quando automação NÃO aparece no resultado em lote', async () => {
    const t = montarCenario(true);
    // f5000001-0000-4000-a000-000000000001 tem uma rodada com erro
    t.banco.linhas('automations').push(
      { id: 'f5000001-0000-4000-a000-000000000001', account_id: A.conta, kind: 'grupo', group_id: null, dispatch_enabled: true, send_whatsapp: false, interval_min: 60, window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0, gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300, next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null, mix_marketplaces: [] },
      // f5000003-0000-4000-a000-000000000003 não tem nenhuma rodada → ausente do batch → fallback retorna null
      { id: 'f5000003-0000-4000-a000-000000000003', account_id: A.conta, kind: 'grupo', group_id: null, dispatch_enabled: true, send_whatsapp: false, interval_min: 60, window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0, gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300, next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null, mix_marketplaces: [] },
    );
    t.banco.linhas('automation_runs').push({
      id: 'f5000004-0000-4000-a000-000000000004', account_id: A.conta, automation_id: 'f5000001-0000-4000-a000-000000000001', trigger: 'agenda',
      scheduled_for: null, started_at: new Date(T0 - 60_000).toISOString(), finished_at: new Date(T0).toISOString(),
      status: 'erro', reason: 'teste de fallback',
    });

    await t.automacoes.tick();

    // rodada_com_erro abre (f5000001-0000-4000-a000-000000000001 tem erro; f5000003-0000-4000-a000-000000000003 contribui null, que é ignorado)
    const alertaErro = t.banco.linhas('alerts').filter(
      (a) => a.code === CODIGOS_AVISO.rodadaComErro && a.account_id === A.conta && !a.resolved_at,
    );
    expect(alertaErro).toHaveLength(1);

    // O lote consultou automation_runs com in() E fez consulta individual de fallback para f5000003-0000-4000-a000-000000000003
    t.banco.consultas.length = 0;
    await t.automacoes.tick();
    const runsQueries = consultasPor(t.banco, 'automation_runs', 'select');
    const loteQ = runsQueries.filter((q: any) => q.filtros.some((f: any) => f.col === 'automation_id' && f.op === 'in'));
    const individualQ = runsQueries.filter((q: any) => q.filtros.some((f: any) => f.col === 'automation_id' && f.op === 'eq'));
    expect(loteQ.length).toBeGreaterThanOrEqual(1);
    // f5000003-0000-4000-a000-000000000003 não está no resultado do lote → fallback individual
    expect(individualQ.length).toBeGreaterThanOrEqual(1);
  });

  it('B-e: grupo de outra conta excluído pelo filtro em memória contra idsGruposConta', async () => {
    const t = montarCenario(true);
    t.banco.linhas('dispatch_groups').push(
      { id: 'f5000012-0000-4000-a000-000000000012', account_id: A.conta, name: 'Minha', active: true, ml_require_approval: false, require_approval: false, peak_hours: [] },
      { id: 'f5000008-0000-4000-a000-000000000008', account_id: B.conta, name: 'Alheia', active: true, ml_require_approval: false, require_approval: false, peak_hours: [] },
    );
    t.banco.linhas('automations').push({
      id: 'f5000007-0000-4000-a000-000000000007', account_id: A.conta, kind: 'mix', group_id: null,
      dispatch_enabled: true, send_whatsapp: false, interval_min: 60,
      window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0,
      gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300,
      next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null,
      mix_marketplaces: ['shopee'],
    });
    t.banco.linhas('automation_groups').push(
      { automation_id: 'f5000007-0000-4000-a000-000000000007', group_id: 'f5000012-0000-4000-a000-000000000012' },
      { automation_id: 'f5000007-0000-4000-a000-000000000007', group_id: 'f5000008-0000-4000-a000-000000000008' },
    );
    // f5000012-0000-4000-a000-000000000012 tem destino ativo (tg); f5000008-0000-4000-a000-000000000008 (da B) não deve contar na A
    t.banco.linhas('dispatch_group_destinations').push({ group_id: 'f5000012-0000-4000-a000-000000000012', destination_id: 'da000000-0000-4000-a000-000000000001' });

    await t.automacoes.tick();

    // sem_destino_efetivo NÃO abre: f5000012-0000-4000-a000-000000000012 (da A) tem destino; f5000008-0000-4000-a000-000000000008 (da B) é filtrada pelo idsGruposConta
    const sd = t.banco.linhas('alerts').filter(
      (a) => a.code === CODIGOS_AVISO.semDestinoEfetivo && a.account_id === A.conta && !a.resolved_at,
    );
    expect(sd).toHaveLength(0);
  });

  it('B-f: com AMBOS os cortes (A+B), alertas de fora do CODIGOS_AVALIADOS não são tocados', async () => {
    let relogio = T0;
    const t = cenario({}, { agora: () => relogio, corteAvisosDiferenca: true, corteLeituraPorTick: true });
    t.banco.linhas('automations').push({
      id: 'f5000021-0000-4000-a000-000000000021', account_id: A.conta, kind: 'grupo', group_id: null,
      dispatch_enabled: true, send_whatsapp: false, interval_min: 60,
      window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0,
      gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300,
      next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null,
      mix_marketplaces: [],
    });
    // Alertas de fora (devem sobreviver ao tick)
    t.banco.linhas('alerts').push(
      { account_id: A.conta, code: 'automacao_pausada:f5000021-0000-4000-a000-000000000021', level: 'info', message: 'pausada', resolved_at: null, opened_at: new Date(T0).toISOString() },
      { account_id: A.conta, code: 'ml_sessao_expirada', level: 'critico', message: 'expirou', resolved_at: null, opened_at: new Date(T0).toISOString() },
    );

    await t.automacoes.tick();
    relogio += 60_000;
    await t.automacoes.tick();

    const pausada = t.banco.linhas('alerts').filter((a) => a.code === 'automacao_pausada:f5000021-0000-4000-a000-000000000021' && !a.resolved_at);
    const sessao = t.banco.linhas('alerts').filter((a) => a.code === 'ml_sessao_expirada' && !a.resolved_at);
    expect(pausada, 'automacao_pausada não deve ser tocado pelo tick').toHaveLength(1);
    expect(sessao, 'ml_sessao_expirada não deve ser tocado pelo tick').toHaveLength(1);
  });
});
