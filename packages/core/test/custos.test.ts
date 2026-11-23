import { describe, expect, it } from 'vitest';
import { calcularCusto, custoFixoMensalCentavos, custoPorConta, fatiasNormalizadas, horasPorContaDia, liquidoPorVenda, PARAMS_CUSTO_PADRAO as P } from '../src/custos';

const [basico, profissional, premium] = P.planos as [(typeof P.planos)[0], (typeof P.planos)[0], (typeof P.planos)[0]];

describe('custo fixo', () => {
  it('VPS + Supabase em dólar + Hostgator = R$ 338,74', () => {
    expect(custoFixoMensalCentavos(P)).toBe(33874);
  });
  it('a cotação muda só a parte do Supabase', () => {
    expect(custoFixoMensalCentavos({ ...P, cotacaoDolar: 6 })).toBe(15999 + 15000 + 2500);
  });
  it('valor negativo ou NaN conta como zero, nunca reduz o custo', () => {
    expect(custoFixoMensalCentavos({ ...P, vpsCentavos: -500, hostgatorCentavos: Number.NaN })).toBe(15375);
  });
});

describe('líquido por venda (Kiwify 8,99% + R$ 2,49)', () => {
  it('Básico R$ 27 → R$ 22,08', () => expect(liquidoPorVenda(basico, P).liquidoCentavos).toBe(2208));
  it('Profissional R$ 57 → R$ 49,39', () => expect(liquidoPorVenda(profissional, P).liquidoCentavos).toBe(4939));
  it('Premium R$ 97 → R$ 85,79', () => expect(liquidoPorVenda(premium, P).liquidoCentavos).toBe(8579));
  it('sem imposto informado, avisa que é antes do imposto', () => {
    const l = liquidoPorVenda(basico, P);
    expect(l.antesDoImposto).toBe(true);
    expect(l.impostoCentavos).toBeNull();
  });
  it('com imposto informado, desconta sobre o preço bruto', () => {
    const l = liquidoPorVenda(basico, { ...P, impostoPercent: 6 });
    expect(l.antesDoImposto).toBe(false);
    expect(l.impostoCentavos).toBe(162);
    expect(l.liquidoCentavos).toBe(2208 - 162);
  });
  it('preço zero não gera líquido negativo', () => {
    expect(liquidoPorVenda({ ...basico, precoCentavos: 0 }, P).liquidoCentavos).toBe(0);
  });
});

describe('capacidade (rodadas simultâneas)', () => {
  it('horas por conta: base + acréscimo por grupo acima de 3', () => {
    expect(horasPorContaDia(basico, P)).toBeCloseTo(2, 10);
    expect(horasPorContaDia(profissional, P)).toBeCloseTo(3.05, 10);
    expect(horasPorContaDia(premium, P)).toBeCloseTo(6.05, 10);
  });
  it('4 espaços × 24 h × 70% = 67,2 h por dia', () => {
    expect(calcularCusto(P).horasUteis).toBeCloseTo(67.2, 10);
  });
  it('contas por plano e no mix 60/30/10', () => {
    const r = calcularCusto(P);
    expect(r.planos.map((p) => p.contasSoDestePlano)).toEqual([33, 22, 11]);
    expect(r.horasPorContaMedia).toBeCloseTo(2.72, 10);
    expect(r.contasNoMix).toBe(24);
  });
  it('mais rodadas simultâneas, mais capacidade', () => {
    expect(calcularCusto({ ...P, rodadasSimultaneas: 8 }).contasNoMix).toBe(49);
  });
  it('as fatias do mix são normalizadas', () => {
    expect(fatiasNormalizadas(P.planos)).toEqual([0.6, 0.3, 0.1].map((x) => expect.closeTo(x, 10)));
    expect(fatiasNormalizadas([{ ...basico, fatiaMix: 0 }, { ...premium, fatiaMix: 0 }])).toEqual([0.5, 0.5]);
  });
});

describe('equilíbrio e lucro', () => {
  it('líquido médio do mix e contas para cobrir o custo fixo', () => {
    const r = calcularCusto(P);
    expect(r.liquidoMedioCentavos).toBe(3664);
    expect(r.contasParaEquilibrio).toBe(10);
    expect(r.equilibrioAcimaDaCapacidade).toBe(false);
  });
  it('no limite de 24 contas sobra dinheiro e o custo por conta cai', () => {
    const r = calcularCusto(P);
    expect(r.custoPorContaNoLimiteCentavos).toBe(1411);
    expect(r.lucroNoLimiteCentavos).toBe(24 * 3664 - 33874);
  });
  it('imposto alto pode inviabilizar: líquido ≤ 0 não tem equilíbrio', () => {
    const r = calcularCusto({ ...P, impostoPercent: 95 });
    expect(r.contasParaEquilibrio).toBeNull();
  });
  it('avisa quando o equilíbrio passa da capacidade', () => {
    const r = calcularCusto({ ...P, rodadasSimultaneas: 1 });
    expect(r.contasNoMix).toBeLessThan(r.contasParaEquilibrio!);
    expect(r.equilibrioAcimaDaCapacidade).toBe(true);
  });
  it('custo por conta sem contas não é Infinity', () => {
    expect(custoPorConta(33874, 0)).toBeNull();
    expect(custoPorConta(33874, 2)).toBe(16937);
  });
});
