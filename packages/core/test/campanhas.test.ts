// Item 3 — Campanhas sem Meta. Os nomes dos testes citam o critério de aceite (docs/03-FASES.md).
import { describe, expect, it } from 'vitest';
import {
  AVISO_ESTIMATIVA_CAMPANHA,
  centavosDeTexto,
  custoPorEntrada,
  diaBrasiliaDe,
  ehDia,
  formatarCentavos,
  gastoForaDoPeriodo,
  janelaCampanha,
  MAX_CENTAVOS_LANCAMENTO,
  monitoramentoIncompleto,
  recursoDaRota,
  resumoCampanha,
  sobreposicoes,
  somarGasto,
  validarCampanha,
  validarGasto,
} from '../src';

const LINK = '11111111-1111-4111-8111-111111111111';
const G1 = '22222222-2222-4222-8222-222222222221';
const G2 = '22222222-2222-4222-8222-222222222222';
const G3 = '22222222-2222-4222-8222-222222222223';
const CAMP = { starts_on: '2026-11-10', ends_on: '2026-11-12' };
/** Instante a partir da hora de Brasília. */
const brt = (dia: string, hora: string) => new Date(`${dia}T${hora}-03:00`).toISOString();
const DEPOIS = Date.parse(brt('2026-11-20', '12:00:00'));

describe('C1 — janela em horário de Brasília', () => {
  it('começa às 00:00 de Brasília do primeiro dia e termina (exclusive) às 00:00 do dia seguinte ao último', () => {
    const j = janelaCampanha(CAMP, DEPOIS);
    expect(j.deIso).toBe('2026-11-10T03:00:00.000Z');
    expect(j.ateIso).toBe('2026-11-13T03:00:00.000Z');
    expect(j.dias).toEqual(['2026-11-10', '2026-11-11', '2026-11-12']);
  });

  it('23:59:59 do último dia conta; 00:00:00 do dia seguinte e 23:59:59 da véspera não', () => {
    const r = resumoCampanha({
      campanha: CAMP,
      gastos: [],
      visitasEm: [],
      botaoEm: [],
      entradasEm: [brt('2026-11-09', '23:59:59'), brt('2026-11-10', '00:00:00'), brt('2026-11-12', '23:59:59'), brt('2026-11-13', '00:00:00')],
      agoraMs: DEPOIS,
    });
    expect(r.entradas).toBe(2);
    expect(r.serie.map((p) => p.entradas)).toEqual([1, 0, 1]);
  });

  it('o dia é o de Brasília, não o UTC: 22h de Brasília do dia 10 (01h UTC do dia 11) é dia 10', () => {
    expect(diaBrasiliaDe(Date.parse('2026-11-11T01:00:00Z'))).toBe('2026-11-10');
    const r = resumoCampanha({ campanha: CAMP, gastos: [], visitasEm: ['2026-11-11T01:00:00Z'], botaoEm: [], entradasEm: [], agoraMs: DEPOIS });
    expect(r.serie.map((p) => p.visitas)).toEqual([1, 0, 0]);
  });
});

describe('C2 — campanha em andamento e campanha futura', () => {
  it('em andamento: a série vai só até hoje (Brasília)', () => {
    expect(janelaCampanha(CAMP, Date.parse(brt('2026-11-11', '08:00:00'))).dias).toEqual(['2026-11-10', '2026-11-11']);
    // 01h UTC do dia 12 ainda é dia 11 em Brasília
    expect(janelaCampanha(CAMP, Date.parse('2026-11-12T01:00:00Z')).dias).toEqual(['2026-11-10', '2026-11-11']);
  });

  it('ainda não começou: nenhum dia, tudo zero, sem custo', () => {
    const r = resumoCampanha({ campanha: CAMP, gastos: [], visitasEm: [], botaoEm: [], entradasEm: [], agoraMs: Date.parse(brt('2026-11-09', '23:00:00')) });
    expect(r.serie).toEqual([]);
    expect(r).toMatchObject({ entradas: 0, visitas: 0, botao: 0, gasto_centavos: 0, custo_por_entrada_centavos: null });
  });
});

describe('C3 — gasto em centavos inteiros', () => {
  it('R$ 0,10 + R$ 0,20 = 30 centavos exatos', () => {
    expect(somarGasto([{ amount_cents: 10 }, { amount_cents: 20 }])).toBe(30);
    expect(0.1 + 0.2).not.toBe(0.3); // o motivo de não usar reais em float
  });

  it('lançamento que não é inteiro positivo estoura em vez de somar errado', () => {
    for (const ruim of [10.5, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => somarGasto([{ amount_cents: ruim }])).toThrow();
  });
});

describe('C4 — custo por entrada', () => {
  it('gasto ÷ entradas, arredondado ao centavo', () => {
    expect(custoPorEntrada(1000, 3)).toEqual({ centavos: 333, motivo: null });
    expect(custoPorEntrada(1000, 6)).toEqual({ centavos: 167, motivo: null });
    expect(custoPorEntrada(5000, 50)).toEqual({ centavos: 100, motivo: null });
  });

  it('sem entradas ou sem gasto: null com motivo; nunca 0, Infinity ou NaN', () => {
    expect(custoPorEntrada(1000, 0)).toEqual({ centavos: null, motivo: 'sem_entradas' });
    expect(custoPorEntrada(0, 10)).toEqual({ centavos: null, motivo: 'sem_gasto' });
    expect(custoPorEntrada(0, 0)).toEqual({ centavos: null, motivo: 'sem_entradas' });
  });

  it('o resumo usa o gasto total e as entradas da janela', () => {
    const r = resumoCampanha({
      campanha: CAMP,
      gastos: [{ day: null, amount_cents: 3000 }, { day: '2026-11-10', amount_cents: 1500 }],
      visitasEm: [brt('2026-11-10', '10:00:00'), brt('2026-11-11', '10:00:00')],
      botaoEm: [brt('2026-11-10', '10:01:00')],
      entradasEm: [brt('2026-11-10', '11:00:00'), brt('2026-11-11', '11:00:00'), brt('2026-11-12', '11:00:00'), brt('2026-11-30', '11:00:00')],
      agoraMs: DEPOIS,
    });
    expect(r).toMatchObject({ gasto_centavos: 4500, visitas: 2, botao: 1, entradas: 3, custo_por_entrada_centavos: 1500, motivo_sem_custo: null });
  });

  it('link excluído: visitas e botão null; entradas e custo continuam', () => {
    const r = resumoCampanha({ campanha: CAMP, gastos: [{ day: null, amount_cents: 1000 }], visitasEm: null, botaoEm: null, entradasEm: [brt('2026-11-10', '11:00:00')], agoraMs: DEPOIS });
    expect(r).toMatchObject({ visitas: null, botao: null, entradas: 1, custo_por_entrada_centavos: 1000 });
  });
});

describe('C5 — série diária', () => {
  const base = { campanha: CAMP, visitasEm: [], botaoEm: [], entradasEm: [brt('2026-11-10', '09:00:00'), brt('2026-11-10', '10:00:00'), brt('2026-11-12', '09:00:00')], agoraMs: DEPOIS };

  it('todo lançamento com dia: gasto e custo por dia (lançamentos do mesmo dia somam)', () => {
    const r = resumoCampanha({ ...base, gastos: [{ day: '2026-11-10', amount_cents: 700 }, { day: '2026-11-10', amount_cents: 300 }, { day: '2026-11-11', amount_cents: 500 }] });
    expect(r.custo_diario).toBe(true);
    expect(r.serie).toEqual([
      { dia: '2026-11-10', visitas: 0, botao: 0, entradas: 2, gasto_centavos: 1000, custo_por_entrada_centavos: 500 },
      { dia: '2026-11-11', visitas: 0, botao: 0, entradas: 0, gasto_centavos: 500, custo_por_entrada_centavos: null },
      { dia: '2026-11-12', visitas: 0, botao: 0, entradas: 1, gasto_centavos: 0, custo_por_entrada_centavos: null },
    ]);
  });

  it('um lançamento sem dia: gasto e custo do dia ficam null em TODOS os dias; o total continua', () => {
    const r = resumoCampanha({ ...base, gastos: [{ day: '2026-11-10', amount_cents: 700 }, { day: null, amount_cents: 300 }] });
    expect(r.custo_diario).toBe(false);
    expect(r.gasto_centavos).toBe(1000);
    expect(r.serie.every((p) => p.gasto_centavos === null && p.custo_por_entrada_centavos === null)).toBe(true);
    expect(r.serie.map((p) => p.entradas)).toEqual([2, 0, 1]);
  });

  it('sem lançamento nenhum: não finge gasto zero por dia', () => {
    const r = resumoCampanha({ ...base, gastos: [] });
    expect(r.custo_diario).toBe(false);
    expect(r.serie[0]!.gasto_centavos).toBeNull();
  });
});

describe('C6 — texto → centavos sem float', () => {
  it('aceita', () => {
    expect(centavosDeTexto('12,34')).toBe(1234);
    expect(centavosDeTexto('1.234,56')).toBe(123456);
    expect(centavosDeTexto('12')).toBe(1200);
    expect(centavosDeTexto('12.5')).toBe(1250);
    expect(centavosDeTexto('12,5')).toBe(1250);
    expect(centavosDeTexto(' R$ 0,07 ')).toBe(7);
    expect(centavosDeTexto('1.234')).toBe(123400);
    expect(centavosDeTexto('1.234.567,89')).toBe(123456789);
    expect(centavosDeTexto('0,29')).toBe(29); // 0.29 * 100 em float dá 28.999999999999996
    expect(centavosDeTexto('1,15')).toBe(115); // 1.15 * 100 em float dá 114.99999999999999
  });

  it('recusa', () => {
    for (const ruim of ['', '  ', 'abc', '-5', '0', '0,00', '12,345', '1,234', '12.345,6.7', '1e3', '12,', ',50', '1 000', '12.345.67', 12, null, undefined]) {
      expect(centavosDeTexto(ruim), String(ruim)).toBeNull();
    }
  });

  it('formatarCentavos: inteiro → texto', () => {
    expect(formatarCentavos(123456)).toBe('R$ 1.234,56');
    expect(formatarCentavos(7)).toBe('R$ 0,07');
    expect(formatarCentavos(100000000)).toBe('R$ 1.000.000,00');
    expect(formatarCentavos(333)).toBe('R$ 3,33');
  });
});

describe('C7 — sobreposição de campanhas', () => {
  const c = { id: 'c1', name: 'Esta', destination_ids: [G1, G2], starts_on: '2026-11-10', ends_on: '2026-11-12' };
  const outra = (id: string, grupos: string[], de: string, ate: string) => ({ id, name: `Outra ${id}`, destination_ids: grupos, starts_on: de, ends_on: ate });

  it('grupo em comum E dia em comum: avisa com o nome e só os grupos divididos', () => {
    expect(sobreposicoes(c, [outra('c2', [G2, G3], '2026-11-11', '2026-11-20')])).toEqual([{ campanha_id: 'c2', nome: 'Outra c2', destination_ids: [G2] }]);
  });

  it('termina no dia X e a outra começa no dia X: sobrepõe (nas duas pontas)', () => {
    expect(sobreposicoes(c, [outra('c2', [G1], '2026-11-12', '2026-11-30')])).toHaveLength(1);
    expect(sobreposicoes(c, [outra('c2', [G1], '2026-11-01', '2026-11-10')])).toHaveLength(1);
  });

  it('sem dia em comum, sem grupo em comum, ou ela mesma: nada', () => {
    expect(sobreposicoes(c, [outra('c2', [G1], '2026-11-13', '2026-11-30')])).toEqual([]);
    expect(sobreposicoes(c, [outra('c2', [G1], '2026-11-01', '2026-11-09')])).toEqual([]);
    expect(sobreposicoes(c, [outra('c2', [G3], '2026-11-10', '2026-11-12')])).toEqual([]);
    expect(sobreposicoes(c, [c])).toEqual([]);
  });
});

describe('C8 — monitoramento incompleto', () => {
  it('primeiro evento em dia posterior ao início, ou nenhum evento: avisa com a data', () => {
    expect(
      monitoramentoIncompleto(CAMP, [
        { destination_id: G1, primeiroEventoEm: brt('2026-10-01', '10:00:00') }, // já monitorado antes
        { destination_id: G2, primeiroEventoEm: brt('2026-11-11', '00:00:00') }, // começou no 2º dia
        { destination_id: G3, primeiroEventoEm: null },
      ]),
    ).toEqual([
      { destination_id: G2, desde: '2026-11-11' },
      { destination_id: G3, desde: null },
    ]);
  });

  it('primeiro evento no próprio primeiro dia não avisa (não dá para saber se faltou algo)', () => {
    expect(monitoramentoIncompleto(CAMP, [{ destination_id: G1, primeiroEventoEm: brt('2026-11-10', '23:59:59') }])).toEqual([]);
  });
});

describe('C9 — validação da campanha', () => {
  const ok = { name: '  Black Friday ', smart_link_id: LINK, destination_ids: [G1], starts_on: '2026-11-10', ends_on: '2026-11-12' };
  const erro = (extra: Record<string, unknown>) => {
    const r = validarCampanha({ ...ok, ...extra });
    return r.ok ? null : r.erro;
  };

  it('aceita e apara o nome; um dia só vale', () => {
    expect(validarCampanha(ok)).toEqual({ ok: true, dados: { ...ok, name: 'Black Friday' } });
    expect(validarCampanha({ ...ok, ends_on: '2026-11-10' }).ok).toBe(true);
  });

  it('nome', () => {
    expect(erro({ name: '   ' })).toContain('nome');
    expect(erro({ name: 'x'.repeat(81) })).toContain('80');
    expect(erro({ name: 'x'.repeat(80) })).toBeNull();
    expect(erro({ name: 42 })).toContain('nome');
  });

  it('período: obrigatório, data que existe, fim ≥ início, até 366 dias', () => {
    expect(erro({ starts_on: undefined })).toContain('primeiro');
    expect(erro({ ends_on: null })).toContain('último');
    expect(erro({ starts_on: '2026-02-30' })).not.toBeNull();
    expect(erro({ starts_on: '10/11/2026' })).not.toBeNull();
    expect(erro({ ends_on: '2026-11-09' })).toContain('antes');
    expect(erro({ starts_on: '2026-01-01', ends_on: '2027-01-01' })).toBeNull(); // 366 dias
    expect(erro({ starts_on: '2026-01-01', ends_on: '2027-01-02' })).toContain('366');
    expect(ehDia('2024-02-29')).toBe(true);
    expect(ehDia('2026-02-29')).toBe(false);
  });

  it('link e grupos', () => {
    expect(erro({ smart_link_id: null })).toContain('link');
    expect(erro({ smart_link_id: 'abc' })).toContain('link');
    expect(erro({ destination_ids: [] })).toContain('grupo');
    expect(erro({ destination_ids: 'x' })).toContain('grupo');
    expect(erro({ destination_ids: [G1, 'x'] })).toContain('inválido');
    expect(erro({ destination_ids: [G1, G1.toUpperCase()] })).toContain('duas vezes');
    expect(erro({ destination_ids: Array.from({ length: 21 }, (_, i) => `22222222-2222-4222-8222-${String(i).padStart(12, '0')}`) })).toContain('20');
    expect(validarCampanha(null).ok).toBe(false);
    expect(validarCampanha([]).ok).toBe(false);
  });
});

describe('R4 (parte pura) — validação do lançamento de gasto', () => {
  const HOJE_11 = Date.parse(brt('2026-11-11', '15:00:00'));
  const erro = (corpo: unknown, agora = HOJE_11) => {
    const r = validarGasto(corpo, CAMP, agora);
    return r.ok ? null : r.erro;
  };

  it('aceita inteiro em centavos, com ou sem dia', () => {
    expect(validarGasto({ amount_cents: 1234 }, CAMP, HOJE_11)).toEqual({ ok: true, dados: { day: null, amount_cents: 1234 } });
    expect(validarGasto({ amount_cents: 1, day: '2026-11-10' }, CAMP, HOJE_11)).toEqual({ ok: true, dados: { day: '2026-11-10', amount_cents: 1 } });
    expect(validarGasto({ amount_cents: MAX_CENTAVOS_LANCAMENTO, day: '' }, CAMP, HOJE_11).ok).toBe(true);
    expect(erro({ amount_cents: 500, day: '2026-11-11' })).toBeNull(); // hoje vale
  });

  it('recusa quebrado, texto, zero, negativo e acima do teto', () => {
    for (const v of [12.5, '1234', 0, -100, Number.NaN, null, undefined, MAX_CENTAVOS_LANCAMENTO + 1, 1e20]) expect(erro({ amount_cents: v }), String(v)).not.toBeNull();
    expect(erro(null)).not.toBeNull();
  });

  it('recusa dia fora do período, dia inválido e dia futuro', () => {
    expect(erro({ amount_cents: 100, day: '2026-11-09' })).toContain('dentro da campanha');
    expect(erro({ amount_cents: 100, day: '2026-11-13' })).toContain('dentro da campanha');
    expect(erro({ amount_cents: 100, day: '2026-02-30' })).toContain('inválido');
    expect(erro({ amount_cents: 100, day: '2026-11-12' })).toContain('ainda não chegou');
    // 01h UTC do dia 12 ainda é dia 11 em Brasília: dia 12 continua futuro
    expect(erro({ amount_cents: 100, day: '2026-11-12' }, Date.parse('2026-11-12T01:00:00Z'))).toContain('ainda não chegou');
    expect(erro({ amount_cents: 100, day: '2026-11-12' }, Date.parse('2026-11-12T03:00:00Z'))).toBeNull();
  });
});

describe('R6 (parte pura) — lançamento datado fora do período novo', () => {
  it('devolve o primeiro dia que ficaria de fora; sem dia nunca fica de fora', () => {
    const gastos = [{ day: null }, { day: '2026-11-12' }, { day: '2026-11-10' }];
    expect(gastoForaDoPeriodo(gastos, { starts_on: '2026-11-10', ends_on: '2026-11-12' })).toBeNull();
    expect(gastoForaDoPeriodo(gastos, { starts_on: '2026-11-11', ends_on: '2026-11-11' })).toBe('2026-11-10');
    expect(gastoForaDoPeriodo(gastos, { starts_on: '2026-11-10', ends_on: '2026-11-11' })).toBe('2026-11-12');
    expect(gastoForaDoPeriodo([{ day: null }], { starts_on: '2030-01-01', ends_on: '2030-01-02' })).toBeNull();
  });
});

describe('R7 (parte pura) — rotas que exigem o recurso campanhas', () => {
  it('criar, editar e lançar gasto exigem; listar, abrir e excluir não', () => {
    expect(recursoDaRota('POST', '/campanhas')).toBe('campanhas');
    expect(recursoDaRota('POST', '/campanhas/abc')).toBe('campanhas');
    expect(recursoDaRota('POST', '/campanhas/abc/gastos')).toBe('campanhas');
    expect(recursoDaRota('GET', '/campanhas')).toBeNull();
    expect(recursoDaRota('GET', '/campanhas/abc')).toBeNull();
    expect(recursoDaRota('DELETE', '/campanhas/abc')).toBeNull();
    expect(recursoDaRota('DELETE', '/campanhas/abc/gastos/def')).toBeNull();
  });
});

describe('T1 (parte pura) — texto do aviso', () => {
  it('diz que é estimativa, explica o porquê e não promete custo real', () => {
    expect(AVISO_ESTIMATIVA_CAMPANHA).toContain('estimativa');
    expect(AVISO_ESTIMATIVA_CAMPANHA).toContain('todas as entradas do grupo');
    expect(AVISO_ESTIMATIVA_CAMPANHA.toLowerCase()).not.toContain('custo real');
    expect(AVISO_ESTIMATIVA_CAMPANHA.toLowerCase()).not.toContain('entrada real');
  });
});
