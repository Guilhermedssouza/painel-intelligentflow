import { describe, expect, it } from 'vitest';
import { contarFilaMl, explicarRodada, notasMl, type FilaMl } from '../src';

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

describe('notasMl (02/11): por que nenhum ML saiu', () => {
  const vazia: FilaMl = { prontos: 0, catalogoPendente: 0, aguardandoAprovacao: 0 };
  const rep = { chave: 'repetido', rotulo: 'Repetido (já na fila ou enviado no período)', total: 16 };
  const semDesc = { chave: 'sem_desconto', rotulo: 'Sem desconto informado', total: 11 };
  const cat = { chave: 'ml_catalogo', rotulo: 'Mercado Livre: catálogo (preço não garantido no link; grupo no automático)', total: 3 };

  it('caso real de 02/11 08h: coleta sem entrada + fila só com catálogo gera nota (antes: notes = [])', () => {
    const n = notasMl({ enviados: 0, semCategoria: true, coleta: { vieram: 36, entraram: 0, descartes: [semDesc, cat, rep] }, fila: { ...vazia, catalogoPendente: 10 } });
    expect(n).toEqual([
      'Mercado Livre: a coleta trouxe 36 e nenhum entrou (Repetido (já na fila ou enviado no período): 16; Sem desconto informado: 11; Mercado Livre: catálogo (preço não garantido no link; grupo no automático): 3). Sem categoria no grupo, o Mercado Livre devolve sempre os mesmos mais vendidos: escolha categorias em Grupos → Editar.',
      'Mercado Livre: 10 na fila e todos são de catálogo: catálogo só sai aprovado na Fila (confira o preço em "Abrir anúncio").',
    ]);
  });

  it('com categoria no grupo não manda escolher categoria; com repetido fora do topo também não', () => {
    expect(notasMl({ enviados: 0, semCategoria: false, coleta: { vieram: 36, entraram: 0, descartes: [rep] }, fila: vazia })[0]).not.toMatch(/categorias/);
    expect(notasMl({ enviados: 0, semCategoria: true, coleta: { vieram: 36, entraram: 0, descartes: [{ ...rep, total: 2 }, semDesc] }, fila: vazia })[0]).not.toMatch(/categorias/);
  });

  it('rodada sem coleta e fila vazia (01/11 11h–17h) diz que não há nada para enviar', () => {
    expect(notasMl({ enviados: 0, semCategoria: true, fila: vazia })).toEqual(['Mercado Livre: nenhum item na fila para enviar.']);
  });

  it('coleta que enfileirou explica que só sai na próxima rodada, sem dizer "fila vazia"', () => {
    expect(notasMl({ enviados: 0, semCategoria: false, coleta: { vieram: 36, entraram: 1, descartes: [] }, fila: vazia })).toEqual([
      'Mercado Livre: 1 entrou na fila nesta coleta. A coleta não envia: ele sai a partir da próxima rodada.',
    ]);
  });

  it('prontos guardados, catálogo misto e aguardando aprovação; com ML enviado não há nota', () => {
    const n = notasMl({ enviados: 0, semCategoria: false, fila: { prontos: 2, catalogoPendente: 1, aguardandoAprovacao: 3 } });
    expect(n).toEqual([
      'Mercado Livre: 2 prontos ficaram na fila para as próximas rodadas (rateio até a próxima coleta ou tetos).',
      'Mercado Livre: 1 na fila é de catálogo: catálogo só sai aprovado na Fila (confira o preço em "Abrir anúncio").',
      'Mercado Livre: 3 aguardando aprovação na Fila (grupo no semi-automático).',
    ]);
    expect(notasMl({ enviados: 1, semCategoria: true, fila: { ...vazia, catalogoPendente: 5 } })).toEqual([]);
  });

  it('contarFilaMl usa a regra da reserva: catálogo pendente nunca é pronto; aprovado sempre é', () => {
    const itens = [
      { status: 'pendente', ml_catalog: true },
      { status: 'aprovado', ml_catalog: true },
      { status: 'pendente', ml_catalog: false },
      { status: 'pendente', ml_catalog: null },
    ];
    expect(contarFilaMl(itens, { ml_require_approval: false })).toEqual({ prontos: 3, catalogoPendente: 1, aguardandoAprovacao: 0 });
    expect(contarFilaMl(itens, { ml_require_approval: true })).toEqual({ prontos: 1, catalogoPendente: 1, aguardandoAprovacao: 2 });
    // coluna ausente = exige aprovação (falha segura, como na rodada)
    expect(contarFilaMl(itens, {})).toEqual({ prontos: 1, catalogoPendente: 1, aguardandoAprovacao: 2 });
  });
});
