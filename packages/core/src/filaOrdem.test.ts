import { describe, expect, it } from 'vitest';
import { aprovacaoPendente, mensagemAprovacaoPendente } from './avisos';
import { ehOrigemItem, moverNaFila, ordenarFilaDeEnvio, priorizarUmMl } from './fila';

const it_ = (id: string, status: string, h: number, position: number | null = null) => ({ id, status, position, created_at: new Date(Date.UTC(2026, 9, 1, h)).toISOString() });
const ids = (l: { id: string }[]) => l.map((i) => i.id);

describe('ordenarFilaDeEnvio', () => {
  it('ordem manual vem antes de tudo, por position crescente', () => {
    const l = [it_('velho-aprovado', 'aprovado', 1), it_('pos2', 'pendente', 9, 2), it_('pos1', 'pendente', 8, 1), it_('fresco', 'pendente', 7)];
    expect(ids(ordenarFilaDeEnvio(l, ['fresco']))).toEqual(['pos1', 'pos2', 'velho-aprovado', 'fresco']);
  });
  it('sem posição: aprovado na mão → frescos da rodada → idade', () => {
    const l = [it_('p-velho', 'pendente', 1), it_('p-fresco', 'pendente', 5), it_('aprovado', 'aprovado', 6), it_('p-novo', 'pendente', 4)];
    expect(ids(ordenarFilaDeEnvio(l, ['p-fresco']))).toEqual(['aprovado', 'p-fresco', 'p-velho', 'p-novo']);
  });
  it('position 0 e negativa contam como ordem manual; não altera a lista de entrada', () => {
    const l = [it_('a', 'aprovado', 1), it_('zero', 'pendente', 3, 0), it_('neg', 'pendente', 3, -2)];
    expect(ids(ordenarFilaDeEnvio(l))).toEqual(['neg', 'zero', 'a']);
    expect(ids(l)).toEqual(['a', 'zero', 'neg']);
  });
});

const m = (id: string, marketplace: string, h: number, position: number | null = null) => ({ ...it_(id, 'pendente', h, position), marketplace });

describe('priorizarUmMl', () => {
  it('sobe o ML mais antigo quando nenhum cabe nas vagas', () => {
    const l = [m('s1', 'shopee', 1), m('s2', 'shopee', 2), m('s3', 'aliexpress', 3), m('ml', 'mercadolivre', 4)];
    expect(ids(priorizarUmMl(l, 3))).toEqual(['ml', 's1', 's2', 's3']);
  });
  it('não mexe se já há ML nas vagas, nem se não há ML na fila', () => {
    const a = [m('s1', 'shopee', 1), m('ml', 'mercadolivre', 2), m('s2', 'shopee', 3)];
    expect(ids(priorizarUmMl(a, 2))).toEqual(['s1', 'ml', 's2']);
    const b = [m('s1', 'shopee', 1), m('s2', 'shopee', 2)];
    expect(ids(priorizarUmMl(b, 2))).toEqual(['s1', 's2']);
  });
  it('respeita a ordem manual: o ML entra logo depois dos itens com posição', () => {
    const l = [m('p1', 'shopee', 9, 1), m('p2', 'shopee', 8, 2), m('s1', 'shopee', 1), m('ml', 'mercadolivre', 4)];
    expect(ids(priorizarUmMl(l, 2))).toEqual(['p1', 'p2', 'ml', 's1']);
  });
  it('vagas 0 não muda nada e a entrada não é alterada', () => {
    const l = [m('s1', 'shopee', 1), m('ml', 'mercadolivre', 4)];
    expect(ids(priorizarUmMl(l, 0))).toEqual(['s1', 'ml']);
    priorizarUmMl(l, 1);
    expect(ids(l)).toEqual(['s1', 'ml']);
  });
});

describe('moverNaFila', () => {
  const base = () => ordenarFilaDeEnvio([it_('a', 'aprovado', 1), it_('b', 'pendente', 2), it_('c', 'pendente', 3), it_('d', 'pendente', 4)]);
  const aplicar = (l: ReturnType<typeof base>, m: { id: string; position: number }[]) =>
    ids(ordenarFilaDeEnvio(l.map((i) => ({ ...i, position: m.find((x) => x.id === i.id)?.position ?? i.position }))));

  it('primeiro: o item vira o 1º; os de baixo (sem ordem manual) continuam sem posição', () => {
    const l = base();
    const m = moverNaFila(l, 'c', 'primeiro')!;
    expect(aplicar(l, m)).toEqual(['c', 'a', 'b', 'd']);
    expect(m.find((x) => x.id === 'd')).toBeUndefined();
  });
  it('subir e descer trocam com o vizinho', () => {
    const l = base();
    expect(aplicar(l, moverNaFila(l, 'c', 'subir')!)).toEqual(['a', 'c', 'b', 'd']);
    expect(aplicar(l, moverNaFila(l, 'b', 'descer')!)).toEqual(['a', 'c', 'b', 'd']);
  });
  it('no limite não muda nada; id fora da lista = null', () => {
    const l = base();
    expect(moverNaFila(l, 'a', 'subir')).toEqual([]);
    expect(moverNaFila(l, 'a', 'primeiro')).toEqual([]);
    expect(moverNaFila(l, 'd', 'descer')).toEqual([]);
    expect(moverNaFila(l, 'zzz', 'primeiro')).toBeNull();
  });
  it('sobre uma fila que já tem posições, mantém tudo consistente', () => {
    let l = base();
    for (const [id, acao] of [['d', 'primeiro'], ['c', 'primeiro'], ['b', 'subir'], ['a', 'descer']] as const) {
      const m = moverNaFila(l, id, acao)!;
      l = ordenarFilaDeEnvio(l.map((i) => ({ ...i, position: m.find((x) => x.id === i.id)?.position ?? i.position })));
    }
    expect(new Set(l.filter((i) => i.position != null).map((i) => i.position)).size).toBe(l.filter((i) => i.position != null).length);
  });
});

describe('origem e aviso', () => {
  it('lista fechada de origens', () => {
    for (const o of ['automacao', 'disparo_manual', 'busca_manual', 'extensao']) expect(ehOrigemItem(o)).toBe(true);
    for (const o of ['', 'Automacao', 'manual', null, undefined, 1]) expect(ehOrigemItem(o)).toBe(false);
  });
  it('aviso de aprovação parada', () => {
    expect(aprovacaoPendente(0)).toBe(false);
    expect(aprovacaoPendente(3)).toBe(true);
    expect(mensagemAprovacaoPendente(3, 'Casa', 0)).toContain('3 ofertas esperando sua aprovação no grupo "Casa"');
    expect(mensagemAprovacaoPendente(1, 'Casa', 2)).toContain('1 oferta esperando');
  });
});
