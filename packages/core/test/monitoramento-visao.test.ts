import { describe, expect, it } from 'vitest';
import { achadosMonitoramento, baseInicial, type ResumoMonitoramento } from '../src/index';

const base: ResumoMonitoramento = {
  dias: 30,
  serie: [],
  entradas: 44,
  saidas: 45,
  saldo: -1,
  participantes: 36,
  evasao: 1,
  retencaoD7: { taxa: 0.447, base: 38 },
  retencaoD30: null,
};

describe('baseInicial', () => {
  it('atual − entradas + saídas, como a tela calcula', () => {
    expect(baseInicial(base)).toBe(37);
    expect(baseInicial({ ...base, participantes: null })).toBeNull();
  });
});

describe('achadosMonitoramento', () => {
  it('o grupo Achados do Dia Brasil em 30 dias: retenção baixa e grupo só trocando de gente', () => {
    const t = achadosMonitoramento(base).map((a) => a.titulo);
    expect(t).toContain('55,3% dos novos membros saem em até 7 dias');
    expect(t).toContain('O grupo está só trocando de gente: 44 entraram e 45 saíram');
    expect(t).toContain('Retenção de 30 dias ainda sem dados');
  });
  it('explica por que a evasão trava em 100% quando as saídas passam da base', () => {
    const a = achadosMonitoramento(base).find((x) => x.titulo.startsWith('O grupo está só trocando'));
    expect(a?.texto).toContain('100%');
  });
  it('retenção com base pequena não vira alarme', () => {
    const t = achadosMonitoramento({ ...base, retencaoD7: { taxa: 0.2, base: 4 } }).map((a) => a.titulo);
    expect(t).toContain('Poucos dados para medir a retenção');
    expect(t.some((x) => x.includes('saem em até 7 dias'))).toBe(false);
  });
  it('grupo crescendo com boa retenção só tem achados positivos', () => {
    const r = { ...base, entradas: 30, saidas: 5, saldo: 25, retencaoD7: { taxa: 0.8, base: 30 }, retencaoD30: { taxa: 0.7, base: 12 } };
    expect(achadosMonitoramento(r).every((a) => a.tom === 'ok')).toBe(true);
  });
  it('sem movimento avisa e para', () => {
    const a = achadosMonitoramento({ ...base, entradas: 0, saidas: 0, saldo: 0 });
    expect(a).toHaveLength(1);
    expect(a[0]?.titulo).toBe('Sem movimento neste período');
  });
});
