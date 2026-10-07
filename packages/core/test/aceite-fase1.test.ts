// Critérios de aceite da Fase 1 (docs/03-FASES.md), um teste por critério.
import { describe, expect, it } from 'vitest';
import { FILTROS_PADRAO, TEMPLATES_PRONTOS, contemPalavra, filtrarOferta, renderizar, renderizarTodas } from '../src';
import { oferta } from './fixtures';

describe('Aceite Fase 1', () => {
  it('"gel" não bloqueia "geladeira"', () => {
    expect(contemPalavra('Geladeira Frost Free 400L', 'gel')).toBe(false);
    const r = filtrarOferta(oferta({ title: 'Geladeira Frost Free 400L' }), { ...FILTROS_PADRAO, keywordsBloqueadas: ['gel'] });
    expect(r.aprovada).toBe(true);
    // e continua bloqueando a palavra inteira, sem acento e sem caixa
    const r2 = filtrarOferta(oferta({ title: 'Gél Fixador Extra Forte' }), { ...FILTROS_PADRAO, keywordsBloqueadas: ['GEL'] });
    expect(r2).toMatchObject({ aprovada: false, motivo: 'keyword_bloqueada' });
  });

  it('desconto de 85% é descartado', () => {
    const o = oferta({ price: 1500, originalPrice: 10000 }); // 85%
    expect(filtrarOferta(o, FILTROS_PADRAO)).toMatchObject({ aprovada: false, motivo: 'desconto_acima_do_maximo' });
    // vale mesmo com o grupo em "Sem filtros" (anti-desconto-falso é regra do sistema)
    expect(filtrarOferta(o, { ...FILTROS_PADRAO, filtrosAtivos: false })).toMatchObject({ aprovada: false });
    // o percentual informado pela loja é ignorado: o desconto é recalculado pelos preços
    expect(filtrarOferta({ ...o, discountPct: 30 }, FILTROS_PADRAO)).toMatchObject({ aprovada: false });
  });

  it('preço sai sem "R$ R$" em todos os templates prontos, nos dois canais', () => {
    const o = oferta({ coupon: 'PROMO10', installments: { count: 5, value: 2998, interestFree: true }, unitPrice: { value: 799, unit: 'L' } });
    for (const t of TEMPLATES_PRONTOS) {
      for (const canal of ['whatsapp', 'telegram'] as const) {
        for (const s of renderizarTodas({ template: t.template, oferta: o, canal })) {
          expect(s.texto, `${t.id}/${canal}`).not.toMatch(/R\$\s*R\$/);
          expect(s.texto, `${t.id}/${canal}`).toContain('R$ 149,90');
        }
      }
    }
  });

  it('título com "<" não quebra o HTML do Telegram', () => {
    const o = oferta({ title: 'Cabo USB-C <2m> & Carregador <b>Turbo' });
    const { texto } = renderizar({ template: '*{titulo}*', oferta: o, canal: 'telegram', semente: 'x' });
    expect(texto).toBe('<b>Cabo USB-C &lt;2m&gt; &amp; Carregador &lt;b&gt;Turbo</b>');
    // nenhuma tag além das que o motor gera
    expect(texto.match(/<\/?[a-z]+>/g)).toEqual(['<b>', '</b>']);
  });

  it('`_line` vazia não deixa linha em branco dupla', () => {
    const o = oferta({ coupon: undefined, installments: undefined, unitPrice: undefined });
    const template = 'Linha A\n\n{cupom_line}\n\n{parcelamento_line}\n{preco_por_unidade_line}\n\nLinha B';
    for (const canal of ['whatsapp', 'telegram'] as const) {
      const { texto } = renderizar({ template, oferta: o, canal, semente: 'x' });
      expect(texto).toBe('Linha A\n\nLinha B');
      expect(texto).not.toMatch(/\n\s*\n\s*\n/);
    }
    // inline no fim de uma linha também não deixa resto
    const inline = renderizar({ template: 'Por {preco}{cupom_line}\n{link}', oferta: o, canal: 'whatsapp', semente: 'x' });
    expect(inline.texto).toBe('Por R$ 149,90\nhttps://s.click.aliexpress.com/e/_abc_def');
    // e, com dado, vira uma linha própria
    const cheio = renderizar({ template: 'Por {preco}{cupom_line}', oferta: oferta({ coupon: 'abc' }), canal: 'whatsapp', semente: 'x' });
    expect(cheio.texto).toBe('Por R$ 149,90\n🏷️ Cupom: `ABC`');
  });

  it('mesma semente → mesma variante no preview e no envio', () => {
    const t = TEMPLATES_PRONTOS.find((x) => x.id === 'variantes')!.template;
    const o = oferta();
    for (const semente of ['item-1', 'item-2', '9f1c2e7a-0000-4000-8000-000000000001', '']) {
      const preview = renderizar({ template: t, oferta: o, canal: 'whatsapp', semente });
      const envioWa = renderizar({ template: t, oferta: o, canal: 'whatsapp', semente });
      const envioTg = renderizar({ template: t, oferta: o, canal: 'telegram', semente });
      expect(envioWa.variante).toBe(preview.variante);
      expect(envioWa.texto).toBe(preview.texto);
      expect(envioTg.variante).toBe(preview.variante);
    }
  });
});

// Decisão de 06/10/2026, revista em 07/10/2026 (3B): opção do grupo "aceitar ofertas sem desconto informado" (migration 0006).
describe('Oferta sem desconto nenhum (os dois casos)', () => {
  const semAncora = oferta({ marketplace: 'shopee', originalPrice: undefined });

  it('desligada: descarta', () => {
    expect(filtrarOferta(semAncora, FILTROS_PADRAO)).toMatchObject({ aprovada: false, motivo: 'sem_desconto' });
  });

  it('ligada: passa pelo filtro de desconto e todos os templates mostram só o preço atual, sem DE e sem %', () => {
    expect(filtrarOferta(semAncora, { ...FILTROS_PADRAO, aceitarSemDesconto: true }).aprovada).toBe(true);
    for (const t of TEMPLATES_PRONTOS) {
      for (const s of renderizarTodas({ template: t.template, oferta: semAncora, canal: 'telegram' })) {
        expect(s.texto, t.id).toContain('R$ 149,90');
        expect(s.texto, t.id).not.toMatch(/\bDE\b|De <s>|%|279,90/);
      }
    }
    const padrao = renderizar({ template: TEMPLATES_PRONTOS.find((t) => t.id === 'padrao_if')!.template, oferta: semAncora, canal: 'telegram', semente: 'x' });
    expect(padrao.texto).toContain('🔥 <b>POR R$ 149,90</b>');
  });
});
