import { describe, expect, it } from 'vitest';
import {
  HEADLINE_FALLBACK,
  LIMITE_LEGENDA_TELEGRAM,
  TEMPLATES_PRONTOS,
  TEXTO_EXTRA_PADRAO,
  TEXTO_SEM_CUPOM,
  escolherVariante,
  renderizar,
  renderizarTodas,
  separarVariantes,
  tamanhoTelegram,
  templatePronto,
  validarHeadline,
  type Canal,
} from '../src';
import { oferta } from './fixtures';

const wa = (template: string, extra: Parameters<typeof oferta>[0] = {}, opts: { textoExtra?: string; headline?: string } = {}) =>
  renderizar({ template, oferta: oferta(extra), canal: 'whatsapp', semente: 's', ...opts }).texto;
const tg = (template: string, extra: Parameters<typeof oferta>[0] = {}, opts: { textoExtra?: string; headline?: string } = {}) =>
  renderizar({ template, oferta: oferta(extra), canal: 'telegram', semente: 's', ...opts }).texto;

describe('variáveis', () => {
  it('preço, preço antigo, desconto e link', () => {
    expect(wa('{preco} | {preco_antigo} | {desconto} | {link}')).toBe(
      'R$ 149,90 | R$ 279,90 | 46% | https://s.click.aliexpress.com/e/_abc_def',
    );
    expect(wa('{link}', { affiliateUrl: undefined })).toBe('https://pt.aliexpress.com/item/1005001.html');
  });

  it('{preco_completo} com e sem preço antigo confiável', () => {
    expect(wa('{preco_completo}')).toBe('De ~R$ 279,90~ por *R$ 149,90* (46% OFF)');
    expect(tg('{preco_completo}')).toBe('De <s>R$ 279,90</s> por <b>R$ 149,90</b> (46% OFF)');
    expect(wa('{preco_completo}', { originalPrice: undefined })).toBe('Por *R$ 149,90*');
    expect(wa('{preco_completo}', { originalPrice: 14000 })).toBe('Por *R$ 149,90*'); // "de" menor que "por"
    expect(wa('{preco_antigo}{desconto}', { originalPrice: undefined })).toBe('');
  });

  it('loja, CTA, nota e avaliações', () => {
    expect(wa('{marketplace} / {cta} / {nota} / {avaliacoes}')).toBe('AliExpress / COMPRAR NO ALIEXPRESS / 4,8 / 1,2 mil');
    expect(wa('{marketplace} / {cta}', { marketplace: 'mercadolivre' })).toBe('Mercado Livre / COMPRAR NO MERCADO LIVRE');
    expect(wa('Nota {nota}', { rating: undefined })).toBe('Nota');
  });

  it('linhas `_line` com dado', () => {
    const o = { coupon: 'ofx', installments: { count: 5, value: 2998, interestFree: true }, unitPrice: { value: 799, unit: 'L' } };
    expect(wa('{preco}{parcelamento_line}{preco_por_unidade_line}{cupom_line}', o)).toBe(
      'R$ 149,90\n💳 Em 5x de R$ 29,98 sem juros\n📏 R$ 7,99 / L\n🏷️ Cupom: `OFX`',
    );
    expect(tg('{cupom_line}', o)).toBe('🏷️ Cupom: <code>OFX</code>');
    expect(wa('{parcelamento_line}', { installments: { count: 3, value: 5000, interestFree: false } })).toBe('💳 Em 3x de R$ 50,00');
    expect(wa('{parcelamento_line}', { installments: { count: 1, value: 14990, interestFree: true } })).toBe('');
  });

  it('{bloco_cupom} está sempre presente', () => {
    expect(wa('🎟️ {bloco_cupom}', { coupon: 'abc' })).toBe('🎟️ Cupom: `ABC`');
    expect(wa('🎟️ {bloco_cupom}', { coupon: 'null' })).toBe(`🎟️ ${TEXTO_SEM_CUPOM}`);
  });

  it('{texto_extra}: linha some quando vazio', () => {
    expect(wa('A\n{texto_extra}\nB', {}, { textoExtra: 'Prime grátis' })).toBe('A\nPrime grátis\nB');
    expect(wa('A\n{texto_extra}\nB')).toBe('A\nB');
    expect(wa('A\n{texto_extra}\nB', {}, { textoExtra: '   ' })).toBe('A\nB');
  });

  it('{headline} validada', () => {
    expect(wa('{headline}', {}, { headline: 'seu ouvido ganha silêncio no ônibus lotado' })).toBe('SEU OUVIDO GANHA SILÊNCIO NO ÔNIBUS LOTADO');
    expect(wa('{headline}')).toBe(HEADLINE_FALLBACK);
  });

  it('variável desconhecida fica como foi digitada e é reportada', () => {
    const r = renderizar({ template: 'Oi {nome} {preco}', oferta: oferta(), canal: 'whatsapp', semente: 's' });
    expect(r.texto).toBe('Oi {nome} R$ 149,90');
    expect(r.desconhecidas).toEqual(['nome']);
  });
});

describe('Telegram', () => {
  it('converte a marcação do template em HTML', () => {
    expect(tg('*negrito* _itálico_ ~riscado~ `código`')).toBe('<b>negrito</b> <i>itálico</i> <s>riscado</s> <code>código</code>');
  });

  it('marcação dentro do dado não vira formatação', () => {
    expect(tg('*{titulo}*', { title: 'Kit_2 *Pro* ~novo~ `x`' })).toBe('<b>Kit_2 *Pro* ~novo~ `x`</b>');
    expect(tg('_{link}_', { affiliateUrl: 'https://x.com/?a=b_c&d=e_f' })).toBe('<i>https://x.com/?a=b_c&amp;d=e_f</i>');
  });

  it('escapa & < > também no texto do template', () => {
    expect(tg('5 < 10 & 10 > 5 {preco}')).toBe('5 &lt; 10 &amp; 10 &gt; 5 R$ 149,90');
  });

  it('conta o texto visível (sem tags) e avisa quando passa de 1024', () => {
    expect(tamanhoTelegram('<b>a&lt;b</b>')).toBe(3);
    const curto = renderizar({ template: '*{titulo}*', oferta: oferta(), canal: 'telegram', semente: 's' });
    expect(curto.caracteres).toBe(oferta().title.length);
    expect(curto.excedeLegenda).toBe(false);
    const longo = renderizar({ template: '{titulo}', oferta: oferta({ title: 'x'.repeat(1025) }), canal: 'telegram', semente: 's' });
    expect(longo.caracteres).toBe(1025);
    expect(longo.excedeLegenda).toBe(true);
    const limite = renderizar({ template: '*{titulo}*', oferta: oferta({ title: 'y'.repeat(LIMITE_LEGENDA_TELEGRAM) }), canal: 'telegram', semente: 's' });
    expect(limite.excedeLegenda).toBe(false); // as tags <b></b> não contam
  });
});

describe('WhatsApp', () => {
  it('"*" e "~" do dado não quebram a formatação; link fica intacto', () => {
    expect(wa('*{titulo}*', { title: 'Fone *Pro* ~X~' })).toBe('*Fone ∗Pro∗ ∼X∼*');
    expect(wa('{link}', { affiliateUrl: 'https://x.com/a*b~c' })).toBe('https://x.com/a*b~c');
  });
});

describe('variantes', () => {
  it('separa por linha com só "---" e ignora vazias', () => {
    expect(separarVariantes('A\n---\nB\n  ---  \nC\n---\n\n')).toEqual(['A', 'B', 'C']);
    expect(separarVariantes('A --- B')).toEqual(['A --- B']);
    expect(separarVariantes('A\r\n---\r\nB')).toEqual(['A', 'B']);
  });

  it('sorteio cobre todas as variantes e é estável', () => {
    const contagem = [0, 0, 0];
    for (let i = 0; i < 3000; i++) contagem[escolherVariante(3, `item-${i}`)]!++;
    for (const c of contagem) expect(c).toBeGreaterThan(800); // ~1000 cada
    expect(escolherVariante(3, 'abc')).toBe(escolherVariante(3, 'abc'));
    expect(escolherVariante(1, 'abc')).toBe(0);
  });

  it('preview mostra todas as variantes', () => {
    const todas = renderizarTodas({ template: templatePronto('variantes').template, oferta: oferta(), canal: 'whatsapp' });
    expect(todas.map((v) => v.variante)).toEqual([0, 1, 2]);
    expect(new Set(todas.map((v) => v.texto)).size).toBe(3);
  });
});

describe('headline (PADRAO-MARCA.md §4)', () => {
  it.each([
    ['curta', 'CURTA DEMAIS'],
    ['com número', 'SEU DIA FICA 10 VEZES MAIS LEVE COM ESTE FONE'],
    ['com %', 'SEU DIA FICA MAIS LEVE COM ESTE FONE SEM FIO %'],
    ['com emoji', 'SEU DIA FICA MAIS LEVE COM ESTE FONE SEM FIO 🔥'],
    ['palavra proibida', 'APROVEITE O SILÊNCIO DO SEU FONE NO ÔNIBUS'],
    ['proibida sem acento', 'IMPERDÍVEL PARA QUEM ODEIA BARULHO NO ÔNIBUS'],
    ['nome de loja', 'O FONE QUE A SHOPEE TEM E SEU OUVIDO MERECE'],
    ['longa', 'A'.repeat(61)],
  ])('%s → fallback', (_, h) => expect(validarHeadline(h)).toBe(HEADLINE_FALLBACK));

  it('válida vira caixa alta', () => {
    expect(validarHeadline('cortar legumes deixa de ser o pior da cozinha')).toBe('CORTAR LEGUMES DEIXA DE SER O PIOR DA COZINHA');
  });
});

describe('templates prontos', () => {
  it('são 7, com ids que cabem em dispatch_groups.template_preset', () => {
    expect(TEMPLATES_PRONTOS.map((t) => t.id)).toEqual(['oferta_direta', 'urgencia', 'casual', 'simples', 'mercado', 'variantes', 'padrao_if']);
  });

  const cenarios = {
    completo: oferta({ coupon: 'X1', installments: { count: 5, value: 2998, interestFree: true }, unitPrice: { value: 799, unit: 'L' } }),
    minimo: oferta({ coupon: undefined, installments: undefined, unitPrice: undefined, rating: undefined, reviews: undefined }),
    tituloLongo: oferta({ title: 'Fone '.repeat(60) }),
  };

  for (const t of TEMPLATES_PRONTOS) {
    for (const [nome, o] of Object.entries(cenarios)) {
      for (const canal of ['whatsapp', 'telegram'] as Canal[]) {
        it(`${t.id} / ${nome} / ${canal}: sem variável sobrando, sem "R$ R$", sem linha em branco dupla, cabe na legenda`, () => {
          for (const s of renderizarTodas({ template: t.template, oferta: o, canal, textoExtra: TEXTO_EXTRA_PADRAO[o.marketplace] })) {
            expect(s.desconhecidas).toEqual([]);
            expect(s.texto).not.toMatch(/\{[a-z_]+\}/);
            expect(s.texto).not.toMatch(/R\$\s*R\$/);
            expect(s.texto).not.toMatch(/\n[ \t]*\n[ \t]*\n/);
            expect(s.texto).not.toMatch(/undefined|null|NaN/);
            expect(s.excedeLegenda).toBe(false);
          }
        });
      }
    }
  }

  it('Padrão IntelligentFlow no Telegram sai igual ao PADRAO-MARCA.md §2', () => {
    const { texto } = renderizar({
      template: templatePronto('padrao_if').template,
      oferta: oferta({ coupon: 'abc123' }),
      canal: 'telegram',
      semente: 'x',
      headline: 'Seu ouvido ganha silêncio no ônibus lotado',
      textoExtra: TEXTO_EXTRA_PADRAO.aliexpress,
    });
    expect(texto).toBe(
      [
        '<b>SEU OUVIDO GANHA SILÊNCIO NO ÔNIBUS LOTADO</b>',
        '',
        '✅ Fone Bluetooth TWS com Cancelamento de Ruído',
        '',
        '🔥 <b>DE R$ 279,90 | POR R$ 149,90</b>',
        '',
        '🎟️ Cupom: <code>ABC123</code>',
        '🪙 Use suas moedas no checkout para baixar mais o preço',
        '',
        '🔗 https://s.click.aliexpress.com/e/_abc_def',
        '',
        '📢 Anúncio',
      ].join('\n'),
    );
  });

  describe('{imposto_line} (AliExpress: a API devolve o preço sem o imposto de importação)', () => {
    const AVISO = '🧾 + impostos de importação no checkout';

    it('(j) decisão de 07/10/2026: nenhum dos 7 templates prontos traz {imposto_line}; a variável continua funcionando', () => {
      for (const t of TEMPLATES_PRONTOS) {
        expect(t.template, t.id).not.toContain('{imposto_line}');
        for (const canal of ['whatsapp', 'telegram'] as const) {
          for (const s of renderizarTodas({ template: t.template, oferta: oferta({ marketplace: 'aliexpress' }), canal })) {
            expect(s.texto, `${t.id}/${canal}`).not.toContain('impostos');
          }
        }
      }
      // Quem quiser, escreve a variável no próprio template: na AliExpress ela vira a linha do aviso.
      const r = renderizar({ template: '{preco_completo}{imposto_line}', oferta: oferta({ marketplace: 'aliexpress' }), canal: 'whatsapp', semente: 'x' });
      expect(r.texto.split('\n')[1]).toBe(AVISO);
    });

    it('outras lojas: variável vazia, a linha some e não sobra linha em branco dupla', () => {
      for (const marketplace of ['shopee', 'amazon', 'mercadolivre'] as const) {
        for (const t of TEMPLATES_PRONTOS) {
          for (const s of renderizarTodas({ template: t.template, oferta: oferta({ marketplace }), canal: 'telegram' })) {
            expect(s.texto, `${t.id}/${marketplace}`).not.toContain('impostos');
            expect(s.texto).not.toMatch(/\n[ \t]*\n[ \t]*\n/);
          }
        }
      }
    });

    it('não estima valor de imposto', () => {
      const { texto } = renderizar({ template: '{preco}{imposto_line}', oferta: oferta({ price: 531 }), canal: 'whatsapp', semente: 'x' });
      expect(texto).toBe('R$ 5,31\n' + AVISO);
    });
  });

  it('Padrão IntelligentFlow sem preço antigo (grupo aceita): "POR R$ X", sem DE e sem %', () => {
    for (const originalPrice of [undefined, 14990, 10000]) {
      const o = oferta({ marketplace: 'shopee', originalPrice, coupon: undefined });
      const tgTexto = renderizar({ template: templatePronto('padrao_if').template, oferta: o, canal: 'telegram', semente: 'x' }).texto;
      const waTexto = renderizar({ template: templatePronto('padrao_if').template, oferta: o, canal: 'whatsapp', semente: 'x' }).texto;
      expect(tgTexto).toContain('\n🔥 <b>POR R$ 149,90</b>\n');
      expect(waTexto).toContain('\n🔥 *POR R$ 149,90*\n');
      for (const t of [tgTexto, waTexto]) {
        expect(t).not.toMatch(/\bDE\b/);
        expect(t).not.toContain('%');
        expect(t).not.toMatch(/\n[ \t]*\n[ \t]*\n/);
      }
    }
  });

  it('{preco_de_por} com preço antigo', () => {
    expect(wa('{preco_de_por}')).toBe('*DE R$ 279,90 | POR R$ 149,90*');
  });

  it('Padrão IntelligentFlow sem cupom e sem linha extra: bloco de cupom fixo, nenhuma linha some além da extra', () => {
    const { texto } = renderizar({
      template: templatePronto('padrao_if').template,
      oferta: oferta({ marketplace: 'shopee', coupon: undefined }),
      canal: 'telegram',
      semente: 'x',
    });
    expect(texto).toBe(
      [
        '<b>ACHADO DO DIA</b>',
        '',
        '✅ Fone Bluetooth TWS com Cancelamento de Ruído',
        '',
        '🔥 <b>DE R$ 279,90 | POR R$ 149,90</b>',
        '',
        `🎟️ ${TEXTO_SEM_CUPOM}`,
        '',
        '🔗 https://s.click.aliexpress.com/e/_abc_def',
        '',
        '📢 Anúncio',
      ].join('\n'),
    );
  });
});

describe('cupom que é frase (ML "com cupom")', () => {
  const FRASE = 'Cupom disponível na página do produto (ative antes de comprar)';
  it('mantém maiúsculas/minúsculas e não vira "Cupom: `…`"', () => {
    expect(wa('{cupom_line}', { coupon: FRASE })).toBe(`🏷️ ${FRASE}`);
    expect(tg('{cupom_line}', { coupon: FRASE })).toBe(`🏷️ ${FRASE}`);
    expect(wa('🎟️ {bloco_cupom}', { coupon: FRASE })).toBe(`🎟️ ${FRASE}`);
    expect(wa('{cupom}', { coupon: FRASE })).toBe(FRASE);
  });
  it('código continua em maiúsculas e com crases', () => {
    expect(wa('{cupom_line}', { coupon: 'promo10' })).toBe('🏷️ Cupom: `PROMO10`');
  });
  it.each(TEMPLATES_PRONTOS.map((t) => [t.id] as const))('modelo pronto "%s" mostra a frase, nunca "Cupom: Cupom"', (id) => {
    for (const canal of ['whatsapp', 'telegram'] as Canal[]) {
      const { texto } = renderizar({ template: templatePronto(id).template, oferta: oferta({ marketplace: 'mercadolivre', coupon: FRASE }), canal, semente: 's' });
      expect(texto).toContain(FRASE);
      expect(texto).not.toMatch(/Cupom: Cupom/i);
      expect(texto).not.toContain('`' + FRASE);
    }
  });
});
