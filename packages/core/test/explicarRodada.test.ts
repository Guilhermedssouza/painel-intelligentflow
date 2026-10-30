import { describe, expect, it } from 'vitest';
import { explicarRodada } from '../src';

const base = { status: 'concluida', fetched: 54, queued: 4, sent_tg: 0, sent_wa: 0, discards: [], notes: [] as string[] };

describe('explicarRodada', () => {
  it('rodada concluída sem nenhum post: destaca o porquê e mostra os números', () => {
    const e = explicarRodada({
      ...base,
      discards: [
        { chave: 'b', rotulo: 'Repetido', total: 14 },
        { chave: 'a', rotulo: 'Poucas vendas', total: 21 },
        { chave: 'z', rotulo: 'Zerado', total: 0 },
      ],
      notes: ['Mix: loja sorteada nesta rodada: Shopee.'],
    });
    expect(e.nadaSaiu).toBe(true);
    expect(e.titulo).toBe('Nada saiu nesta rodada. Por quê:');
    expect(e.resumo).toBe('Veio 54 produtos · 4 entraram na fila · 0 posts saíram');
    expect(e.descartes).toEqual(['Poucas vendas: 21', 'Repetido: 14']);
    expect(e.notas).toEqual(['Mix: loja sorteada nesta rodada: Shopee.']);
  });

  it('rodada em que saiu post não é "nada saiu"', () => {
    const e = explicarRodada({ ...base, sent_tg: 2, sent_wa: 1 });
    expect(e.nadaSaiu).toBe(false);
    expect(e.titulo).toBe('Detalhes da última rodada');
    expect(e.resumo).toContain('3 posts saíram');
  });

  it('rodada com erro ou pausada sem post não vira "nada saiu" (o motivo é outro)', () => {
    expect(explicarRodada({ ...base, status: 'erro', reason: 'Erro inesperado na rodada.' }).nadaSaiu).toBe(false);
    expect(explicarRodada({ ...base, status: 'pausada' }).nadaSaiu).toBe(false);
  });

  it('o motivo da rodada entra primeiro nas notas, sem duplicar', () => {
    expect(explicarRodada({ ...base, reason: 'Fim da janela.', notes: ['a'] }).notas).toEqual(['Fim da janela.', 'a']);
    expect(explicarRodada({ ...base, reason: 'a', notes: ['a'] }).notas).toEqual(['a']);
  });

  it('singulares', () => {
    const e = explicarRodada({ ...base, fetched: 1, queued: 1, sent_tg: 1 });
    expect(e.resumo).toBe('Veio 1 produto · 1 entrou na fila · 1 post saiu');
  });

  it('não corta as notas', () => {
    const notas = ['1', '2', '3', '4', '5', '6'];
    expect(explicarRodada({ ...base, notes: notas }).notas).toHaveLength(6);
  });
});
