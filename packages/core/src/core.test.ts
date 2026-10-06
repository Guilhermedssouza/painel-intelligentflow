import { describe, expect, it } from 'vitest';
import { MARKETPLACE_IDS, MARKETPLACES, marketplaceInfo, temRecurso } from './index';

describe('catálogo de marketplaces', () => {
  it('tem exatamente as 9 lojas do enum do banco, na mesma ordem', () => {
    expect(MARKETPLACES.map((m) => m.id)).toEqual([...MARKETPLACE_IDS]);
  });

  it('marca só Temu e Shein como experimentais', () => {
    expect(MARKETPLACES.filter((m) => m.experimental).map((m) => m.id)).toEqual(['temu', 'shein']);
  });

  it('acha a loja pelo id', () => {
    expect(marketplaceInfo('kabum').nome).toBe('KaBuM! (Awin)');
  });
});

describe('recursos do plano', () => {
  it('libera só o que está na lista do plano', () => {
    expect(temRecurso(['transmissao', 'monitoramento'], 'transmissao')).toBe(true);
    expect(temRecurso(['transmissao'], 'links')).toBe(false);
    expect(temRecurso([], 'links')).toBe(false);
    expect(temRecurso(null, 'links')).toBe(false);
  });
});
