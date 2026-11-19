// Grupo de disparo (dispatch_groups): tipos, padrões, validação e conversão para os filtros do core.
// Puro: o painel usa para o formulário e o worker usa para validar de novo no servidor
// (o painel nunca grava direto na tabela: migration 0006).

import { DESCONTO_MAX_INFORMADO_PADRAO, FILTROS_PADRAO, separarKeywords, type FiltrosGrupo } from './filtros';
import type { Offer } from './types';
import { normalizarTexto } from './formatacao';
import { MARKETPLACE_IDS, type Marketplace } from './types';
import { separarVariantes } from './template/variantes';
import { TEMPLATES_PRONTOS } from './template/prontos';

export type ModoGrupo = 'manual' | 'automatico';
export type ModoImagem = 'foto' | 'card' | 'nenhuma';
export type TipoPromocaoMl = 'todas' | 'relampago' | 'do_dia';

/** Teto de categorias por grupo. Não aumenta as chamadas ao ML: a coleta tem teto próprio (2 chamadas), qualquer que seja a lista. */
export const MAX_CATEGORIAS_ML = 10;

export interface CategoriaMl {
  id: string;
  subs: string[];
}

/** Colunas de dispatch_groups editáveis pelo usuário (nomes do banco). */
export interface DadosGrupo {
  name: string;
  marketplaces: Marketplace[];
  mode: ModoGrupo;
  filters_enabled: boolean;
  min_discount_pct: number | null;
  max_discount_pct: number | null;
  /** Teto do desconto INFORMADO pela loja (Shopee sem preço antigo), padrão 70 (migration 0007). */
  max_informed_discount_pct: number | null;
  min_sales: number | null;
  min_price_cents: number | null;
  max_price_cents: number | null;
  min_rating: number | null;
  min_reviews: number | null;
  /** Só vale com Mercado Livre no grupo (Fase 7). */
  ml_categories: CategoriaMl[];
  ml_promotion_type: TipoPromocaoMl;
  /**
   * Só vale com Mercado Livre no grupo (migration 0009). true (padrão) = semi-automático: o ML só sai depois de aprovado
   * na Produção. false = automático: o ML 'pendente' sai sozinho, sem conferir (o preço do hub pode estar errado).
   */
  ml_require_approval: boolean;
  /** Só vale com Amazon no grupo (Fase 7). */
  amazon_category: string;
  /** Shopee só busca por palavra-chave (docs/02-ARQUITETURA.md, Shopee): sempre 'all'. */
  shopee_category: 'all';
  keywords_required: string[];
  keywords_blocked: string[];
  max_offers_day: number;
  peak_hours: number[];
  dedupe_days: number;
  extra_texts: Partial<Record<Marketplace, string>>;
  template: string;
  template_preset: string | null;
  image_mode: ModoImagem;
  ai_copy: boolean;
  require_approval: boolean;
  accept_without_discount: boolean;
  active: boolean;
}

/** Linha de dispatch_groups como vem do banco (campos extras inclusos). */
export interface LinhaGrupo extends DadosGrupo {
  id: string;
  account_id: string;
  created_at: string;
  updated_at: string;
}

/** Lojas que informam vendas: só nelas "Vendas mínimas" faz sentido. */
export const LOJAS_COM_VENDAS: readonly Marketplace[] = ['shopee', 'aliexpress'];

export const VENDAS_MIN_PADRAO = 20;
export const NOTA_MIN_PADRAO = 4.0;
export const AVALIACOES_MIN_PADRAO = 50;
export const PLACEHOLDER_KEYWORDS_BLOQUEADAS = 'organizador, capa, cabo, suporte, película';

export const temLojaComVendas = (marketplaces: readonly Marketplace[]) => marketplaces.some((m) => LOJAS_COM_VENDAS.includes(m));

/**
 * Grupo "geral" (sem nicho): keywords obrigatórias vazias. A loja escolhe os produtos (Shopee: mais vendidos sem
 * palavra; AliExpress: rodízio de categorias amplas). Os filtros de qualidade continuam valendo.
 */
export const ehGrupoGeral = (g: Pick<DadosGrupo, 'keywords_required'>) =>
  !(g.keywords_required ?? []).some((k) => normalizarTexto(k) !== '');

export const SELO_GRUPO_GERAL = 'Geral — a loja escolhe os produtos';

/**
 * Grupo novo que tenha Shopee ou AliExpress já vem com Vendas mínimas = 20 e Nota mínima 4.0 (editáveis).
 * Sem essas lojas: vendas vazio (campo trancado), nota continua 4.0 (a loja informando ou não).
 */
export function padroesDeFiltroPorLojas(marketplaces: readonly Marketplace[]): { min_sales: number | null; min_rating: number } {
  return { min_sales: temLojaComVendas(marketplaces) ? VENDAS_MIN_PADRAO : null, min_rating: NOTA_MIN_PADRAO };
}

export const TEXTO_EXTRA_LOJA_PLACEHOLDER: Partial<Record<Marketplace, string>> = {
  amazon: '🌟 Seja Prime e teste 30 dias grátis: …',
  shopee: 'Cupons do dia: …',
  aliexpress: '🪙 Use suas moedas no checkout para baixar mais o preço',
};

export const CATEGORIAS_AMAZON: readonly { id: string; nome: string }[] = [
  { id: 'all', nome: 'Todas' },
  { id: '18991079011', nome: 'Alimentos e Bebidas' },
  { id: '18914209011', nome: 'Automotivo' },
  { id: '17242603011', nome: 'Bebês' },
  { id: '16194414011', nome: 'Beleza' },
  { id: '16194299011', nome: 'Brinquedos e Jogos' },
  { id: '7791937011', nome: 'CD e Vinil' },
  { id: '16191000011', nome: 'Casa' },
  { id: '16339926011', nome: 'Computadores e Informática' },
  { id: '16957125011', nome: 'Cozinha' },
  { id: '7791856011', nome: 'DVD e Blu-ray' },
  { id: '16333486011', nome: 'Dispositivos Amazon' },
  { id: '16522082011', nome: 'Eletrodomésticos' },
  { id: '16209062011', nome: 'Eletrônicos e Tecnologia' },
  { id: '17349396011', nome: 'Esporte Aventura e Lazer' },
  { id: '16957182011', nome: 'Ferramentas e Construção' },
  { id: '7791985011', nome: 'Games e Consoles' },
  { id: '18991195011', nome: 'Indústria e Comércio' },
  { id: '18991252011', nome: 'Instrumentos Musicais' },
  { id: '18991021011', nome: 'Jardim e Piscina' },
  { id: '6740748011', nome: 'Livros' },
  { id: '5308307011', nome: 'Loja Kindle' },
  { id: '17365811011', nome: 'Moda' },
  { id: '16957239011', nome: 'Papelaria e Escritório' },
  { id: '18991136011', nome: 'Pet Shop' },
  { id: '16215417011', nome: 'Saúde e Bem-Estar' },
];

/** Valores iniciais de um grupo novo (docs/01-ESPECIFICACAO-TELAS.md §4). */
export function grupoNovo(): DadosGrupo {
  return {
    name: '',
    marketplaces: [],
    mode: 'automatico',
    filters_enabled: true,
    min_discount_pct: FILTROS_PADRAO.descontoMin,
    max_discount_pct: FILTROS_PADRAO.descontoMax,
    max_informed_discount_pct: DESCONTO_MAX_INFORMADO_PADRAO,
    min_sales: null,
    min_price_cents: null,
    max_price_cents: null,
    min_rating: FILTROS_PADRAO.notaMin,
    min_reviews: FILTROS_PADRAO.avaliacoesMin,
    ml_categories: [],
    ml_promotion_type: 'todas',
    // Automático por padrão (item 5a, 16/11/2026). Só vale para grupo NOVO: grupo existente não muda, e coluna ausente/nula
    // continua exigindo aprovação onde ela é lida (`!== false`, falha segura).
    ml_require_approval: false,
    amazon_category: 'all',
    shopee_category: 'all',
    keywords_required: [],
    keywords_blocked: [],
    max_offers_day: 10,
    peak_hours: [],
    dedupe_days: 7,
    extra_texts: {},
    template: TEMPLATES_PRONTOS.find((t) => t.id === 'variantes')!.template,
    template_preset: 'variantes',
    image_mode: 'foto',
    ai_copy: false,
    require_approval: false,
    accept_without_discount: false,
    active: true,
  };
}

// ===== Conversão para os filtros =====

type ParaFiltros = Pick<
  DadosGrupo,
  | 'filters_enabled'
  | 'min_discount_pct'
  | 'max_discount_pct'
  | 'max_informed_discount_pct'
  | 'min_sales'
  | 'min_price_cents'
  | 'max_price_cents'
  | 'min_rating'
  | 'min_reviews'
  | 'keywords_required'
  | 'keywords_blocked'
  | 'accept_without_discount'
>;

/** Colunas do grupo → FiltrosGrupo do motor. Os numeric do Postgres chegam como string pelo PostgREST: converte. */
export function filtrosDoGrupo(g: ParaFiltros): FiltrosGrupo {
  const n = (v: unknown): number | null => {
    if (v === null || v === undefined || v === '') return null;
    const x = Number(v);
    return Number.isFinite(x) ? x : null;
  };
  return {
    filtrosAtivos: g.filters_enabled !== false,
    descontoMin: n(g.min_discount_pct),
    descontoMax: n(g.max_discount_pct),
    vendasMin: n(g.min_sales),
    precoMinCentavos: n(g.min_price_cents),
    precoMaxCentavos: n(g.max_price_cents),
    notaMin: n(g.min_rating),
    avaliacoesMin: n(g.min_reviews),
    keywordsObrigatorias: separarKeywords(g.keywords_required ?? []),
    keywordsBloqueadas: separarKeywords(g.keywords_blocked ?? []),
    aceitarSemDesconto: g.accept_without_discount === true,
    // Linha antiga (antes da 0007) não tem a coluna: vale o padrão de 70%.
    descontoMaxInformado: g.max_informed_discount_pct === undefined ? DESCONTO_MAX_INFORMADO_PADRAO : n(g.max_informed_discount_pct),
  };
}

/** Lojas que buscam por categoria no grupo (nelas as keywords obrigatórias não se aplicam). Shopee: nunca. */
export function marketplacesComCategoria(g: Pick<DadosGrupo, 'marketplaces' | 'ml_categories' | 'amazon_category'>): Marketplace[] {
  const lojas: Marketplace[] = [];
  if (g.marketplaces.includes('mercadolivre') && g.ml_categories.length > 0) lojas.push('mercadolivre');
  if (g.marketplaces.includes('amazon') && g.amazon_category && g.amazon_category !== 'all') lojas.push('amazon');
  return lojas;
}

// ===== Validação (painel e servidor) =====

export interface ContextoValidacaoGrupo {
  /** Lojas com credencial 'conectado' na conta. */
  marketplacesConectados: readonly Marketplace[];
  /**
   * Lojas que o grupo JÁ tem salvo (na criação: nenhuma). Loja desconectada só é erro quando está sendo ADICIONADA agora;
   * a que já estava no grupo continua aceita, senão desconectar uma loja trava o salvamento e o dono desliga a loja e perde as categorias.
   */
  marketplacesAtuais?: readonly Marketplace[];
  /** Ids dos destinos ATIVOS da conta (o worker consulta; destino de outra conta nunca entra aqui). */
  destinosAtivos: ReadonlySet<string>;
}

export type ResultadoValidacaoGrupo =
  | { ok: true; dados: DadosGrupo; destinos: string[] }
  | { ok: false; erros: string[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ehObjeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function numeroOuNulo(v: unknown): number | null | undefined {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(',', '.')) : NaN;
  return Number.isFinite(n) ? n : undefined; // undefined = inválido
}

function listaDePalavras(v: unknown): string[] | undefined {
  const itens = typeof v === 'string' ? v.split(',') : Array.isArray(v) ? v : undefined;
  if (!itens) return undefined;
  const vistos = new Set<string>();
  const saida: string[] = [];
  for (const i of itens) {
    if (typeof i !== 'string') return undefined;
    const t = i.trim();
    const chave = normalizarTexto(t);
    if (!chave || vistos.has(chave)) continue;
    vistos.add(chave);
    saida.push(t);
  }
  return saida;
}

/**
 * Valida o corpo vindo do painel e devolve só as colunas conhecidas (whitelist).
 * Regras do servidor: nome, ≥1 loja conectada, ≥1 destino ativo, template não vazio, mais os limites de cada campo.
 */
export function validarGrupo(entrada: unknown, ctx: ContextoValidacaoGrupo): ResultadoValidacaoGrupo {
  const erros: string[] = [];
  if (!ehObjeto(entrada)) return { ok: false, erros: ['Dados do grupo inválidos.'] };
  const e = entrada;
  const base = grupoNovo();

  const name = typeof e.name === 'string' ? e.name.trim().replace(/\s+/g, ' ') : '';
  if (!name) erros.push('Dê um nome ao grupo.');
  else if (name.length > 80) erros.push('O nome do grupo pode ter no máximo 80 letras.');

  // Lojas
  let marketplaces: Marketplace[] = [];
  if (Array.isArray(e.marketplaces)) {
    const ids = [...new Set(e.marketplaces)];
    const invalidas = ids.filter((m) => typeof m !== 'string' || !(MARKETPLACE_IDS as readonly string[]).includes(m));
    if (invalidas.length) erros.push('Marketplace desconhecido.');
    else marketplaces = ids as Marketplace[];
  }
  if (marketplaces.length === 0) erros.push('Escolha pelo menos um marketplace conectado.');
  else {
    const atuais = ctx.marketplacesAtuais ?? [];
    const fora = marketplaces.filter((m) => !ctx.marketplacesConectados.includes(m) && !atuais.includes(m));
    if (fora.length) erros.push(`Marketplace não conectado: ${fora.join(', ')}. Conecte em Marketplaces antes de usar no grupo.`);
    else if (!marketplaces.some((m) => ctx.marketplacesConectados.includes(m))) {
      erros.push('O grupo precisa de pelo menos um marketplace conectado. Conecte em Marketplaces.');
    }
  }

  const mode = e.mode === undefined ? base.mode : e.mode;
  if (mode !== 'manual' && mode !== 'automatico') erros.push('Modo de produtos inválido.');

  const filters_enabled = e.filters_enabled === undefined ? true : e.filters_enabled;
  if (typeof filters_enabled !== 'boolean') erros.push('"Com filtros / Sem filtros" inválido.');

  // Números
  const num = (campo: string, rotulo: string, min: number, max: number, inteiro: boolean, padrao: number | null): number | null => {
    const bruto = e[campo] === undefined ? padrao : e[campo];
    const v = numeroOuNulo(bruto);
    if (v === undefined || (v !== null && (v < min || v > max || (inteiro && !Number.isInteger(v))))) {
      erros.push(`${rotulo}: informe ${inteiro ? 'um número inteiro' : 'um número'} entre ${min} e ${max}.`);
      return null;
    }
    return v;
  };
  const min_discount_pct = num('min_discount_pct', 'Desconto mínimo', 0, 100, false, base.min_discount_pct);
  const max_discount_pct = num('max_discount_pct', 'Desconto máximo', 1, 100, false, base.max_discount_pct);
  if (min_discount_pct !== null && max_discount_pct !== null && min_discount_pct > max_discount_pct) {
    erros.push('O desconto mínimo não pode ser maior que o máximo.');
  }
  const max_informed_discount_pct = num('max_informed_discount_pct', 'Desconto máximo informado pela loja', 1, 100, false, base.max_informed_discount_pct);
  const vendasValidas = temLojaComVendas(marketplaces);
  const min_sales_bruto = num('min_sales', 'Vendas mínimas', 0, 10_000_000, true, null);
  // "Disponível exclusivamente para grupos de Shopee e/ou AliExpress": sem essas lojas o campo não vale.
  const min_sales = vendasValidas ? min_sales_bruto : null;
  const min_price_cents = num('min_price_cents', 'Preço mínimo', 0, 100_000_000, true, null);
  const max_price_cents = num('max_price_cents', 'Preço máximo', 0, 100_000_000, true, null);
  if (min_price_cents !== null && max_price_cents !== null && min_price_cents > max_price_cents) {
    erros.push('O preço mínimo não pode ser maior que o máximo.');
  }
  const min_rating = num('min_rating', 'Nota mínima', 0, 5, false, base.min_rating);
  const min_reviews = num('min_reviews', 'Avaliações mínimas', 0, 10_000_000, true, base.min_reviews);
  const max_offers_day = num('max_offers_day', 'Máx. ofertas por dia', 1, 500, true, base.max_offers_day) ?? base.max_offers_day;
  const dedupe_days = num('dedupe_days', 'Dias sem repetir o produto', 1, 90, true, base.dedupe_days) ?? base.dedupe_days;

  const keywords_required = listaDePalavras(e.keywords_required ?? []);
  const keywords_blocked = listaDePalavras(e.keywords_blocked ?? []);
  for (const [lista, rotulo] of [[keywords_required, 'obrigatórias'], [keywords_blocked, 'bloqueadas']] as const) {
    if (!lista) erros.push(`Palavras-chave ${rotulo}: use texto separado por vírgula.`);
    else if (lista.length > 50 || lista.some((k) => k.length > 60)) erros.push(`Palavras-chave ${rotulo}: no máximo 50 palavras de até 60 letras.`);
  }

  // Horários do grupo
  let peak_hours: number[] = [];
  if (e.peak_hours !== undefined) {
    if (!Array.isArray(e.peak_hours) || e.peak_hours.some((h) => !Number.isInteger(h) || (h as number) < 0 || (h as number) > 23)) {
      erros.push('Horários do grupo: use horas inteiras de 0 a 23.');
    } else peak_hours = [...new Set(e.peak_hours as number[])].sort((a, b) => a - b);
  }

  // Blocos de ML e Amazon: validados e GUARDADOS mesmo com a loja desligada no grupo (só não são usados: ver
  // `marketplacesComCategoria`). Assim desligar e religar a loja não apaga a configuração.
  let ml_categories: CategoriaMl[] = [];
  if (e.ml_categories !== undefined) {
    const ok =
      Array.isArray(e.ml_categories) &&
      e.ml_categories.length <= MAX_CATEGORIAS_ML &&
      e.ml_categories.every(
        (c) =>
          ehObjeto(c) &&
          typeof c.id === 'string' &&
          /^MLB\d{1,10}$/.test(c.id) &&
          Array.isArray(c.subs) &&
          c.subs.length <= 5 &&
          c.subs.every((s) => typeof s === 'string' && /^MLB\d{1,10}$/.test(s)),
      );
    if (!ok) erros.push(`Categorias do Mercado Livre: até ${MAX_CATEGORIAS_ML} categorias, com até 5 subcategorias cada (ex.: MLB1051).`);
    else ml_categories = (e.ml_categories as CategoriaMl[]).map((c) => ({ id: c.id, subs: [...new Set(c.subs)] }));
  }
  const ml_promotion_type = e.ml_promotion_type === undefined ? base.ml_promotion_type : e.ml_promotion_type;
  if (!['todas', 'relampago', 'do_dia'].includes(ml_promotion_type as string)) erros.push('Tipo de promoção do Mercado Livre inválido.');
  let amazon_category = 'all';
  if (e.amazon_category !== undefined) {
    if (typeof e.amazon_category !== 'string' || !CATEGORIAS_AMAZON.some((c) => c.id === e.amazon_category)) erros.push('Categoria da Amazon inválida.');
    else amazon_category = e.amazon_category;
  }

  // Textos adicionais: só das lojas selecionadas
  const extra_texts: Partial<Record<Marketplace, string>> = {};
  if (e.extra_texts !== undefined) {
    if (!ehObjeto(e.extra_texts)) erros.push('Textos adicionais inválidos.');
    else {
      for (const m of marketplaces) {
        const v = e.extra_texts[m];
        if (v === undefined || v === null || v === '') continue;
        if (typeof v !== 'string' || v.length > 500) erros.push(`Texto adicional (${m}): no máximo 500 caracteres.`);
        else if (v.trim()) extra_texts[m] = v.trim();
      }
    }
  }

  // Template
  const template = typeof e.template === 'string' ? e.template.replace(/\r\n?/g, '\n') : '';
  if (separarVariantes(template).length === 0) erros.push('O template da mensagem não pode ficar vazio.');
  else if (template.length > 6000) erros.push('O template é grande demais (máximo 6.000 caracteres).');
  const presetsValidos = [...TEMPLATES_PRONTOS.map((t) => t.id as string), 'personalizado'];
  const template_preset = e.template_preset === undefined || e.template_preset === null ? 'personalizado' : e.template_preset;
  if (typeof template_preset !== 'string' || !presetsValidos.includes(template_preset)) erros.push('Template pronto inválido.');

  // Imagem, IA, aprovação, aceitar sem desconto, ativo
  const image_mode = e.image_mode === undefined ? base.image_mode : e.image_mode;
  if (image_mode === 'card') erros.push('O Card IntelligentFlow chega na Fase 5. Use "Foto do produto" ou "Sem imagem".');
  else if (image_mode !== 'foto' && image_mode !== 'nenhuma') erros.push('Modo de imagem inválido.');
  if (e.ai_copy === true) erros.push('A IA de copies chega na Fase 8.');
  const bool = (campo: string, rotulo: string, padrao: boolean) => {
    const v = e[campo] === undefined ? padrao : e[campo];
    if (typeof v !== 'boolean') {
      erros.push(`${rotulo} inválido.`);
      return padrao;
    }
    return v;
  };
  const require_approval = bool('require_approval', 'Exigir aprovação', false);
  const ml_require_approval = bool('ml_require_approval', 'Mercado Livre: exigir aprovação', base.ml_require_approval);
  const accept_without_discount = bool('accept_without_discount', 'Aceitar ofertas sem desconto informado', false);
  const active = bool('active', 'Ativo', true);

  // Destinos
  const destinos = Array.isArray(e.destination_ids) ? [...new Set(e.destination_ids)] : [];
  if (destinos.some((d) => typeof d !== 'string' || !UUID.test(d))) erros.push('Destino inválido.');
  else if (destinos.length === 0) erros.push('Escolha pelo menos um destino (grupo de WhatsApp ou canal do Telegram).');
  else if (destinos.some((d) => !ctx.destinosAtivos.has(d as string))) erros.push('Um dos destinos escolhidos não existe ou está inativo. Atualize a lista e escolha de novo.');

  if (erros.length) return { ok: false, erros };
  return {
    ok: true,
    destinos: destinos as string[],
    dados: {
      name,
      marketplaces,
      mode: mode as ModoGrupo,
      filters_enabled: filters_enabled as boolean,
      min_discount_pct,
      max_discount_pct,
      max_informed_discount_pct,
      min_sales,
      min_price_cents,
      max_price_cents,
      min_rating,
      min_reviews,
      ml_categories,
      ml_promotion_type: ml_promotion_type as TipoPromocaoMl,
      ml_require_approval,
      amazon_category,
      shopee_category: 'all',
      keywords_required: keywords_required!,
      keywords_blocked: keywords_blocked!,
      max_offers_day,
      peak_hours,
      dedupe_days,
      extra_texts,
      template,
      template_preset: template_preset as string,
      image_mode: image_mode as ModoImagem,
      ai_copy: false,
      require_approval,
      accept_without_discount,
      active,
    },
  };
}

/**
 * Oferta fictícia do preview do template (nenhum dado real). Cada loja mostra o que ela realmente informa:
 * a Shopee não tem preço original nem cupom (o post sai "Por R$ X"); a AliExpress tem preço antigo e cupom.
 */
export function ofertaDePreview(marketplace: Marketplace): Offer {
  const base: Offer = {
    marketplace,
    externalId: 'preview',
    title: 'Fone de Ouvido Bluetooth 5.3 TWS com Cancelamento de Ruído',
    url: 'https://exemplo.invalid/produto',
    affiliateUrl: 'https://exemplo.invalid/oferta',
    imageUrl: '',
    price: 14990,
    originalPrice: 27990,
    discountPct: 46,
    coupon: 'CUPOM10',
    installments: { count: 5, value: 2998, interestFree: true },
    rating: 4.8,
    reviews: 1200,
    sales: 5000,
  };
  if (marketplace === 'shopee') return { ...base, originalPrice: undefined, coupon: undefined, installments: undefined, discountPct: 46 };
  return base;
}
