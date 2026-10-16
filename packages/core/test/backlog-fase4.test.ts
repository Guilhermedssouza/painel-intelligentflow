// Correções do backlog achadas em produção em 07/10/2026 (Fase 4 parte A, itens a–d e j no core).
import { describe, expect, it } from 'vitest';
import {
  FILTROS_PADRAO,
  TEMPLATES_PRONTOS,
  contemPalavra,
  filtrarOferta,
  filtrosDoGrupo,
  grupoNovo,
  removerDuplicados,
  renderizarItemFila,
  singular,
  titulosParecidos,
  validarGrupo,
  type LinhaFila,
} from '../src';
import { oferta } from './fixtures';

describe('(a) keyword aceita plural simples, continua palavra inteira', () => {
  it('"fone" casa "fones" e "fones" casa "fone"', () => {
    expect(contemPalavra('Fones de Ouvido Bluetooth', 'fone')).toBe(true);
    expect(contemPalavra('Fone de Ouvido Bluetooth', 'fones')).toBe(true);
    expect(contemPalavra('FONES', 'Fone')).toBe(true);
  });
  it('plurais do português', () => {
    for (const [a, b] of [
      ['carregador', 'Carregadores Turbo'],
      ['luz', 'Luzes de LED'],
      ['botão', 'Botões de Pressão'],
      ['pão', 'Pães de Queijo'],
      ['anel', 'Anéis de Prata'],
      ['jornal', 'Jornais'],
      ['lençol', 'Lençóis Casal'],
      ['item', 'Itens de Cozinha'],
      ['organizador', 'Organizadores'],
    ]) {
      expect(contemPalavra(b!, a!), `${a} × ${b}`).toBe(true);
    }
  });
  it('expressão com plural em qualquer palavra', () => {
    expect(contemPalavra('Fones Bluetooth 5.3', 'fone bluetooth')).toBe(true);
    expect(contemPalavra('Fone com Bluetooth', 'fone bluetooth')).toBe(false);
  });
  it('continua palavra inteira, sem acento e sem caixa: "gel" não casa "geladeira"', () => {
    expect(contemPalavra('Geladeira Frost Free', 'gel')).toBe(false);
    expect(contemPalavra('Geladeiras', 'gel')).toBe(false);
    expect(contemPalavra('Gel de Limpeza', 'gel')).toBe(true);
    expect(contemPalavra('Livraria', 'livro')).toBe(false);
    expect(contemPalavra('CÂMERAS', 'camera')).toBe(true);
  });
  it('palavras curtas e com número não viram outra coisa', () => {
    expect(singular('gas')).toBe('gas');
    expect(singular('tvs')).toBe('tvs');
    expect(singular('5s')).toBe('5s');
    expect(contemPalavra('Smart TV 50', 'tv')).toBe(true);
  });
  it('keyword bloqueada também pega o plural ("capa" bloqueia "Capas")', () => {
    const r = filtrarOferta(oferta({ title: 'Capas para Celular' }), { ...FILTROS_PADRAO, keywordsBloqueadas: ['capa'] });
    expect(r).toMatchObject({ aprovada: false, motivo: 'keyword_bloqueada' });
  });
  it('keyword obrigatória no singular aprova título no plural', () => {
    const r = filtrarOferta(oferta({ title: 'Fones Bluetooth TWS' }), { ...FILTROS_PADRAO, keywordsObrigatorias: ['fone'] });
    expect(r.aprovada).toBe(true);
  });
});

describe('(b) teto separado para o desconto informado pela loja', () => {
  const shopee = (pct: number) => oferta({ marketplace: 'shopee', originalPrice: undefined, discountPct: pct });

  it('padrão 70%: 72% informado cai, 72% calculado passa (teto 80%)', () => {
    expect(filtrarOferta(shopee(72), FILTROS_PADRAO)).toMatchObject({ aprovada: false, motivo: 'desconto_acima_do_maximo' });
    expect(filtrarOferta(oferta({ price: 2800, originalPrice: 10000 }), FILTROS_PADRAO).aprovada).toBe(true);
    expect(filtrarOferta(shopee(69), FILTROS_PADRAO).aprovada).toBe(true);
  });
  it('vale mesmo com "Sem filtros" (anti-desconto-falso)', () => {
    expect(filtrarOferta(shopee(75), { ...FILTROS_PADRAO, filtrosAtivos: false })).toMatchObject({ aprovada: false });
  });
  it('campo do grupo: padrão 70 no grupo novo, editável, validado e convertido', () => {
    expect(grupoNovo().max_informed_discount_pct).toBe(70);
    expect(filtrosDoGrupo({ ...grupoNovo(), max_informed_discount_pct: 50 }).descontoMaxInformado).toBe(50);
    // grupo gravado antes da migration 0007 (sem a coluna) → 70
    const { max_informed_discount_pct: _, ...antigo } = grupoNovo();
    expect(filtrosDoGrupo(antigo as never).descontoMaxInformado).toBe(70);
    const base = { ...grupoNovo(), name: 'x', marketplaces: ['shopee'], destination_ids: ['00000000-0000-4000-8000-000000000001'] };
    const ctx = { marketplacesConectados: ['shopee' as const], destinosAtivos: new Set(['00000000-0000-4000-8000-000000000001']) };
    const ok = validarGrupo({ ...base, max_informed_discount_pct: 60 }, ctx);
    expect(ok.ok && ok.dados.max_informed_discount_pct).toBe(60);
    expect(validarGrupo({ ...base, max_informed_discount_pct: 0 }, ctx).ok).toBe(false);
    expect(validarGrupo({ ...base, max_informed_discount_pct: 101 }, ctx).ok).toBe(false);
  });
});

describe('(c) desconto INFORMADO pela loja nunca aparece no post', () => {
  const linha = (extra: Partial<LinhaFila> = {}) => ({
    id: '11111111-1111-4111-8111-111111111111',
    marketplace: 'shopee' as const,
    external_id: '1',
    title: 'Fone Bluetooth TWS',
    url: 'https://shopee.com.br/x',
    affiliate_url: 'https://s.shopee.com.br/abc',
    price_cents: 14990,
    original_price_cents: null,
    discount_pct: 69,
    discount_source: 'informado_loja' as const,
    ...extra,
  });

  it('em nenhum dos 7 templates, em nenhuma variante, nos dois canais: sem "%" e sem "De R$"', () => {
    for (const t of TEMPLATES_PRONTOS) {
      for (const canal of ['whatsapp', 'telegram'] as const) {
        for (let i = 0; i < 30; i++) {
          const item = linha({ id: `11111111-1111-4111-8111-${String(i).padStart(12, '0')}` });
          const { texto } = renderizarItemFila({ templateGrupo: t.template, item, canal });
          expect(texto, `${t.id}/${canal}`).not.toMatch(/%/);
          expect(texto, `${t.id}/${canal}`).not.toMatch(/\bDE R\$|\bDe /);
          expect(texto).toContain('R$ 149,90');
        }
      }
    }
  });
  it('{desconto} e {preco_completo} escritos à mão também ficam sem %', () => {
    const { texto } = renderizarItemFila({ templateGrupo: '[{desconto}] {preco_completo} {preco_antigo}', item: linha(), canal: 'whatsapp' });
    expect(texto).toBe('[] Por *R$ 149,90*');
  });
  it('mesmo com um preço antigo gravado por engano junto com a origem "informado_loja"', () => {
    const { texto } = renderizarItemFila({ templateGrupo: '{preco_completo} {desconto}', item: linha({ original_price_cents: 48000 }), canal: 'telegram' });
    expect(texto).not.toMatch(/%|De /);
  });
  it('desconto calculado pelos preços continua aparecendo', () => {
    const item = linha({ marketplace: 'aliexpress', original_price_cents: 27990, discount_pct: 46, discount_source: 'calculado' });
    expect(renderizarItemFila({ templateGrupo: '{preco_completo}', item, canal: 'whatsapp' }).texto).toContain('46% OFF');
  });
});

describe('(d) título parecido = mesmo produto', () => {
  it('mesmo produto em lojas diferentes', () => {
    for (const [a, b] of [
      ['Fone de Ouvido Bluetooth TWS i12 Sem Fio', 'Fone Bluetooth i12 TWS Sem Fio de Ouvido Original'],
      ['Smartwatch D20 Ultra Preto', 'Smart Watch Relógio Inteligente D20 Ultra Preto'.replace('Smart Watch Relógio Inteligente', 'Smartwatch')],
      ['Fones de Ouvido Bluetooth Lenovo LP40 Pro', 'Fone Ouvido Bluetooth Lenovo LP40 Pro Original Envio Imediato'],
      ['Garrafa Térmica Inox 500ml com Tampa', 'GARRAFA TERMICA INOX 500ML TAMPA'],
    ]) {
      expect(titulosParecidos(a!, b!), `${a} × ${b}`).toBe(true);
    }
  });
  it('produtos diferentes da mesma categoria NÃO são repetidos', () => {
    for (const [a, b] of [
      ['Fone de Ouvido Bluetooth JBL Tune 520BT', 'Fone de Ouvido Bluetooth Lenovo LP40 Pro'],
      ['Fone Bluetooth TWS i12', 'Fone Bluetooth TWS i15'],
      ['Capa iPhone 13 Silicone', 'Capa iPhone 14 Silicone'],
      ['Cabo USB-C 1m Turbo', 'Cabo USB-C 2m Turbo'],
      ['Air Fryer Mondial 4L Preta', 'Air Fryer Philco 4L Preta'],
      ['Mouse Gamer RGB', 'Teclado Gamer RGB'],
    ]) {
      expect(titulosParecidos(a!, b!), `${a} × ${b}`).toBe(false);
    }
  });
  it('dedupe: id diferente mas título parecido = repetido; também dentro do mesmo lote', () => {
    const agora = new Date('2026-10-07T12:00:00Z');
    const anteriores = [{ marketplace: 'aliexpress' as const, externalId: 'A1', titulo: 'Fone Bluetooth TWS i12 Sem Fio', em: '2026-10-06T12:00:00Z' }];
    const lote = [
      oferta({ marketplace: 'shopee', externalId: 'S9', title: 'Fones Bluetooth i12 TWS sem fio' }),
      oferta({ marketplace: 'shopee', externalId: 'S10', title: 'Mouse Gamer M711' }),
      oferta({ marketplace: 'aliexpress', externalId: 'A2', title: 'Mouse Gamer M711 RGB' }),
    ];
    const r = removerDuplicados(lote, anteriores, 7, agora);
    expect(r.novas.map((o) => o.externalId)).toEqual(['S10']);
    expect(r.duplicadas.map((o) => o.externalId)).toEqual(['S9', 'A2']);
  });
  it('título parecido fora de dedupe_days volta', () => {
    const anteriores = [{ marketplace: 'aliexpress' as const, externalId: 'A1', titulo: 'Fone Bluetooth TWS i12', em: '2026-09-20T12:00:00Z' }];
    const r = removerDuplicados([oferta({ externalId: 'S9', title: 'Fone Bluetooth TWS i12' })], anteriores, 7, new Date('2026-10-07T12:00:00Z'));
    expect(r.novas).toHaveLength(1);
  });
});

describe('(f) Dashboard: "Enviados hoje" conta itens, não dispatches', () => {
  it('um item para 2 destinos = 1; item apagado da fila (queue_item_id nulo) continua contando 1', async () => {
    const { contarItensEnviados } = await import('../src');
    expect(
      contarItensEnviados([
        { queue_item_id: 'q1', marketplace: 'shopee', external_id: '1' },
        { queue_item_id: 'q1', marketplace: 'shopee', external_id: '1' },
        { queue_item_id: null, marketplace: 'aliexpress', external_id: '9' },
        { queue_item_id: null, marketplace: 'aliexpress', external_id: '9' },
        { queue_item_id: 'q3', marketplace: 'shopee', external_id: '3' },
      ]),
    ).toBe(3);
  });
});

describe('(h) rebusca de item velho', async () => {
  const { avaliarRebusca, precisaRebuscar } = await import('../src');
  const T = Date.parse('2026-10-07T15:00:00Z');
  it('só item com mais de 2 h (desde a entrada ou a última rebusca)', () => {
    expect(precisaRebuscar({ created_at: new Date(T - 2 * 3600_000 - 1000).toISOString() }, T)).toBe(true);
    expect(precisaRebuscar({ created_at: new Date(T - 3600_000).toISOString() }, T)).toBe(false);
    expect(precisaRebuscar({ created_at: new Date(T - 5 * 3600_000).toISOString(), refreshed_at: new Date(T - 600_000).toISOString() }, T)).toBe(false);
  });
  const item = { price_cents: 10000, image_url: 'https://x.invalid/a.jpg' };
  it('sumiu da loja → descarta com motivo', () => {
    expect(avaliarRebusca(item, null, FILTROS_PADRAO)).toEqual({ acao: 'descartar', motivo: 'O produto sumiu da loja (indisponível)' });
  });
  it('preço subiu 20% e o desconto caiu abaixo do mínimo → descarta com o antes/depois', () => {
    const r = avaliarRebusca(item, oferta({ price: 12000, originalPrice: 13000 }), FILTROS_PADRAO);
    expect(r.acao).toBe('descartar');
    expect(r.acao === 'descartar' && r.motivo).toMatch(/R\$ 100,00 → R\$ 120,00 \(\+20%\).*desconto abaixo do mínimo/);
  });
  it('preço mudou mais de 5% mas ainda passa → atualiza preço e imagem e avisa', () => {
    const r = avaliarRebusca(item, oferta({ price: 9000, originalPrice: 20000, imageUrl: 'https://x.invalid/nova.jpg' }), FILTROS_PADRAO);
    expect(r).toMatchObject({ acao: 'enviar', atualizar: { price_cents: 9000, original_price_cents: 20000, discount_pct: 55, image_url: 'https://x.invalid/nova.jpg' } });
    expect(r.acao === 'enviar' && r.aviso).toMatch(/-10%/);
  });
  it('variação pequena → envia com o preço atual, sem aviso; sem imagem nova mantém a antiga', () => {
    const r = avaliarRebusca(item, oferta({ price: 10300, originalPrice: 20000, imageUrl: '' }), FILTROS_PADRAO);
    expect(r).toMatchObject({ acao: 'enviar', atualizar: { price_cents: 10300, image_url: item.image_url } });
    expect(r.acao === 'enviar' && r.aviso).toBeUndefined();
  });
});
