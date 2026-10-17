import { describe, expect, it } from 'vitest';
import { contarDescartes, MARKETPLACE_IDS, MARKETPLACES, marketplaceAtivo, marketplaceInfo, temRecurso, totalDescartados } from './index';

describe('catálogo de marketplaces', () => {
  it('tem exatamente as 9 lojas do enum do banco, na mesma ordem', () => {
    expect(MARKETPLACES.map((m) => m.id)).toEqual([...MARKETPLACE_IDS]);
  });

  it('marca como experimentais Mercado Livre (7A: nada foi chamado ao vivo), Temu e Shein', () => {
    expect(MARKETPLACES.filter((m) => m.experimental).map((m) => m.id)).toEqual(['mercadolivre', 'temu', 'shein']);
  });

  it('Mercado Livre: "Testar e Salvar" ativo desde a 7A; Amazon (7B) e Awin seguem desligados', () => {
    expect(MARKETPLACES.filter(marketplaceAtivo).map((m) => m.id)).toEqual(['mercadolivre', 'shopee', 'aliexpress']);
  });

  it('Mercado Livre tem dois blocos de credencial (app e sessão) e só a sessão é obrigatória', () => {
    const ml = marketplaceInfo('mercadolivre');
    expect(ml.blocos).toHaveLength(2);
    expect(ml.campos.map((c) => [c.chave, c.segredo, c.obrigatorio, c.bloco === ml.blocos![c.chave.startsWith('client') ? 0 : 1]!.titulo])).toEqual([
      ['client_id', false, false, true],
      ['client_secret', true, false, true],
      ['cookie', true, true, true],
      ['csrf_token', true, true, true],
    ]);
    expect(ml.campos.find((c) => c.chave === 'cookie')!.tipo).toBe('textarea');
    expect(ml.avisoCartao).toMatch(/DevTools.*EXPIRAM/);
  });

  it('sessão expirada é aviso da loja, não descarte de produto: fica fora do total de descartados', () => {
    const c = contarDescartes(['sessao_expirada', 'sem_imagem']);
    expect(c.find((x) => x.chave === 'sessao_expirada')!.rotulo).toMatch(/Sessão do Mercado Livre expirada/);
    expect(totalDescartados(c)).toBe(1);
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
