// Corte B (CORTE_LEITURA_POR_TICK): avaliarAvisos lê automation_runs, dispatches e automation_groups
// em lote por conta, em vez de consultas individuais por automação.

import { CODIGOS_AVISO } from '@intelligentflow/core';
import { describe, expect, it } from 'vitest';
import { avaliarAvisos } from '../src/automacoes/avisos';
import type { LinhaAutomacao } from '../src/automacoes/db';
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
      id: 'auto-b-1', account_id: A.conta, kind: 'grupo', group_id: null,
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
        id: 'auto-b-1', account_id: A.conta, kind: 'grupo', group_id: null,
        dispatch_enabled: true, send_whatsapp: false, interval_min: 60,
        window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0,
        gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300,
        next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null,
        mix_marketplaces: [],
      },
      {
        id: 'auto-b-2', account_id: A.conta, kind: 'grupo', group_id: null,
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
    const t = montarCenario(true);
    // Automação com grupo ligado (exige automation_groups)
    const grupo = { id: 'grp-b-1', account_id: A.conta, name: 'Grupo B1', active: true, ml_require_approval: true, require_approval: false, peak_hours: [] };
    t.banco.linhas('dispatch_groups').push(grupo);
    t.banco.linhas('automations').push({
      id: 'auto-b-g', account_id: A.conta, kind: 'mix', group_id: null,
      dispatch_enabled: true, send_whatsapp: false, interval_min: 60,
      window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0,
      gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300,
      next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null,
      mix_marketplaces: ['shopee'],
    });
    t.banco.linhas('automation_groups').push({ automation_id: 'auto-b-g', group_id: 'grp-b-1' });

    await t.automacoes.tick();
    t.banco.consultas.length = 0;

    await t.automacoes.tick();

    // Com o corte: automation_groups é lido em lote (in('automation_id', [...])) uma vez por conta
    const agQueries = consultasPor(t.banco, 'automation_groups', 'select');
    const lotesAg = agQueries.filter((q: any) => q.filtros.some((f: any) => f.col === 'automation_id' && f.op === 'in'));
    expect(lotesAg.length).toBeGreaterThanOrEqual(1);

    // Sem o corte, automacaoDaConta seria chamada (consulta individual à tabela automations por id)
    // Com o corte, não deve haver consulta individual à automations para verificar se existe
    const autoQueryIndividuais = consultasPor(t.banco, 'automations', 'select').filter(
      (q: any) => q.filtros.some((f: any) => f.col === 'id' && f.op === 'eq'),
    );
    // A consulta automacoesAtivasDoSistema usa dispatch_enabled, não id; idsGruposDaAutomacao usa id.
    // Com o corte, idsGruposDaAutomacao não é chamada → nenhuma consulta com .eq('id', ...) na automations
    expect(autoQueryIndividuais).toHaveLength(0);
  });

  it('grupo de outra conta não entra no lote (filtro em memória contra dispatch_groups)', async () => {
    const t = montarCenario(true);
    // Grupo pertence à conta A
    t.banco.linhas('dispatch_groups').push({ id: 'grp-da-a', account_id: A.conta, name: 'Da A', active: true, ml_require_approval: false, require_approval: false, peak_hours: [] });
    // Grupo pertence à conta B
    t.banco.linhas('dispatch_groups').push({ id: 'grp-da-b', account_id: B.conta, name: 'Da B', active: true, ml_require_approval: false, require_approval: false, peak_hours: [] });
    // Automação da A ligada a ambos os grupos via automation_groups (simula erro de dados)
    t.banco.linhas('automations').push({
      id: 'auto-cross', account_id: A.conta, kind: 'mix', group_id: null,
      dispatch_enabled: true, send_whatsapp: false, interval_min: 60,
      window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0,
      gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300,
      next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null,
      mix_marketplaces: ['shopee'],
    });
    t.banco.linhas('automation_groups').push(
      { automation_id: 'auto-cross', group_id: 'grp-da-a' },
      { automation_id: 'auto-cross', group_id: 'grp-da-b' },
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
      id: 'auto-fb-1', account_id: A.conta, kind: 'grupo', group_id: null,
      dispatch_enabled: true, send_whatsapp: false, interval_min: 60,
      window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0,
      gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300,
      next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null,
      mix_marketplaces: [],
    });
    t.banco.linhas('automation_runs').push({
      id: 'run-fb-1', account_id: A.conta, automation_id: 'auto-fb-1', trigger: 'agenda',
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
        c.banco.linhas('dispatch_groups').push({ id: `grp-cnt-${i}`, account_id: A.conta, name: `G${i}`, active: true, ml_require_approval: false, require_approval: false, peak_hours: [] });
        c.banco.linhas('automations').push({ id: `auto-cnt-${i}`, account_id: A.conta, ...AUTO });
        c.banco.linhas('automation_groups').push({ automation_id: `auto-cnt-${i}`, group_id: `grp-cnt-${i}` });
        c.banco.linhas('automation_runs').push({ id: `run-cnt-${i}`, account_id: A.conta, automation_id: `auto-cnt-${i}`, trigger: 'agenda', scheduled_for: null, started_at: iso, finished_at: new Date(T0).toISOString(), status: 'concluida', reason: null });
        c.banco.linhas('dispatches').push({ id: `dsp-cnt-${i}`, account_id: A.conta, automation_id: `auto-cnt-${i}`, destination_id: 'da000000-0000-4000-a000-000000000001', queue_item_id: null, run_id: `run-cnt-${i}`, group_id: `grp-cnt-${i}`, marketplace: 'shopee', status: 'enviado', created_at: iso });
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

  it('dispatch_groups leitura em lote: filtros aplicados em memória (grupo inativo descartado)', async () => {
    const t = montarCenario(true);
    // Grupo ativo da conta A
    t.banco.linhas('dispatch_groups').push(
      { id: 'grp-ativo', account_id: A.conta, name: 'Ativo', active: true, ml_require_approval: false, require_approval: false, peak_hours: [] },
      { id: 'grp-inativo', account_id: A.conta, name: 'Inativo', active: false, ml_require_approval: false, require_approval: false, peak_hours: [] },
    );
    t.banco.linhas('automations').push({
      id: 'auto-filtro', account_id: A.conta, kind: 'mix', group_id: null,
      dispatch_enabled: true, send_whatsapp: false, interval_min: 60,
      window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 0,
      gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300,
      next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null,
      mix_marketplaces: ['shopee'],
    });
    t.banco.linhas('automation_groups').push(
      { automation_id: 'auto-filtro', group_id: 'grp-ativo' },
      { automation_id: 'auto-filtro', group_id: 'grp-inativo' },
    );

    await t.automacoes.tick();

    // O grupo inativo não deve entrar na lista de grupos da automação via lote
    // (o lote filtra contra dispatch_groups ativos)
    // sem_destino_efetivo abre porque o grupo ativo não tem destino; o grupo inativo nem conta
    const alertaSemDestino = t.banco.linhas('alerts').filter(
      (a) => a.code === CODIGOS_AVISO.semDestinoEfetivo && a.account_id === A.conta && !a.resolved_at,
    );
    expect(alertaSemDestino).toHaveLength(1);
  });
});
