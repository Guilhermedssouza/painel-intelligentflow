import { describe, expect, it } from 'vitest';
import { CATALOGO_CATEGORIAS_ML, CATALOGO_COBRE_AUTOMATICAS, CATEGORIAS_ML_AUTOMATICAS, FILTROS_RECOMENDADOS, MAX_CATEGORIAS_ML, nomeCategoriaMl, palavrasGerais } from '../src';

describe('catálogo de categorias do ML por nome', () => {
  it('cobre todos os códigos do rodízio automático, sem repetir id nem nome', () => {
    expect(CATALOGO_COBRE_AUTOMATICAS).toBe(true);
    expect(CATALOGO_CATEGORIAS_ML.map((c) => c.id).sort()).toEqual([...CATEGORIAS_ML_AUTOMATICAS].sort());
    expect(new Set(CATALOGO_CATEGORIAS_ML.map((c) => c.nome)).size).toBe(CATALOGO_CATEGORIAS_ML.length);
    expect(CATALOGO_CATEGORIAS_ML.length).toBeLessThanOrEqual(MAX_CATEGORIAS_ML);
  });
  it('nomeCategoriaMl devolve o nome; código desconhecido volta como veio', () => {
    expect(nomeCategoriaMl('MLB1051')).toBe('Celulares e Telefones');
    expect(nomeCategoriaMl('MLB999999')).toBe('MLB999999');
  });
  it('filtros recomendados: desconto obrigatório (aceitar sem desconto desligado), 10–80%, nota 4, 50 avaliações', () => {
    expect(FILTROS_RECOMENDADOS).toEqual({ min_discount_pct: 10, max_discount_pct: 80, min_rating: 4, min_reviews: 50, accept_without_discount: false });
  });
  it('palavrasGerais do ML aceita várias categorias (uma busca por categoria) e uma só como antes', () => {
    expect(palavrasGerais('mercadolivre', 'x', ['MLB1051', 'MLB1574'])).toEqual([
      { palavra: '', origem: 'MLB1051', categoria: 'MLB1051' },
      { palavra: '', origem: 'MLB1574', categoria: 'MLB1574' },
    ]);
    expect(palavrasGerais('mercadolivre', 'x', 'MLB1051')).toEqual([{ palavra: '', origem: 'MLB1051', categoria: 'MLB1051' }]);
    expect(palavrasGerais('mercadolivre', 'x', [])).toEqual([{ palavra: '', origem: 'mais vendidos' }]);
  });
});
