// A tela de planos só promete as lojas que têm adaptador. Se uma loja nova ganhar adaptador (ou perder), este teste obriga a
// atualizar LOJAS_DISPONIVEIS, e com ela o texto de /planos.
import { LOJAS_DISPONIVEIS, MARKETPLACE_IDS } from '@intelligentflow/core';
import { describe, expect, it } from 'vitest';
import { criarAdaptadores } from '../src/marketplaces/registro';

describe('LOJAS_DISPONIVEIS = lojas com adaptador', () => {
  it('é exatamente o conjunto de adaptadores criados pelo worker', () => {
    expect([...LOJAS_DISPONIVEIS].sort()).toEqual(Object.keys(criarAdaptadores()).sort());
  });
  it('só tem lojas do catálogo', () => {
    for (const l of LOJAS_DISPONIVEIS) expect(MARKETPLACE_IDS as readonly string[]).toContain(l);
  });
});
