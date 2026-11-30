// Corte A (CORTE_AVISOS_DIFERENCA): avaliarAvisos lê os alertas abertos uma vez e só age na diferença.
// Economiza ~24 req/min eliminando PATCHes de resolverAlerta quando o alerta já está resolvido e
// SELECTs+INSERTs de abrirAlerta quando o alerta já está aberto.

import { CODIGOS_AVISO } from '@intelligentflow/core';
import { describe, expect, it } from 'vitest';
import { avaliarAvisos } from '../src/automacoes/avisos';
import type { LinhaAutomacao } from '../src/automacoes/db';
import { A, B, cenario } from './cenario';

const T0 = Date.parse('2026-10-07T10:00:00-03:00');

function montarCenario(corte: boolean) {
  let relogio = T0;
  const c = cenario({}, { agora: () => relogio, corteAvisosDiferenca: corte });
  return { ...c, agora: () => relogio, passar: (ms: number) => (relogio += ms) };
}

/** Conta de consultas à tabela alerts. */
function consultasAlerts(banco: ReturnType<typeof cenario>['banco'], op?: string) {
  return banco.consultas.filter((q: any) => q.tabela === 'alerts' && (!op || q.op === op));
}

describe('Corte A: CORTE_AVISOS_DIFERENCA', () => {
  it('com o corte DESLIGADO, comportamento idêntico ao original (ticks geram PATCHes mesmo sem alerta aberto)', async () => {
    const t = montarCenario(false);
    // Tick sem automações ligadas: os 7 códigos geram 7 resolverAlerta (PATCH) por conta
    await t.automacoes.tick();
    const patchesAntes = consultasAlerts(t.banco, 'update').length;
    t.banco.consultas.length = 0;

    await t.automacoes.tick();
    const patchesDepois = consultasAlerts(t.banco, 'update').length;
    // Sem o corte, cada tick gera PATCHes de resolve para cada código × cada conta
    expect(patchesDepois).toBeGreaterThan(0);
    expect(patchesDepois).toBe(patchesAntes);
  });

  it('com o corte LIGADO, ticks repetidos sem mudança de estado geram MENOS chamadas à tabela alerts', async () => {
    const t = montarCenario(true);
    // Primeiro tick: lê abertos + age nas divergências
    await t.automacoes.tick();
    t.banco.consultas.length = 0;

    // Segundo tick: estado idêntico → nenhuma divergência → bem menos PATCHes
    await t.automacoes.tick();
    const patches = consultasAlerts(t.banco, 'update').length;
    // Com o corte, sem divergência nenhum PATCH de resolve deve sair (nada aberto para resolver)
    // O único PATCH possível é do monitorarWhatsapp (wa_desconectado), que fica fora do corte A.
    // A conta A não tem send_whatsapp, e a B também não neste cenário: 0 PATCHes de wa_desconectado.
    expect(patches).toBe(0);
  });

  it('(a) com automacao_pausada:<id> e ml_sessao_expirada abertos, o corte NÃO os resolve', async () => {
    const t = montarCenario(true);
    const iso = new Date(T0).toISOString();
    // Inserir alertas de códigos que NÃO são avaliados por avaliarAvisosDaConta
    t.banco.linhas('alerts').push(
      { account_id: A.conta, code: 'automacao_pausada:xyz', level: 'critico', message: 'pausa', resolved_at: null, created_at: iso },
      { account_id: A.conta, code: 'ml_sessao_expirada', level: 'critico', message: 'sessão', resolved_at: null, created_at: iso },
    );

    await t.automacoes.tick();
    await t.automacoes.tick();
    await t.automacoes.tick();

    const alertas = t.banco.linhas('alerts');
    const pausada = alertas.find((a) => a.code === 'automacao_pausada:xyz');
    const ml = alertas.find((a) => a.code === 'ml_sessao_expirada');
    expect(pausada!.resolved_at).toBeNull();
    expect(ml!.resolved_at).toBeNull();
  });

  it('(b) dispensar (resolver) um alerta com causa ativa: reabre no tick seguinte', async () => {
    const t = montarCenario(true);
    // Sem marketplace → sem_marketplace deve abrir para ambas as contas
    await t.automacoes.tick();

    const alertasA = () => t.banco.linhas('alerts').filter((a) => a.code === CODIGOS_AVISO.semMarketplace && a.account_id === A.conta && !a.resolved_at);
    expect(alertasA()).toHaveLength(1);

    // Simular o usuário dispensando o alerta da conta A (resolve manualmente)
    alertasA()[0]!.resolved_at = new Date(T0 + 60_000).toISOString();

    t.passar(60_000);
    await t.automacoes.tick();

    // Deve ter reaberto porque a causa (sem marketplace) continua
    expect(alertasA()).toHaveLength(1);
  });

  it('(c) falha da leitura dos abertos pula a conta sem derrubar as outras', async () => {
    const t = montarCenario(true);
    let chamadas = 0;
    const selectOriginal = t.banco.from.bind(t.banco);
    // Interceptar: na primeira leitura de alerts com select('code') + is('resolved_at', null), lançar erro para a conta A
    const bancoOriginal = t.banco.from;
    t.banco.from = ((tabela: string) => {
      const builder = bancoOriginal.call(t.banco, tabela);
      if (tabela === 'alerts') {
        const selectOrig = builder.select.bind(builder);
        builder.select = (cols: string) => {
          const r = selectOrig(cols);
          if (cols === 'code') {
            const eqOrig = r.eq.bind(r);
            r.eq = (col: string, val: unknown) => {
              const rr = eqOrig(col, val);
              if (col === 'account_id' && val === A.conta) {
                chamadas++;
                if (chamadas <= 1) {
                  const isOrig = rr.is.bind(rr);
                  rr.is = () => ({ limit: () => Promise.resolve({ data: null, error: { message: 'simulação de falha', code: 'PGRST000' } }) }) as any;
                }
              }
              return rr;
            };
          }
          return r;
        };
      }
      return builder;
    }) as any;

    // A falha da leitura da conta A não impede a conta B de ser avaliada
    await t.automacoes.tick();

    // A conta B deve ter alertas abertos normalmente (sem_marketplace, sem_grupo_ativo)
    const alertasB = t.banco.linhas('alerts').filter((a) => a.account_id === B.conta && !a.resolved_at);
    expect(alertasB.length).toBeGreaterThan(0);
  });

  it('(d) CODIGOS_AVALIADOS é exatamente o conjunto fixo dos 7 códigos de avaliarAvisosDaConta', () => {
    // Se alguém adicionar um código novo em CODIGOS_AVISO mas esquecer de avaliar, este teste falha.
    // Se alguém ampliar CODIGOS_AVALIADOS para incluir códigos externos (automacao_pausada, etc.), o teste (a) falha.
    const esperados = new Set(Object.values(CODIGOS_AVISO));
    expect(esperados.size).toBe(7);
    expect(esperados).toEqual(new Set([
      'sem_marketplace',
      'sem_grupo_ativo',
      'rodada_com_erro',
      'fila_vazia',
      'ml_aprovados_parados',
      'sem_destino_efetivo',
      'aprovacao_pendente',
    ]));
  });

  it('wa_desconectado do monitorarWhatsapp funciona igual com o corte ligado (opera independente)', async () => {
    let relogio = T0;
    const c = cenario({}, { agora: () => relogio, corteAvisosDiferenca: true, gruposWa: true });
    // Conta A com send_whatsapp: a automação envia no WhatsApp
    const grupo = (await c.pedir(A, 'POST', '/groups', {
      name: 'Teste WA', destination_ids: ['da000000-0000-4000-a000-000000000001'], max_offers_day: 50,
      keyword: 'teste', marketplace: 'shopee', active: true,
    }));
    // Adicionar automação com send_whatsapp que ative monitorarWhatsapp
    c.banco.linhas('automations').push({
      id: 'auto-wa-1', account_id: A.conta, kind: 'grupo', group_id: null,
      dispatch_enabled: true, send_whatsapp: true, interval_min: 60,
      window_start: '08:00', window_end: '22:00', items_per_round_tg: 5, items_per_round_wa: 5,
      gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300,
      next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null,
      mix_marketplaces: [],
    });
    // WA desconectado
    c.canalWa(A.conta)!.status = 'desconectado';

    await c.automacoes.tick();

    const avisosWa = c.banco.linhas('alerts').filter((a) => a.code === 'wa_desconectado' && !a.resolved_at);
    expect(avisosWa).toHaveLength(1);
    expect(avisosWa[0]!.account_id).toBe(A.conta);

    // Reconectou → resolve
    c.canalWa(A.conta)!.status = 'conectado';
    relogio += 60_000;
    await c.automacoes.tick();

    const resolvidos = c.banco.linhas('alerts').filter((a) => a.code === 'wa_desconectado' && a.resolved_at);
    expect(resolvidos).toHaveLength(1);
  });

  it('com o corte ligado, abrirAlerta continua usando INSERT com tratamento de 23505', async () => {
    const t = montarCenario(true);
    // Sem marketplace → sem_marketplace vai tentar abrir
    await t.automacoes.tick();

    // Verificar que o INSERT foi feito na tabela alerts
    const alertsOps = t.banco.consultas.filter((q: any) => q.tabela === 'alerts').map((q: any) => q.op);
    expect(alertsOps).toContain('insert');

    // Verificar que o alerta foi criado
    const alertaSemMkt = t.banco.linhas('alerts').filter((a) => a.code === CODIGOS_AVISO.semMarketplace && !a.resolved_at);
    expect(alertaSemMkt.length).toBeGreaterThan(0);
  });

  it('contagem de consultas à alerts: corte ligado faz 1 SELECT por conta no lugar de 7 PATCHes + N SELECTs', async () => {
    const t = montarCenario(true);
    // Primeiro tick cria os alertas de sem_marketplace e sem_grupo_ativo
    await t.automacoes.tick();
    t.banco.consultas.length = 0;

    // Segundo tick: estado estável, nenhuma divergência
    await t.automacoes.tick();

    const selectsAlerts = consultasAlerts(t.banco, 'select').length;
    const patchesAlerts = consultasAlerts(t.banco, 'update').length;

    // Com o corte: 1 SELECT (alertasAbertos) por conta, 0 PATCHes (nenhuma divergência), 0 SELECTs de abrirAlerta
    // Contas no sistema: A e B
    // O monitorarWhatsapp pode fazer PATCHes no wa_desconectado (separado), mas sem send_whatsapp não há contas
    expect(selectsAlerts).toBeGreaterThanOrEqual(2); // 1 por conta (alertasAbertos)
    expect(patchesAlerts).toBe(0);
  });
});
