import { describe, expect, it } from 'vitest';
import {
  FILTROS_PADRAO,
  soSaiAprovado,
  IDADE_MAX_ML_MS,
  MAX_CHARS_LINK,
  mlExpirado,
  TEMPLATES_PRONTOS,
  aplicarFiltroRapido,
  contarDescartes,
  totalDescartados,
  escolherVariante,
  ofertaDeLinhaFila,
  renderizarItemFila,
  renderizarTodas,
  separarVariantes,
  triarCandidatas,
  type LinhaFila,
  type Offer,
} from '../src';
import { oferta } from './fixtures';

const linha = (extra: Partial<LinhaFila> = {}): LinhaFila => ({
  id: 'a1b2c3d4-0000-4000-8000-000000000001',
  account_id: 'conta',
  group_id: 'grupo',
  marketplace: 'aliexpress',
  external_id: '1005001',
  title: 'Fone Bluetooth TWS com Cancelamento de Ruído',
  url: 'https://pt.aliexpress.com/item/1005001.html',
  affiliate_url: 'https://s.click.aliexpress.com/e/_abc_def',
  image_url: 'https://ae01.alicdn.com/kf/x.jpg',
  price_cents: 14990,
  original_price_cents: 27990,
  discount_pct: '46',
  discount_source: 'calculado',
  coupon: null,
  installments: null,
  unit_price: null,
  rating: '4.8',
  reviews: 1200,
  sales: 5000,
  custom_text: null,
  source: 'busca_manual',
  status: 'pendente',
  error: null,
  created_at: '2026-10-07T12:00:00Z',
  sent_at: null,
  ...extra,
});

describe('preview == texto enviado (mesma função, mesma semente)', () => {
  const sementes = Array.from({ length: 40 }, (_, i) => `item-${i}-${i * 7919}`);

  it('para os 7 templates, nos dois canais: a variante do envio é exatamente a do preview', () => {
    for (const t of TEMPLATES_PRONTOS) {
      for (const canal of ['whatsapp', 'telegram'] as const) {
        for (const id of sementes) {
          const item = linha({ id });
          const enviado = renderizarItemFila({ templateGrupo: t.template, item, canal, textosExtras: { aliexpress: 'moedas' } });
          // preview: todas as variantes renderizadas com os mesmos dados; a sorteada pela semente tem que bater
          const preview = renderizarTodas({ template: t.template, oferta: ofertaDeLinhaFila(item), canal, textoExtra: 'moedas' });
          const total = separarVariantes(t.template).length;
          expect(preview).toHaveLength(total);
          const idx = escolherVariante(total, id);
          expect(enviado.variante, `${t.id}/${canal}/${id}`).toBe(idx);
          expect(enviado.texto, `${t.id}/${canal}/${id}`).toBe(preview[idx]!.texto);
        }
      }
    }
  });

  it('as 3 variantes aparecem com sementes diferentes (o sorteio não trava numa só)', () => {
    const t = TEMPLATES_PRONTOS.find((x) => x.id === 'variantes')!;
    const usadas = new Set(sementes.map((id) => renderizarItemFila({ templateGrupo: t.template, item: linha({ id }), canal: 'telegram' }).variante));
    expect(usadas.size).toBe(3);
  });

  it('texto editado (custom_text) vale no lugar do template do grupo, com a mesma semente', () => {
    const item = linha({ custom_text: '🔥 {titulo} por {preco}\n---\n⚡ {titulo} só {preco}' });
    const r = renderizarItemFila({ templateGrupo: 'outro {titulo}', textoEditado: item.custom_text, item, canal: 'whatsapp' });
    expect(r.totalVariantes).toBe(2);
    expect(r.texto).toMatch(/Fone Bluetooth TWS .* (por|só) R\$ 149,90/);
    const vazio = renderizarItemFila({ templateGrupo: 'grupo {titulo}', textoEditado: '   ', item, canal: 'whatsapp' });
    expect(vazio.texto).toBe('grupo Fone Bluetooth TWS com Cancelamento de Ruído');
  });

  it('{texto_extra} usa o texto da loja da oferta', () => {
    const r = renderizarItemFila({ templateGrupo: '{titulo}\n{texto_extra}', item: linha({ marketplace: 'shopee' }), canal: 'whatsapp', textosExtras: { shopee: 'Cupons do dia', aliexpress: 'moedas' } });
    expect(r.texto).toContain('Cupons do dia');
    expect(r.texto).not.toContain('moedas');
  });
});

describe('nenhuma mensagem renderizada tem URL com mais de 100 caracteres (item com link curto)', () => {
  it('em todos os templates e canais', () => {
    for (const t of TEMPLATES_PRONTOS) {
      for (const canal of ['whatsapp', 'telegram'] as const) {
        for (const s of renderizarTodas({ template: t.template, oferta: ofertaDeLinhaFila(linha()), canal })) {
          for (const url of s.texto.match(/https?:\/\/[^\s<>"]+/g) ?? []) expect(url.length, `${t.id}/${canal}`).toBeLessThanOrEqual(MAX_CHARS_LINK);
        }
      }
    }
  });
});

describe('Shopee: desconto informado pela loja nunca vira "De R$" no post', () => {
  it('sem preço original, com discount_pct e origem informada: sai "Por R$ X", sem De e sem %', () => {
    const item = linha({ marketplace: 'shopee', original_price_cents: null, discount_pct: 48, discount_source: 'informado_loja' });
    for (const t of TEMPLATES_PRONTOS) {
      for (const canal of ['whatsapp', 'telegram'] as const) {
        for (const s of renderizarTodas({ template: t.template, oferta: ofertaDeLinhaFila(item), canal })) {
          expect(s.texto, `${t.id}/${canal}`).toContain('R$ 149,90');
          expect(s.texto, `${t.id}/${canal}`).not.toMatch(/\bDE\b|De ~|De <s>|279|48%|%/);
          expect(s.texto).not.toContain('impostos'); // imposto só na AliExpress
        }
      }
    }
  });
});

describe('filtros rápidos', () => {
  const f = FILTROS_PADRAO;
  it('apertam, nunca afrouxam', () => {
    expect(aplicarFiltroRapido(f, 'sem')).toEqual(f);
    expect(aplicarFiltroRapido(f, 'ate50').precoMaxCentavos).toBe(5000);
    expect(aplicarFiltroRapido(f, 'ate100').precoMaxCentavos).toBe(10000);
    expect(aplicarFiltroRapido({ ...f, precoMaxCentavos: 3000 }, 'ate50').precoMaxCentavos).toBe(3000);
    expect(aplicarFiltroRapido(f, 'off30').descontoMin).toBe(30);
    expect(aplicarFiltroRapido({ ...f, descontoMin: 60 }, 'off50').descontoMin).toBe(60);
    expect(aplicarFiltroRapido({ ...f, descontoMin: null }, 'off50').descontoMin).toBe(50);
  });
  it('valem também quando o grupo está em "Sem filtros"', () => {
    expect(aplicarFiltroRapido({ ...f, filtrosAtivos: false }, 'ate50').filtrosAtivos).toBe(true);
    expect(aplicarFiltroRapido({ ...f, filtrosAtivos: false }, 'sem').filtrosAtivos).toBe(false);
  });
});

describe('triagem das candidatas e contagem de descartes por motivo', () => {
  const agora = new Date('2026-10-07T12:00:00Z');
  const dia = 86_400_000;
  // Cada produto com um modelo diferente no título (título igual = mesmo produto para o dedupe).
  let modelo = 100;
  const o = (id: string, extra: Partial<Offer> = {}) =>
    oferta({ externalId: id, marketplace: 'shopee', originalPrice: 30000, price: 14990, title: `Fone Bluetooth TWS X${modelo++}`, ...extra });

  it('conta cada descarte pelo motivo certo', () => {
    const candidatas: Offer[] = [
      o('ok'),
      o('caro', { price: 29000 }), // desconto 3%
      o('barato-demais', { price: 5000, originalPrice: 5200 }), // desconto 4%
      o('sem-desconto', { originalPrice: undefined }),
      o('suspeito', { price: 1000, originalPrice: 30000 }), // 97%
      o('nota', { rating: 3.5 }),
      o('vendas', { sales: 3 }),
      o('capa', { title: 'Capa para celular' }),
      o('sem-fone', { title: 'Organizador de cabo' }),
      o('sem-imagem', { imageUrl: '' }),
      o('repetido'),
      o('repetido-antigo'),
    ];
    const r = triarCandidatas(
      candidatas,
      { ...FILTROS_PADRAO, vendasMin: 20, keywordsBloqueadas: ['capa'], keywordsObrigatorias: ['fone'] },
      {
        exigirImagem: true,
        dedupeDias: 7,
        agora,
        anteriores: [
          { marketplace: 'shopee', externalId: 'repetido', em: new Date(agora.getTime() - 6 * dia) },
          { marketplace: 'shopee', externalId: 'repetido-antigo', em: new Date(agora.getTime() - 8 * dia) },
        ],
      },
    );
    expect(r.aprovadas.map((a) => a.oferta.externalId).sort()).toEqual(['ok', 'repetido-antigo']);
    const porMotivo = Object.fromEntries(contarDescartes(r.descartadas.map((d) => d.motivo)).map((c) => [c.chave, c.total]));
    expect(porMotivo).toMatchObject({
      desconto: 2,
      sem_desconto: 1,
      desconto_suspeito: 1,
      nota: 1,
      vendas: 1,
      keyword: 1,
      sem_keyword: 1,
      sem_imagem: 1,
      repetido: 1,
    });
    // total descartado + aprovado = candidatas
    expect(r.descartadas.length + r.aprovadas.length).toBe(candidatas.length);
  });

  it('sem imagem só descarta quando o grupo usa foto', () => {
    const semFoto = [o('x', { imageUrl: '' })];
    const base = { dedupeDias: 7, anteriores: [], agora };
    expect(triarCandidatas(semFoto, FILTROS_PADRAO, { ...base, exigirImagem: true }).descartadas[0]?.motivo).toBe('sem_imagem');
    expect(triarCandidatas(semFoto, FILTROS_PADRAO, { ...base, exigirImagem: false }).aprovadas).toHaveLength(1);
  });

  it('a lista de descartes vem do maior para o menor', () => {
    const c = contarDescartes(['duplicado', 'nota_abaixo_do_minimo', 'duplicado', 'duplicado', 'preco_acima_do_maximo', 'preco_abaixo_do_minimo']);
    expect(c.map((x) => [x.chave, x.total])).toEqual([['repetido', 3], ['preco', 2], ['nota', 1]]);
  });

  it('4B: "a loja não respondeu a tempo" aparece no resumo com rótulo próprio, mas não conta como produto descartado', () => {
    const c = contarDescartes(['loja_sem_resposta', 'duplicado', 'duplicado']);
    expect(c.find((x) => x.chave === 'loja_sem_resposta')).toMatchObject({ total: 1, rotulo: expect.stringContaining('não respondeu a tempo') });
    expect(totalDescartados(c)).toBe(2);
  });

  it('17/11 (7A.7): catálogo do ML NÃO é mais descartado na coleta; o preço é conferido na API no envio', () => {
    const ml = (id: string, extra: Partial<Offer> = {}) => o(id, { marketplace: 'mercadolivre', ...extra });
    const candidatas = [ml('cat', { mlCatalog: true }), ml('anuncio'), ml('cat-sem-desconto', { mlCatalog: true, originalPrice: undefined }), o('shopee', { mlCatalog: true })];
    const r = triarCandidatas(candidatas, FILTROS_PADRAO, { exigirImagem: true, dedupeDias: 7, anteriores: [], agora });
    expect(r.aprovadas.map((a) => a.oferta.externalId).sort()).toEqual(['anuncio', 'cat', 'shopee']);
    expect(Object.fromEntries(contarDescartes(r.descartadas.map((d) => d.motivo)).map((c) => [c.chave, c.total]))).toEqual({ sem_desconto: 1 });
  });

  it('Shopee: o desconto informado e a origem seguem para a fila', () => {
    const r = triarCandidatas([o('s', { originalPrice: undefined, discountPct: 48 })], FILTROS_PADRAO, { exigirImagem: true, dedupeDias: 7, anteriores: [], agora });
    expect(r.aprovadas[0]).toMatchObject({ desconto: 48, origemDesconto: 'informado_loja' });
  });
});

describe('mlExpirado (validade do preço do Mercado Livre, 24 h)', () => {
  const T = Date.parse('2026-10-22T12:00:00Z');
  const h = (n: number) => new Date(T - n * 3600_000).toISOString();
  it('ML de 25 h expirou; de 23 h não; exatamente 24 h ainda vale', () => {
    expect(mlExpirado({ marketplace: 'mercadolivre', created_at: h(25) }, T)).toBe(true);
    expect(mlExpirado({ marketplace: 'mercadolivre', created_at: h(23) }, T)).toBe(false);
    expect(mlExpirado({ marketplace: 'mercadolivre', created_at: h(24) }, T)).toBe(false);
    expect(IDADE_MAX_ML_MS).toBe(24 * 3600_000);
  });
  it('7A.7: catálogo NÃO expira por idade (é conferido na API a cada envio); anúncio único segue expirando', () => {
    expect(mlExpirado({ marketplace: 'mercadolivre', created_at: h(500), ml_catalog: true }, T)).toBe(false);
    expect(mlExpirado({ marketplace: 'mercadolivre', created_at: h(25), ml_catalog: false }, T)).toBe(true);
    expect(mlExpirado({ marketplace: 'mercadolivre', created_at: h(25) }, T)).toBe(true);
  });
  it('outras lojas e data inválida nunca expiram por aqui', () => {
    expect(mlExpirado({ marketplace: 'shopee', created_at: h(48) }, T)).toBe(false);
    expect(mlExpirado({ marketplace: 'aliexpress', created_at: h(48) }, T)).toBe(false);
    expect(mlExpirado({ marketplace: 'mercadolivre', created_at: 'lixo' }, T)).toBe(false);
  });
});

describe('soSaiAprovado (mesma regra da reserva da rodada)', () => {
  it('exigir aprovação no grupo vale para todas as lojas', () => {
    expect(soSaiAprovado({ require_approval: true, ml_require_approval: false }, { marketplace: 'shopee' })).toBe(true);
  });
  it('Mercado Livre: só o semi-automático exige; no automático nem o catálogo exige (7A.7: a garantia do preço está no envio)', () => {
    expect(soSaiAprovado({ ml_require_approval: true }, { marketplace: 'mercadolivre' })).toBe(true);
    expect(soSaiAprovado({}, { marketplace: 'mercadolivre' })).toBe(true); // coluna ausente = exige (falha segura)
    expect(soSaiAprovado({ ml_require_approval: false }, { marketplace: 'mercadolivre', ml_catalog: true })).toBe(false);
    expect(soSaiAprovado({ ml_require_approval: true }, { marketplace: 'mercadolivre', ml_catalog: true })).toBe(true);
    expect(soSaiAprovado({ ml_require_approval: null }, { marketplace: 'mercadolivre', ml_catalog: true })).toBe(true);
    expect(soSaiAprovado({ require_approval: true, ml_require_approval: false }, { marketplace: 'mercadolivre', ml_catalog: true })).toBe(true);
    expect(soSaiAprovado({ ml_require_approval: false }, { marketplace: 'mercadolivre', ml_catalog: false })).toBe(false);
  });
  it('outras lojas sem "exigir aprovação" saem sozinhas', () => {
    expect(soSaiAprovado({ require_approval: false, ml_require_approval: true }, { marketplace: 'aliexpress' })).toBe(false);
  });
});
