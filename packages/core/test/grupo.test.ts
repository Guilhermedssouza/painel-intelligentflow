import { describe, expect, it } from 'vitest';
import {
  FILTROS_PADRAO,
  grupoNovo,
  soSaiAprovado,
  filtrosDoGrupo,
  padroesDeFiltroPorLojas,
  validarGrupo,
  marketplacesComCategoria,
  ofertaDePreview,
  renderizarTodas,
  TEMPLATES_PRONTOS,
  type ContextoValidacaoGrupo,
} from '../src';

const D1 = '11111111-1111-4111-8111-111111111111';
const D2 = '22222222-2222-4222-8222-222222222222';
const FORA = '99999999-9999-4999-8999-999999999999'; // destino de outra conta: não está no conjunto

const ctx = (extra: Partial<ContextoValidacaoGrupo> = {}): ContextoValidacaoGrupo => ({
  marketplacesConectados: ['shopee', 'aliexpress'],
  destinosAtivos: new Set([D1, D2]),
  ...extra,
});

const valido = (extra: Record<string, unknown> = {}) => ({
  ...grupoNovo(),
  name: 'Eletrônicos com 30%+ OFF',
  marketplaces: ['shopee'],
  destination_ids: [D1],
  ...extra,
});

const erros = (entrada: unknown, c = ctx()) => {
  const r = validarGrupo(entrada, c);
  return r.ok ? [] : r.erros;
};

describe('validarGrupo (servidor e painel)', () => {
  it('aceita um grupo completo e devolve só as colunas conhecidas', () => {
    const r = validarGrupo({ ...valido(), account_id: 'outra-conta', id: 'x', created_at: 'x' }, ctx());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.destinos).toEqual([D1]);
    expect(r.dados).not.toHaveProperty('account_id');
    expect(r.dados).not.toHaveProperty('id');
    expect(r.dados.name).toBe('Eletrônicos com 30%+ OFF');
  });

  it('exige nome', () => {
    expect(erros(valido({ name: '   ' }))).toContain('Dê um nome ao grupo.');
    expect(erros(valido({ name: undefined }))).toContain('Dê um nome ao grupo.');
  });

  it('exige ao menos uma loja CONECTADA', () => {
    expect(erros(valido({ marketplaces: [] }))).toContain('Escolha pelo menos um marketplace conectado.');
    expect(erros(valido({ marketplaces: ['amazon'] })).join(' ')).toMatch(/não conectado: amazon/);
    expect(erros(valido({ marketplaces: ['shopee', 'mercadolivre'] })).join(' ')).toMatch(/mercadolivre/);
    expect(erros(valido({ marketplaces: ['loja-inventada'] }))).toContain('Marketplace desconhecido.');
  });

  it('exige ao menos um destino ativo da própria conta', () => {
    expect(erros(valido({ destination_ids: [] })).join(' ')).toMatch(/pelo menos um destino/);
    expect(erros(valido({ destination_ids: undefined })).join(' ')).toMatch(/pelo menos um destino/);
    // destino de outra conta (ou inativo) não está no conjunto de ativos da conta
    expect(erros(valido({ destination_ids: [D1, FORA] })).join(' ')).toMatch(/não existe ou está inativo/);
    expect(erros(valido({ destination_ids: ['nao-e-uuid'] })).join(' ')).toMatch(/Destino inválido/);
  });

  it('exige template não vazio (só "---" e espaços também é vazio)', () => {
    expect(erros(valido({ template: '' })).join(' ')).toMatch(/template/);
    expect(erros(valido({ template: '  \n ---\n  ' })).join(' ')).toMatch(/template/);
    expect(erros(valido({ template: '{titulo}' }))).toEqual([]);
  });

  it('Card IntelligentFlow e IA ainda não existem', () => {
    expect(erros(valido({ image_mode: 'card' })).join(' ')).toMatch(/Fase 5/);
    expect(erros(valido({ ai_copy: true })).join(' ')).toMatch(/Fase 8/);
    expect(erros(valido({ image_mode: 'nenhuma' }))).toEqual([]);
  });

  it('limites numéricos', () => {
    expect(erros(valido({ min_discount_pct: 150 })).join(' ')).toMatch(/Desconto mínimo/);
    expect(erros(valido({ min_discount_pct: 50, max_discount_pct: 40 })).join(' ')).toMatch(/mínimo não pode ser maior/);
    expect(erros(valido({ min_price_cents: 5000, max_price_cents: 1000 })).join(' ')).toMatch(/preço mínimo/);
    expect(erros(valido({ max_offers_day: 0 })).join(' ')).toMatch(/Máx. ofertas/);
    expect(erros(valido({ dedupe_days: 365 })).join(' ')).toMatch(/sem repetir/);
    expect(erros(valido({ min_rating: 7 })).join(' ')).toMatch(/Nota mínima/);
    expect(erros(valido({ peak_hours: [8, 25] })).join(' ')).toMatch(/0 a 23/);
    expect(erros(valido({ min_discount_pct: 'abc' }))).not.toEqual([]);
  });

  it('vendas mínimas só valem com Shopee e/ou AliExpress; sem elas o campo vira vazio', () => {
    const c = ctx({ marketplacesConectados: ['shopee', 'amazon'] });
    const so_amazon = validarGrupo(valido({ marketplaces: ['amazon'], min_sales: 50 }), c);
    expect(so_amazon.ok && so_amazon.dados.min_sales).toBe(null);
    const com_shopee = validarGrupo(valido({ marketplaces: ['shopee', 'amazon'], min_sales: 50 }), c);
    expect(com_shopee.ok && com_shopee.dados.min_sales).toBe(50);
  });

  it('shopee_category é sempre "all" (Shopee só busca por palavra-chave) e horários saem ordenados', () => {
    const r = validarGrupo(valido({ shopee_category: 'Casa e Decoração', peak_hours: [18, 8, 12, 8] }), ctx());
    expect(r.ok && r.dados.shopee_category).toBe('all');
    expect(r.ok && r.dados.peak_hours).toEqual([8, 12, 18]);
  });

  it('palavras-chave: aceita texto com vírgula, tira repetidas (sem acento/caixa) e mantém o texto original', () => {
    const r = validarGrupo(valido({ keywords_required: 'Fone, fone, Câmera ,', keywords_blocked: ['capa', 'Capa '] }), ctx());
    expect(r.ok && r.dados.keywords_required).toEqual(['Fone', 'Câmera']);
    expect(r.ok && r.dados.keywords_blocked).toEqual(['capa']);
  });

  it('textos adicionais: só das lojas selecionadas', () => {
    const r = validarGrupo(valido({ extra_texts: { shopee: ' Cupons do dia ', aliexpress: 'não vale: loja fora do grupo' } }), ctx());
    expect(r.ok && r.dados.extra_texts).toEqual({ shopee: 'Cupons do dia' });
  });

  it('blocos do Mercado Livre e da Amazon são validados', () => {
    const c = ctx({ marketplacesConectados: ['mercadolivre', 'amazon', 'shopee'] });
    expect(erros(valido({ marketplaces: ['mercadolivre'], ml_categories: [{ id: 'MLB1051', subs: ['MLB1055'] }] }), c)).toEqual([]);
    expect(erros(valido({ marketplaces: ['mercadolivre'], ml_categories: [{ id: 'xx', subs: [] }] }), c).join(' ')).toMatch(/Mercado Livre/);
    const onze = Array.from({ length: 11 }, (_, i) => ({ id: `MLB${i + 1}`, subs: [] }));
    expect(erros(valido({ marketplaces: ['mercadolivre'], ml_categories: onze }), c).join(' ')).toMatch(/até 10/);
    const dez = onze.slice(0, 10);
    expect(erros(valido({ marketplaces: ['mercadolivre'], ml_categories: dez }), c)).toEqual([]);
    expect(erros(valido({ marketplaces: ['amazon'], amazon_category: '999' }), c).join(' ')).toMatch(/Amazon/);
    // loja desligada no grupo: o campo continua sendo validado (lixo é erro) em vez de ser jogado fora em silêncio
    expect(erros(valido({ marketplaces: ['shopee'], ml_categories: 'lixo' }), c).join(' ')).toMatch(/Mercado Livre/);
    expect(erros(valido({ marketplaces: ['shopee'], amazon_category: '999' }), c).join(' ')).toMatch(/Amazon/);
  });

  it('desligar o ML (ou a Amazon) no grupo e salvar MANTÉM as categorias; religar mostra as mesmas', () => {
    const c = ctx({ marketplacesConectados: ['mercadolivre', 'amazon', 'shopee'] });
    const cats = [{ id: 'MLB1055', subs: ['MLB1056'] }];
    const desligado = validarGrupo(valido({ marketplaces: ['shopee'], ml_categories: cats, amazon_category: '16194414011' }), c);
    expect(desligado.ok && desligado.dados.ml_categories).toEqual(cats);
    expect(desligado.ok && desligado.dados.amazon_category).toBe('16194414011');
    // guardado, mas sem uso: o grupo sem a loja não busca por categoria
    expect(desligado.ok && marketplacesComCategoria(desligado.dados)).toEqual([]);
    const religado = validarGrupo(valido({ marketplaces: ['shopee', 'mercadolivre'], ml_categories: cats }), c);
    expect(religado.ok && religado.dados.ml_categories).toEqual(cats);
    expect(religado.ok && marketplacesComCategoria(religado.dados)).toEqual(['mercadolivre']);
  });

  it('loja desconectada: erro só ao ADICIONAR; a que já estava no grupo salvo é aceita', () => {
    const c = ctx({ marketplacesConectados: ['shopee'] });
    // adicionando o ML (não conectado, não estava no grupo): erro
    expect(erros(valido({ marketplaces: ['shopee', 'mercadolivre'] }), c).join(' ')).toMatch(/Marketplace não conectado: mercadolivre/);
    expect(erros(valido({ marketplaces: ['shopee', 'mercadolivre'] }), { ...c, marketplacesAtuais: ['shopee'] }).join(' ')).toMatch(/não conectado/);
    // já estava no grupo salvo: aceita
    expect(erros(valido({ marketplaces: ['shopee', 'mercadolivre'] }), { ...c, marketplacesAtuais: ['shopee', 'mercadolivre'] })).toEqual([]);
    // a exceção vale só para a loja que já estava: outra loja nova e desconectada continua erro
    expect(erros(valido({ marketplaces: ['shopee', 'mercadolivre', 'amazon'] }), { ...c, marketplacesAtuais: ['mercadolivre'] }).join(' ')).toMatch(/não conectado: amazon/);
  });

  it('o grupo precisa de ao menos uma loja CONECTADA, mesmo com lojas antigas desconectadas', () => {
    const c = ctx({ marketplacesConectados: ['shopee'], marketplacesAtuais: ['mercadolivre'] });
    expect(erros(valido({ marketplaces: ['mercadolivre'] }), c).join(' ')).toMatch(/pelo menos um marketplace conectado/);
    expect(erros(valido({ marketplaces: ['mercadolivre', 'shopee'] }), c)).toEqual([]);
  });

  it('ml_require_approval: grupo NOVO nasce automático (false); true explícito e false explícito valem; não-booleano é recusado', () => {
    expect(grupoNovo().ml_require_approval).toBe(false);
    const sem = validarGrupo(valido({ ml_require_approval: undefined }), ctx());
    expect(sem.ok && sem.dados.ml_require_approval).toBe(false);
    const on = validarGrupo(valido({ ml_require_approval: true }), ctx());
    expect(on.ok && on.dados.ml_require_approval).toBe(true);
    const off = validarGrupo(valido({ ml_require_approval: false }), ctx());
    expect(off.ok && off.dados.ml_require_approval).toBe(false);
    expect(erros(valido({ ml_require_approval: 'nao' })).join(' ')).toMatch(/Mercado Livre: exigir aprovação inválido/);
  });

  it('o padrão novo não enfraquece a falha segura: coluna ausente ou nula continua EXIGINDO aprovação onde é lida', () => {
    // O mesmo `!== false` do worker (rodada, avisos) e do core (soSaiAprovado).
    const exige = (g: { ml_require_approval?: boolean | null }) => g.ml_require_approval !== false;
    expect(exige({})).toBe(true);
    expect(exige({ ml_require_approval: null })).toBe(true);
    expect(exige({ ml_require_approval: true })).toBe(true);
    expect(exige({ ml_require_approval: false })).toBe(false);
    expect(soSaiAprovado({ ml_require_approval: null }, { marketplace: 'mercadolivre' })).toBe(true);
    expect(soSaiAprovado({}, { marketplace: 'mercadolivre' })).toBe(true);
    expect(soSaiAprovado({ ml_require_approval: false }, { marketplace: 'mercadolivre', ml_catalog: false })).toBe(false);
  });

  it('corpo que não é objeto', () => {
    expect(validarGrupo(null, ctx()).ok).toBe(false);
    expect(validarGrupo('x', ctx()).ok).toBe(false);
    expect(validarGrupo([], ctx()).ok).toBe(false);
  });
});

describe('padrões de um grupo novo', () => {
  it('Shopee ou AliExpress: vendas mínimas 20 e nota mínima 4.0 já preenchidas', () => {
    expect(padroesDeFiltroPorLojas(['shopee'])).toEqual({ min_sales: 20, min_rating: 4 });
    expect(padroesDeFiltroPorLojas(['aliexpress', 'amazon'])).toEqual({ min_sales: 20, min_rating: 4 });
    expect(padroesDeFiltroPorLojas(['amazon', 'mercadolivre'])).toEqual({ min_sales: null, min_rating: 4 });
    expect(padroesDeFiltroPorLojas([])).toEqual({ min_sales: null, min_rating: 4 });
  });
  it('valores iniciais da especificação (desconto 20–80, 10/dia, 7 dias, 3 variantes, foto)', () => {
    const g = grupoNovo();
    expect(g).toMatchObject({ min_discount_pct: 20, max_discount_pct: 80, max_offers_day: 10, dedupe_days: 7, image_mode: 'foto', template_preset: 'variantes', accept_without_discount: false });
  });
});

describe('filtrosDoGrupo', () => {
  it('converte as colunas (numeric chega como texto do PostgREST) e usa as palavras normalizadas', () => {
    const f = filtrosDoGrupo({ ...grupoNovo(), min_rating: '4.0' as unknown as number, keywords_blocked: ['Película', 'CAPA'], accept_without_discount: true });
    expect(f.notaMin).toBe(4);
    expect(f.keywordsBloqueadas).toEqual(['pelicula', 'capa']);
    expect(f.aceitarSemDesconto).toBe(true);
    expect(filtrosDoGrupo(grupoNovo())).toMatchObject({ ...FILTROS_PADRAO });
  });
  it('lojas com categoria: só ML/Amazon, e só com categoria escolhida', () => {
    expect(marketplacesComCategoria({ marketplaces: ['shopee', 'amazon'], ml_categories: [], amazon_category: 'all' })).toEqual([]);
    expect(marketplacesComCategoria({ marketplaces: ['shopee', 'amazon'], ml_categories: [], amazon_category: '6740748011' })).toEqual(['amazon']);
  });
});

describe('ofertaDePreview', () => {
  it('Shopee: sem preço original e sem cupom; AliExpress: com tudo; nenhum dado real', () => {
    expect(ofertaDePreview('shopee')).toMatchObject({ originalPrice: undefined, coupon: undefined });
    expect(ofertaDePreview('aliexpress')).toMatchObject({ originalPrice: 27990, coupon: 'CUPOM10' });
    expect(ofertaDePreview('aliexpress').url).toContain('.invalid');
  });
  it('os 7 templates prontos renderizam com a oferta fictícia sem "R$ R$" nem variável sobrando', () => {
    for (const m of ['shopee', 'aliexpress'] as const) {
      for (const t of TEMPLATES_PRONTOS) {
        for (const canal of ['whatsapp', 'telegram'] as const) {
          for (const s of renderizarTodas({ template: t.template, oferta: ofertaDePreview(m), canal })) {
            expect(s.texto).not.toMatch(/R\$\s*R\$|\{[a-z_]+\}|undefined/);
            expect(s.desconhecidas).toEqual([]);
          }
        }
      }
    }
  });
});
