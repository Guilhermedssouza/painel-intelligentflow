// Travas de cobertura do corte B (e A+B) levantadas pelas mutações M2/M4/M5 de 01/12/2026.
// Regras destes testes:
//  - todo id é UUID: o BancoFalso devolve 22P02 em .eq('id', <não-uuid>) e o try/catch por conta de avaliarAvisos
//    engole o erro; com id não-UUID o ramo "flag desligada" aborta no meio e o teste passa por vacuidade;
//  - cada teste confere que NENHUM console.error foi emitido (erro engolido = teste inválido);
//  - chamam avaliarAvisos direto (sem o resto do tick), para isolar o que o agendador faria por conta própria.

import { CODIGOS_AVISO } from '@intelligentflow/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { avaliarAvisos } from '../src/automacoes/avisos';
import type { LinhaAutomacao } from '../src/automacoes/db';
import { BancoFalso } from './bancoFalso';
import { A, B, cenario, DESTINO_A } from './cenario';
import { esperarErros } from './guardaErros';

const T0 = Date.parse('2026-10-07T10:00:00-03:00');
const uuid = (prefixo: string, n: number) => `${prefixo}000000-0000-4000-a000-${String(n).padStart(12, '0')}`;

let erros: string[];
beforeEach(() => {
  erros = [];
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void erros.push(a.join(' ')));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

function automacao(id: string, conta: string): LinhaAutomacao {
  return {
    id, account_id: conta, kind: 'mix', group_id: null, mix_marketplaces: ['shopee'],
    dispatch_enabled: true, send_whatsapp: false, interval_min: 60, window_start: '08:00', window_end: '22:00',
    items_per_round_tg: 5, items_per_round_wa: 0, gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300,
    next_cycle_at: null, last_dispatch_at: null, paused_reason: null, paused_at: null, state: null,
  } as unknown as LinhaAutomacao;
}

const abertos = (banco: BancoFalso, conta: string, code: string) =>
  banco.linhas('alerts').filter((a) => a.account_id === conta && a.code === code && !a.resolved_at);

describe('BancoFalso: filtros encadeados (hipótese "não encadeia .eq()" da M4)', () => {
  it('dois .eq() encadeados filtram pelos DOIS (AND), não só pelo último nem só pelo primeiro', async () => {
    const banco = new BancoFalso();
    banco.linhas('dispatch_groups').push(
      { id: uuid('a1', 1), account_id: A.conta, active: true },
      { id: uuid('a1', 2), account_id: A.conta, active: false },
      { id: uuid('a1', 3), account_id: B.conta, active: true },
      { id: uuid('a1', 4), account_id: B.conta, active: false },
    );
    const r = (await banco.from('dispatch_groups').select('id').eq('account_id', A.conta).eq('active', true)) as { data: { id: string }[] };
    expect(r.data.map((l) => l.id)).toEqual([uuid('a1', 1)]);
    const inativos = (await banco.from('dispatch_groups').select('id').eq('active', false).eq('account_id', B.conta)) as { data: { id: string }[] };
    expect(inativos.data.map((l) => l.id)).toEqual([uuid('a1', 4)]);
    // os dois filtros ficam registrados na mesma consulta
    expect(banco.consultas.at(-1)!.filtros.map((f) => f.col)).toEqual(['active', 'account_id']);
  });
});

describe('M4: dispatch_groups lido SEM active no lote (decisão de sem_destino_efetivo igual à da main)', () => {
  const casos: { nome: string; esperaAbrir: boolean; montar: (b: BancoFalso) => string[] }[] = [
    {
      // main: grupos=[inativo] (idsGruposDaAutomacao e nomes não filtram active), sem destino → ABRE.
      // M4 (active=true na leitura): grupos=[] → semDestinoEfetivo ignora automação sem grupo → NÃO abre.
      nome: 'só grupo INATIVO e sem destino → abre',
      esperaAbrir: true,
      montar: (b) => {
        b.linhas('dispatch_groups').push({ id: uuid('b1', 1), account_id: A.conta, name: 'Inativo sem destino', active: false, ml_require_approval: false, require_approval: false });
        return [uuid('b1', 1)];
      },
    },
    {
      // main: grupos=[inativo com destino ativo, ativo sem destino] → "algum" tem destino → NÃO abre.
      // M4: grupos=[ativo sem destino] → ABRE.
      nome: 'grupo INATIVO com destino ativo + grupo ATIVO sem destino → NÃO abre',
      esperaAbrir: false,
      montar: (b) => {
        b.linhas('dispatch_groups').push(
          { id: uuid('b2', 1), account_id: A.conta, name: 'Inativo com destino', active: false, ml_require_approval: false, require_approval: false },
          { id: uuid('b2', 2), account_id: A.conta, name: 'Ativo sem destino', active: true, ml_require_approval: false, require_approval: false },
        );
        b.linhas('dispatch_group_destinations').push({ group_id: uuid('b2', 1), destination_id: DESTINO_A });
        return [uuid('b2', 1), uuid('b2', 2)];
      },
    },
    {
      // Cenário pedido na revisão. NÃO discrimina a M4 (com grupos=[] o core também não abre); fica como trava de
      // decisão igual à da main.
      nome: 'só grupo INATIVO com destino ativo → NÃO abre',
      esperaAbrir: false,
      montar: (b) => {
        b.linhas('dispatch_groups').push({ id: uuid('b3', 1), account_id: A.conta, name: 'Inativo com destino', active: false, ml_require_approval: false, require_approval: false });
        b.linhas('dispatch_group_destinations').push({ group_id: uuid('b3', 1), destination_id: DESTINO_A });
        return [uuid('b3', 1)];
      },
    },
  ];

  for (const caso of casos) {
    it(`${caso.nome} (flag B desligada e ligada = main)`, async () => {
      const decisoes: Record<string, number> = {};
      for (const corte of [false, true]) {
        const { banco } = cenario();
        const grupos = caso.montar(banco);
        const auto = automacao(uuid('b9', 1), A.conta);
        banco.linhas('automations').push(auto as unknown as Record<string, unknown>);
        for (const g of grupos) banco.linhas('automation_groups').push({ automation_id: auto.id, group_id: g });

        await avaliarAvisos(banco, [auto], T0, false, corte);

        decisoes[String(corte)] = abertos(banco, A.conta, CODIGOS_AVISO.semDestinoEfetivo).length;
        expect(erros, `corte=${corte}: avaliarAvisos engoliu um erro`).toEqual([]);
        expect(decisoes[String(corte)], `corte=${corte}`).toBe(caso.esperaAbrir ? 1 : 0);
      }
      expect(decisoes['true']).toBe(decisoes['false']);
    });
  }
});

describe('M5 (mutante equivalente): alertas de fora dos 7 códigos nunca recebem PATCH/INSERT', () => {
  const FORA = ['ml_sessao_expirada', 'ml_credencial_recusada', `automacao_pausada:${uuid('c1', 1)}`, 'wa_desconectado'];
  const SETE = Object.values(CODIGOS_AVISO) as string[];

  const configs: { nome: string; a: boolean; b: boolean }[] = [
    { nome: 'sem cortes (controle = main)', a: false, b: false },
    { nome: 'CORTE_AVISOS_DIFERENCA (A)', a: true, b: false },
    { nome: 'A + CORTE_LEITURA_POR_TICK (B)', a: true, b: true },
  ];

  for (const cfg of configs) {
    it(`${cfg.nome}: com condição de abrir e de resolver os 7, os 4 de fora ficam intactos`, async () => {
      const { banco } = cenario();
      const auto = automacao(uuid('c1', 2), A.conta);
      banco.linhas('automations').push(auto as unknown as Record<string, unknown>);
      const antes = (code: string) => ({ account_id: A.conta, code, level: 'info', message: `fora:${code}`, resolved_at: null, opened_at: new Date(T0).toISOString() });
      // fora dos 7: devem sobreviver
      for (const code of FORA) banco.linhas('alerts').push(antes(code));
      // dentro dos 7, abertos e SEM causa (sem automação com erro, sem fila_vazia): têm de ser resolvidos
      for (const code of [CODIGOS_AVISO.rodadaComErro, CODIGOS_AVISO.filaVazia]) banco.linhas('alerts').push(antes(code));
      // a conta A não tem loja nem grupo: sem_marketplace e sem_grupo_ativo têm de ABRIR
      const foraAntes = JSON.parse(JSON.stringify(FORA.map((c) => banco.linhas('alerts').find((a) => a.code === c)))) as unknown[];
      banco.consultas.length = 0;

      for (const agora of [T0, T0 + 60_000]) await avaliarAvisos(banco, [auto], agora, cfg.a, cfg.b);

      expect(erros, 'avaliarAvisos engoliu um erro').toEqual([]);
      // controle positivo: os 7 AGEM (senão o teste não prova nada)
      expect(abertos(banco, A.conta, CODIGOS_AVISO.semMarketplace)).toHaveLength(1);
      expect(abertos(banco, A.conta, CODIGOS_AVISO.semGrupoAtivo)).toHaveLength(1);
      expect(abertos(banco, A.conta, CODIGOS_AVISO.rodadaComErro)).toHaveLength(0);
      expect(abertos(banco, A.conta, CODIGOS_AVISO.filaVazia)).toHaveLength(0);
      // os 4 de fora: mesma linha, nenhum campo mudou, nenhuma linha nova com esses códigos
      const foraDepois = FORA.map((c) => banco.linhas('alerts').filter((a) => a.code === c));
      for (const l of foraDepois) expect(l).toHaveLength(1);
      expect(foraDepois.map((l) => l[0])).toEqual(foraAntes);
      // nenhum UPDATE em alerts que não esteja amarrado (eq code) a um dos 7
      const updates = banco.consultas.filter((q) => q.tabela === 'alerts' && q.op === 'update');
      expect(updates.length).toBeGreaterThan(0);
      for (const q of updates) {
        const code = q.filtros.find((f) => f.col === 'code' && f.op === 'eq')?.valor as string | undefined;
        expect(code && SETE.includes(code), `PATCH em alerts sem code dos 7: ${JSON.stringify(q.filtros)}`).toBe(true);
      }
      // o total de linhas = 4 de fora + 2 que existiam + 2 abertas agora (sem duplicar no 2º tick)
      expect(banco.linhas('alerts').filter((a) => a.account_id === A.conta)).toHaveLength(FORA.length + 2 + 2);
    });
  }
});

describe('Contagem de consultas por tick com ids UUID (o teste antigo usava ids não-UUID)', () => {
  it('3 automações com grupo, rodada e envio: A+B < A < sem cortes, sem erro engolido', async () => {
    async function medir(a: boolean, b: boolean) {
      const { banco } = cenario();
      const autos: LinhaAutomacao[] = [];
      for (let i = 1; i <= 3; i++) {
        const auto = automacao(uuid('d1', i), A.conta);
        autos.push(auto);
        banco.linhas('automations').push(auto as unknown as Record<string, unknown>);
        banco.linhas('dispatch_groups').push({ id: uuid('d2', i), account_id: A.conta, name: `G${i}`, active: true, ml_require_approval: false, require_approval: false });
        banco.linhas('automation_groups').push({ automation_id: auto.id, group_id: uuid('d2', i) });
        banco.linhas('automation_runs').push({ id: uuid('d3', i), account_id: A.conta, automation_id: auto.id, status: 'concluida', started_at: new Date(T0 - 60_000).toISOString() });
        banco.linhas('dispatches').push({ id: uuid('d4', i), account_id: A.conta, automation_id: auto.id, status: 'enviado', created_at: new Date(T0 - 60_000).toISOString() });
      }
      await avaliarAvisos(banco, autos, T0, a, b);
      banco.consultas.length = 0;
      await avaliarAvisos(banco, autos, T0 + 60_000, a, b);
      return banco.consultas.length;
    }
    const sem = await medir(false, false);
    const soA = await medir(true, false);
    const ab = await medir(true, true);
    expect(erros, 'avaliarAvisos engoliu um erro').toEqual([]);
    expect(soA).toBeLessThan(sem);
    expect(ab).toBeLessThan(soA);
  });
});

describe('M3: try/catch por conta sob A+B (falha numa conta não derruba as outras)', () => {
  it('conta com id inválido (22P02) logada e pulada; as contas A e B são avaliadas mesmo assim', async () => {
    esperarErros(/\[avisos\] conta conta-que-nao-e-uuid: .*uuid/); // o 22P02 da conta ruim é o objeto do teste
    const { banco } = cenario();
    // a conta ruim vem PRIMEIRO no laço de contasDoSistema; sem o try/catch o laço morreria nela
    banco.linhas('accounts').unshift({ id: 'conta-que-nao-e-uuid' });
    const auto = automacao(uuid('e1', 1), A.conta);
    banco.linhas('automations').push(auto as unknown as Record<string, unknown>);

    await avaliarAvisos(banco, [auto], T0, true, true);

    expect(erros.filter((e) => e.includes('conta-que-nao-e-uuid') && e.includes('uuid'))).toHaveLength(1);
    expect(abertos(banco, A.conta, CODIGOS_AVISO.semMarketplace)).toHaveLength(1);
    expect(abertos(banco, B.conta, CODIGOS_AVISO.semMarketplace)).toHaveLength(1);
  });
});


describe('M1 por VALOR: fallback individual quando o LIMIT 500 do lote trunca (rodada de erro antiga de outra automação)', () => {
  it('501 rodadas recentes da automação Y empurram a rodada de erro da X para fora do lote: corte B ligado = desligado', async () => {
    const resultado: Record<string, string[]> = {};
    for (const corte of [false, true]) {
      const { banco } = cenario();
      const X = automacao(uuid('f1', 1), A.conta);
      const Y = automacao(uuid('f1', 2), A.conta);
      for (const a of [X, Y]) banco.linhas('automations').push(a as unknown as Record<string, unknown>);
      // X: uma única rodada, ANTIGA, terminada com erro
      banco.linhas('automation_runs').push({ id: uuid('f2', 0), account_id: A.conta, automation_id: X.id, status: 'erro', started_at: new Date(T0 - 3_600_000).toISOString() });
      // Y: 501 rodadas concluídas, todas mais novas que a de X → o lote (order started_at desc, limit 500) só traz Y
      for (let i = 1; i <= 501; i++) {
        banco.linhas('automation_runs').push({ id: uuid('f3', i), account_id: A.conta, automation_id: Y.id, status: 'concluida', started_at: new Date(T0 - 60_000 - i * 1000).toISOString() });
      }
      banco.consultas.length = 0;

      await avaliarAvisos(banco, [X, Y], T0, false, corte);

      expect(erros, `corte=${corte}: avaliarAvisos engoliu um erro`).toEqual([]);
      if (corte) {
        const lote = banco.consultas.filter((q) => q.tabela === 'automation_runs' && q.filtros.some((f) => f.col === 'automation_id' && f.op === 'in'));
        expect(lote).toHaveLength(1); // o lote truncado foi de fato usado
        const individual = banco.consultas.filter((q) => q.tabela === 'automation_runs' && q.filtros.some((f) => f.col === 'automation_id' && f.op === 'eq'));
        expect(individual.length).toBeGreaterThanOrEqual(1); // e o fallback individual achou a X
      }
      resultado[String(corte)] = banco.linhas('alerts').filter((a) => a.account_id === A.conta && !a.resolved_at).map((a) => String(a.code)).sort();
      expect(resultado[String(corte)], `corte=${corte}`).toContain(CODIGOS_AVISO.rodadaComErro);
    }
    expect(resultado['true']).toEqual(resultado['false']);
  });
});
