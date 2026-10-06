import { describe, expect, it } from 'vitest';
import { calcularDesconto, formatarAvaliacoes, formatarNota, formatarPreco, limparCupom, normalizarTexto, precoParaCentavos, truncar } from '../src';

describe('formatarPreco', () => {
  it('inclui "R$" uma vez, com espaço comum', () => {
    expect(formatarPreco(14990)).toBe('R$ 149,90');
    expect(formatarPreco(123456)).toBe('R$ 1.234,56');
    expect(formatarPreco(5)).toBe('R$ 0,05');
  });
});

describe('calcularDesconto', () => {
  it('calcula pelos preços e arredonda', () => {
    expect(calcularDesconto(14990, 27990)).toBe(46);
    expect(calcularDesconto(1500, 10000)).toBe(85);
  });
  it('sem preço antigo maior, não há desconto', () => {
    expect(calcularDesconto(100, undefined)).toBeUndefined();
    expect(calcularDesconto(100, 100)).toBeUndefined();
    expect(calcularDesconto(100, 90)).toBeUndefined();
    expect(calcularDesconto(1000, 1004)).toBeUndefined(); // 0,4% arredonda para 0
  });
});

describe('precoParaCentavos', () => {
  it.each([
    [149.9, 14990],
    ['R$ 1.234,56', 123456],
    ['1234,56', 123456],
    ['1234.56', 123456],
    ['1,234.56', 123456],
    ['1.234', 123400],
    ['12.5', 1250],
    ['R$ 89', 8900],
  ])('%s → %s', (entrada, esperado) => expect(precoParaCentavos(entrada)).toBe(esperado));

  it.each([[null], [''], ['grátis'], [0], [-5], [Number.NaN]])('%s → undefined', (entrada) =>
    expect(precoParaCentavos(entrada)).toBeUndefined());
});

describe('outros', () => {
  it('nota e avaliações', () => {
    expect(formatarNota(4.85)).toBe('4,9');
    expect(formatarAvaliacoes(320)).toBe('320');
    expect(formatarAvaliacoes(45400)).toBe('45,4 mil');
  });
  it('normaliza sem acento, sem caixa, sem pontuação', () => {
    expect(normalizarTexto('  Pão-de-Açúcar  ÉLÉTRICO!! ')).toBe('pao de acucar eletrico');
  });
  it('trunca na palavra inteira', () => {
    expect(truncar('Fone de ouvido sem fio muito bom', 20)).toBe('Fone de ouvido sem...');
    expect(truncar('curto', 20)).toBe('curto');
  });
  it('cupom vazio vira undefined; válido vira caixa alta', () => {
    for (const c of [null, undefined, '', ' ', 'null', 'N/A', '-', 'Sem cupom']) expect(limparCupom(c)).toBeUndefined();
    expect(limparCupom(' promo10 ')).toBe('PROMO10');
  });
});
