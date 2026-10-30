import { describe, expect, it } from 'vitest';
import { diferencaDescartes, lojaRendeu, notaLojaSemEnvio, notaMixSemOferta, ordemLojasMix } from '../src';

/** Aleatório determinístico: devolve a sequência dada, repetindo a última. */
const seq = (...v: number[]) => {
  let i = 0;
  return () => v[Math.min(i++, v.length - 1)]!;
};

describe('ordemLojasMix', () => {
  it('sem lojas devolve vazio e com uma só devolve ela', () => {
    expect(ordemLojasMix([], undefined, seq(0))).toEqual([]);
    expect(ordemLojasMix(['shopee'], 'shopee', seq(0))).toEqual(['shopee']);
  });

  it('a primeira nunca é a da rodada anterior, e a anterior fica por último', () => {
    for (const r of [0, 0.3, 0.6, 0.99]) {
      const ordem = ordemLojasMix(['shopee', 'mercadolivre', 'aliexpress'], 'mercadolivre', seq(r, r, r));
      expect(ordem[0]).not.toBe('mercadolivre');
      expect(ordem[ordem.length - 1]).toBe('mercadolivre');
      expect(new Set(ordem).size).toBe(3);
    }
  });

  it('não repete loja e traz todas as opções', () => {
    const ordem = ordemLojasMix(['shopee', 'mercadolivre', 'aliexpress', 'amazon'], undefined, seq(0.5, 0.1, 0.9, 0.2));
    expect([...ordem].sort()).toEqual(['aliexpress', 'amazon', 'mercadolivre', 'shopee']);
  });

  it('ignora opções repetidas', () => {
    expect(ordemLojasMix(['shopee', 'shopee'], undefined, seq(0))).toEqual(['shopee']);
  });

  it('com duas lojas e anterior, a outra vem primeiro', () => {
    expect(ordemLojasMix(['shopee', 'mercadolivre'], 'shopee', seq(0))).toEqual(['mercadolivre', 'shopee']);
  });

  it('anterior que não está nas opções é ignorada', () => {
    expect(ordemLojasMix(['shopee', 'aliexpress'], 'mercadolivre', seq(0, 0))).toHaveLength(2);
  });
});

describe('lojaRendeu', () => {
  it('só conta quando saiu ao menos um post a mais', () => {
    expect(lojaRendeu(0, 0)).toBe(false);
    expect(lojaRendeu(0, 1)).toBe(true);
    expect(lojaRendeu(4, 4)).toBe(false);
    expect(lojaRendeu(4, 7)).toBe(true);
  });
});

describe('diferencaDescartes', () => {
  it('devolve só o que a loja nova descartou, do maior para o menor', () => {
    const antes = [{ chave: 'poucas_vendas', rotulo: 'Poucas vendas', total: 5 }];
    const depois = [
      { chave: 'poucas_vendas', rotulo: 'Poucas vendas', total: 8 },
      { chave: 'repetido', rotulo: 'Repetido', total: 10 },
      { chave: 'sem_desconto', rotulo: 'Sem desconto', total: 0 },
    ];
    expect(diferencaDescartes(antes, depois)).toEqual([
      { chave: 'repetido', rotulo: 'Repetido', total: 10 },
      { chave: 'poucas_vendas', rotulo: 'Poucas vendas', total: 3 },
    ]);
  });

  it('sem diferença devolve vazio', () => {
    const d = [{ chave: 'repetido', rotulo: 'Repetido', total: 2 }];
    expect(diferencaDescartes(d, d)).toEqual([]);
  });
});

describe('notas do Mix', () => {
  it('explica a loja que veio vazia e quem vem a seguir', () => {
    expect(notaLojaSemEnvio({ loja: 'Shopee', buscados: 0, enfileirados: 0, descartes: [], proxima: 'Mercado Livre' })).toBe(
      'Mix: Shopee não trouxe nenhum produto, e nenhum post saiu por ela. Tentei Mercado Livre em seguida.',
    );
  });

  it('mostra quantos vieram, quantos entraram e os 3 principais descartes', () => {
    const n = notaLojaSemEnvio({
      loja: 'Shopee',
      buscados: 54,
      enfileirados: 0,
      descartes: [
        { chave: 'a', rotulo: 'Poucas vendas', total: 21 },
        { chave: 'b', rotulo: 'Repetido', total: 14 },
        { chave: 'c', rotulo: 'Sem desconto', total: 7 },
        { chave: 'd', rotulo: 'Outro', total: 1 },
      ],
    });
    expect(n).toBe('Mix: Shopee trouxe 54 produtos, 0 entraram na fila; o resto caiu em: Poucas vendas 21, Repetido 14, Sem desconto 7, e nenhum post saiu por ela.');
    expect(n).not.toContain('Outro');
  });

  it('singular e sem próxima loja', () => {
    const n = notaLojaSemEnvio({ loja: 'AliExpress', buscados: 1, enfileirados: 1, descartes: [] });
    expect(n).toBe('Mix: AliExpress trouxe 1 produto, 1 entrou na fila, e nenhum post saiu por ela.');
  });

  it('fecho quando nenhuma loja rendeu', () => {
    expect(notaMixSemOferta(1)).toBe('A loja do Mix não rendeu e a fila não tinha item pronto: nada saiu nesta rodada.');
    expect(notaMixSemOferta(3)).toBe('Nenhuma das 3 lojas do Mix rendeu e a fila não tinha item pronto: nada saiu nesta rodada.');
  });
});
