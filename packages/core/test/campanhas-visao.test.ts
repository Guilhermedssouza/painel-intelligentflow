import { describe, expect, it } from 'vitest';
import { diagnosticoCampanha, funilCampanha, statusCampanha, type ResumoCampanha } from '../src/index';

const base: ResumoCampanha = {
  gasto_centavos: 0,
  visitas: 322,
  botao: 11,
  entradas: 0,
  custo_por_entrada_centavos: null,
  motivo_sem_custo: 'sem_entradas',
  custo_diario: true,
  serie: [],
};
const ctx = { status: 'encerrada' as const, grupos: 1, semMonitoramento: 0 };

describe('statusCampanha', () => {
  const c = { starts_on: '2026-11-20', ends_on: '2026-11-24' };
  it('agendada, rodando e encerrada, com os dois dias inclusos', () => {
    expect(statusCampanha(c, '2026-11-19')).toBe('agendada');
    expect(statusCampanha(c, '2026-11-20')).toBe('rodando');
    expect(statusCampanha(c, '2026-11-24')).toBe('rodando');
    expect(statusCampanha(c, '2026-11-25')).toBe('encerrada');
  });
});

describe('funilCampanha', () => {
  it('calcula a taxa de cada etapa sobre a anterior', () => {
    const f = funilCampanha({ visitas: 322, botao: 11, entradas: 3 });
    expect(f.map((e) => e.taxaDaAnterior)).toEqual([null, 3.4, 27.3]);
  });
  it('não divide por zero', () => {
    expect(funilCampanha({ visitas: 0, botao: 0, entradas: 0 }).map((e) => e.taxaDaAnterior)).toEqual([null, null, null]);
  });
  it('link excluído não tem funil', () => {
    expect(funilCampanha({ visitas: null, botao: null, entradas: 2 })).toEqual([]);
  });
});

describe('diagnosticoCampanha', () => {
  it('o teste real de 20 a 22/11: página ponte perde quase todos e falta lançar o gasto', () => {
    const t = diagnosticoCampanha(base, ctx).map((a) => a.titulo);
    expect(t).toContain('Falta lançar o gasto');
    expect(t).toContain('Só 3,4% de quem visita clica no botão');
  });
  it('poucas visitas não geram comentário sobre taxa', () => {
    const t = diagnosticoCampanha({ ...base, visitas: 20, botao: 0 }, ctx).map((a) => a.titulo);
    expect(t.some((x) => x.startsWith('Só '))).toBe(false);
  });
  it('grupo sem monitoramento avisa e não culpa o grupo marcado', () => {
    const t = diagnosticoCampanha({ ...base, botao: 40 }, { ...ctx, semMonitoramento: 1 }).map((a) => a.titulo);
    expect(t).toContain('O Monitoramento não está vendo o grupo');
    expect(t).not.toContain('Teve clique no botão e nenhuma entrada');
  });
  it('mostra o custo com a ressalva de que é estimativa', () => {
    const a = diagnosticoCampanha({ ...base, gasto_centavos: 4765, entradas: 3, botao: 60, custo_por_entrada_centavos: 1588 }, ctx);
    const info = a.find((x) => x.tom === 'info');
    expect(info?.titulo).toContain('15,88');
    expect(info?.texto).toContain('igual ou maior');
  });
  it('link sem visitas mas com entradas avisa que a entrada não é do link', () => {
    const t = diagnosticoCampanha({ ...base, visitas: 0, botao: 0, entradas: 3 }, ctx).map((a) => a.titulo);
    expect(t).toContain('Este link não recebeu visitas no período');
  });
  it('link excluído é o único achado', () => {
    expect(diagnosticoCampanha({ ...base, visitas: null, botao: null }, ctx)).toHaveLength(1);
  });
  it('campanha rodando sem problema diz que está normal', () => {
    const r = { ...base, gasto_centavos: 2000, botao: 80, entradas: 40, custo_por_entrada_centavos: null };
    expect(diagnosticoCampanha({ ...r, custo_por_entrada_centavos: null }, { ...ctx, status: 'rodando' })[0]?.tom).toBe('ok');
  });
});
