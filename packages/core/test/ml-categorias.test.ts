import { describe, expect, it } from 'vitest';
import { alvosMl, alvosMlDaColeta, CATEGORIAS_ML_AUTOMATICAS, palavrasGerais, proximaCategoria } from '../src';

describe('rodízio de categorias do Mercado Livre (modo geral)', () => {
  it('alvosMl: subs de cada categoria (ou a própria categoria sem subs), na ordem, sem repetidos', () => {
    expect(alvosMl([{ id: 'MLB1051', subs: ['MLB1055', 'MLB1056'] }, { id: 'MLB1000', subs: [] }, { id: 'MLB1648', subs: ['MLB1055'] }])).toEqual(['MLB1055', 'MLB1056', 'MLB1000']);
    expect(alvosMl([{ id: 'MLB1051', subs: [] }])).toEqual(['MLB1051']);
    expect(alvosMl([])).toEqual([]);
    expect(alvosMl(undefined)).toEqual([]);
  });

  it('palavrasGerais: ML com a categoria da vez busca por categoria; sem ela, só mais vendidos; outras lojas não mudam', () => {
    expect(palavrasGerais('mercadolivre', 'fone', 'MLB1055')).toEqual([{ palavra: '', origem: 'MLB1055', categoria: 'MLB1055' }]);
    expect(palavrasGerais('mercadolivre', 'fone')).toEqual([{ palavra: '', origem: 'mais vendidos' }]);
    expect(palavrasGerais('shopee', 'fone', 'MLB1055')).toEqual([{ palavra: '', origem: 'mais vendidos' }]);
    expect(palavrasGerais('aliexpress', 'pet', 'MLB1055')).toEqual([{ palavra: 'pet', origem: 'pet' }]);
  });

  it('o rodízio sobre os alvos passa por todos em ordem, volta ao primeiro e, com alvo desconhecido, recomeça', () => {
    const alvos = alvosMl([{ id: 'A1', subs: ['B1', 'B2'] }, { id: 'C1', subs: [] }]);
    let atual: string | null = null;
    const vistos: string[] = [];
    for (let i = 0; i < 4; i++) vistos.push((atual = proximaCategoria(atual, alvos)));
    expect(vistos).toEqual(['B1', 'B2', 'C1', 'B1']);
    expect(proximaCategoria('saiu do grupo', alvos)).toBe('B1');
  });

  it('02/11: alvosMlDaColeta usa as categorias do grupo; sem elas, o rodízio automático (só códigos MLB, sem repetidos)', () => {
    expect(alvosMlDaColeta([{ id: 'MLB1000', subs: [] }])).toEqual(['MLB1000']);
    expect(alvosMlDaColeta([])).toEqual([...CATEGORIAS_ML_AUTOMATICAS]);
    expect(alvosMlDaColeta(undefined)).toEqual([...CATEGORIAS_ML_AUTOMATICAS]);
    expect(CATEGORIAS_ML_AUTOMATICAS.length).toBeGreaterThanOrEqual(5);
    expect(CATEGORIAS_ML_AUTOMATICAS.every((c) => /^MLB\d{1,12}$/.test(c))).toBe(true);
    expect(new Set(CATEGORIAS_ML_AUTOMATICAS).size).toBe(CATEGORIAS_ML_AUTOMATICAS.length);
  });
});
