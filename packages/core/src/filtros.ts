// Filtros de oferta por grupo de disparo (docs/02-ARQUITETURA.md, "Fluxo de uma oferta" passo 3).
// Porta de referencia/n8n/filtrar-produtos.code.js, generalizada para as regras configuráveis do grupo.

import { calcularDesconto, normalizarTexto, precoDoAnuncio, singular } from './formatacao';
import { titulosParecidos, tokensDoTitulo, type TokensTitulo } from './similaridade';
import type { Marketplace, Offer } from './types';

export interface FiltrosGrupo {
  /** "Com filtros / Sem filtros" do grupo. Desligado, só valem o anti-desconto-falso e o dedupe. */
  filtrosAtivos: boolean;
  /** % mínimo. 0/null = sem mínimo. Só se aplica a ofertas com preço antigo. */
  descontoMin: number | null;
  /** % máximo — anti-desconto-falso. Acima disso o preço "de" é inflado ou erro de API. */
  descontoMax: number | null;
  vendasMin: number | null;
  precoMinCentavos: number | null;
  precoMaxCentavos: number | null;
  /** Só aplicada quando a loja informa a nota. */
  notaMin: number | null;
  /** Só aplicada quando a loja informa o nº de avaliações. */
  avaliacoesMin: number | null;
  /** Pelo menos uma precisa aparecer (palavra inteira). */
  keywordsObrigatorias: string[];
  /** Nenhuma pode aparecer (palavra inteira). */
  keywordsBloqueadas: string[];
  /**
   * "Aceitar ofertas sem desconto informado" (dispatch_groups.accept_without_discount, migration 0006;
   * substitui o "sem preço antigo" da migration 0003).
   * Desligado (padrão): oferta sem desconto nenhum — nem calculado pelos preços, nem informado pela loja —
   * é descartada ("sem_desconto"). Ligado: ela passa (os outros filtros continuam) e o post usa "Por R$ X".
   */
  aceitarSemDesconto: boolean;
  /**
   * Teto do desconto INFORMADO PELA LOJA (Shopee sem preço antigo; dispatch_groups.max_informed_discount_pct, 0007).
   * Separado do teto do desconto calculado: a Shopee calcula contra o preço original mais alto entre variantes
   * (API −69% × página −63% em 07/10/2026). null = usa o descontoMax.
   */
  descontoMaxInformado: number | null;
}

/** Padrão do teto do desconto informado pela loja (decisão de 07/10/2026). */
export const DESCONTO_MAX_INFORMADO_PADRAO = 70;

/** Padrões do grupo (docs/01-ESPECIFICACAO-TELAS.md §4 e colunas de dispatch_groups). */
export const FILTROS_PADRAO: FiltrosGrupo = {
  filtrosAtivos: true,
  descontoMin: 20,
  descontoMax: 80,
  vendasMin: null,
  precoMinCentavos: null,
  precoMaxCentavos: null,
  notaMin: 4.0,
  avaliacoesMin: 50,
  keywordsObrigatorias: [],
  keywordsBloqueadas: [],
  aceitarSemDesconto: false,
  descontoMaxInformado: DESCONTO_MAX_INFORMADO_PADRAO,
};

export interface ContextoFiltro {
  /**
   * Lojas que buscam por categoria neste grupo. Nelas as keywords obrigatórias não se aplicam
   * ("Aplicadas às lojas sem categoria selecionada; Amazon e ML usam seus filtros próprios").
   * Amazon e Mercado Livre entram sempre, independente desta lista.
   */
  marketplacesComCategoria?: readonly Marketplace[];
}

export type MotivoDescarte =
  | 'preco_invalido'
  | 'desconto_acima_do_maximo'
  | 'sem_desconto'
  | 'desconto_abaixo_do_minimo'
  | 'preco_abaixo_do_minimo'
  | 'preco_acima_do_maximo'
  | 'vendas_abaixo_do_minimo'
  | 'nota_abaixo_do_minimo'
  | 'avaliacoes_abaixo_do_minimo'
  | 'keyword_bloqueada'
  | 'sem_keyword_obrigatoria'
  | 'duplicado';

/** De onde veio o % de desconto usado no filtro. */
export type OrigemDesconto = 'calculado' | 'informado_loja';

export type ResultadoFiltro =
  | { aprovada: true; desconto: number | undefined; origemDesconto: OrigemDesconto | undefined }
  | { aprovada: false; motivo: MotivoDescarte; detalhe?: string };

const SEM_KEYWORD_OBRIGATORIA: readonly Marketplace[] = ['amazon', 'mercadolivre'];

/** "fone, celular , ,notebook" → ["fone","celular","notebook"] (normalizadas). */
export function separarKeywords(lista: string | readonly string[]): string[] {
  const itens = typeof lista === 'string' ? lista.split(',') : lista;
  return [...new Set(itens.map(normalizarTexto).filter(Boolean))];
}

const mesmaPalavra = (a: string, b: string) => a === b || singular(a) === singular(b);

/**
 * Regra de palavra: palavra (ou expressão) inteira, sem acento e sem caixa, aceitando plural simples
 * em cada palavra ("fone" casa "Fones", "fones" casa "Fone", "fone bluetooth" casa "Fones Bluetooth").
 * Continua palavra inteira: "gel" não casa com "geladeira"; "fone bluetooth" não casa "Fone com Bluetooth".
 */
export function contemPalavra(texto: string, keyword: string): boolean {
  const kw = normalizarTexto(keyword).split(' ').filter(Boolean);
  if (!kw.length) return false;
  const t = normalizarTexto(texto).split(' ').filter(Boolean);
  for (let i = 0; i + kw.length <= t.length; i++) {
    if (kw.every((k, j) => mesmaPalavra(k, t[i + j]!))) return true;
  }
  return false;
}

/**
 * Desconto que a LOJA informou (ex.: priceDiscountRate da Shopee), normalizado para %.
 * Por segurança, valor entre 0 e 1 (fração, ex.: 0,48) é multiplicado por 100. Inválido ou ≥ 100 → undefined.
 */
export function normalizarDescontoLoja(valor: number | null | undefined): number | undefined {
  if (valor == null || !Number.isFinite(valor) || valor <= 0) return undefined;
  const pct = valor < 1 ? valor * 100 : valor;
  if (pct >= 100) return undefined;
  const arredondado = Math.round(pct);
  return arredondado > 0 ? arredondado : undefined;
}

/**
 * Desconto usado no filtro: calculado pelos preços quando há preço antigo; senão o informado pela loja
 * (só quando não há preço original). Nunca vira "De R$ X" no post: sem preço original o post sai "Por R$ X".
 */
export function descontoDaOferta(oferta: Offer): { desconto: number | undefined; origem: OrigemDesconto | undefined } {
  const calculado = calcularDesconto(precoDoAnuncio(oferta), oferta.originalPrice);
  if (calculado !== undefined) return { desconto: calculado, origem: 'calculado' };
  if (!oferta.originalPrice) {
    const informado = normalizarDescontoLoja(oferta.discountPct);
    if (informado !== undefined) return { desconto: informado, origem: 'informado_loja' };
  }
  return { desconto: undefined, origem: undefined };
}

export function filtrarOferta(oferta: Offer, filtros: FiltrosGrupo, ctx: ContextoFiltro = {}): ResultadoFiltro {
  if (!Number.isFinite(oferta.price) || oferta.price <= 0) return { aprovada: false, motivo: 'preco_invalido' };

  const { desconto, origem: origemDesconto } = descontoDaOferta(oferta);

  // Anti-desconto-falso vale mesmo com "Sem filtros" (regra do sistema, PADRAO-MARCA.md §2.2).
  // O desconto informado pela loja tem teto próprio (padrão 70%).
  const teto = origemDesconto === 'informado_loja' ? (filtros.descontoMaxInformado ?? filtros.descontoMax) : filtros.descontoMax;
  if (teto != null && desconto !== undefined && desconto > teto) {
    return {
      aprovada: false,
      motivo: 'desconto_acima_do_maximo',
      detalhe: origemDesconto === 'informado_loja' ? `${desconto}% (informado pela loja)` : `${desconto}%`,
    };
  }

  // Escolha do grupo, não filtro de oferta: vale também com "Sem filtros".
  if (desconto === undefined && !filtros.aceitarSemDesconto) return { aprovada: false, motivo: 'sem_desconto' };

  if (!filtros.filtrosAtivos) return { aprovada: true, desconto, origemDesconto };

  // Sem desconto nenhum (só chega aqui com aceitarSemDesconto) não há o que comparar: passa.
  if (filtros.descontoMin != null && desconto !== undefined && desconto < filtros.descontoMin) {
    return { aprovada: false, motivo: 'desconto_abaixo_do_minimo', detalhe: `${desconto}%` };
  }

  if (filtros.precoMinCentavos != null && oferta.price < filtros.precoMinCentavos) return { aprovada: false, motivo: 'preco_abaixo_do_minimo' };
  if (filtros.precoMaxCentavos != null && oferta.price > filtros.precoMaxCentavos) return { aprovada: false, motivo: 'preco_acima_do_maximo' };

  // Dados que só algumas lojas informam: ausente = não filtra (ML/Amazon não dão vendas, Amazon não dá nota).
  if (filtros.vendasMin != null && oferta.sales != null && oferta.sales < filtros.vendasMin) return { aprovada: false, motivo: 'vendas_abaixo_do_minimo' };
  if (filtros.notaMin != null && oferta.rating != null && oferta.rating < filtros.notaMin) return { aprovada: false, motivo: 'nota_abaixo_do_minimo' };
  if (filtros.avaliacoesMin != null && oferta.reviews != null && oferta.reviews < filtros.avaliacoesMin) return { aprovada: false, motivo: 'avaliacoes_abaixo_do_minimo' };

  const bloqueada = filtros.keywordsBloqueadas.find((kw) => contemPalavra(oferta.title, kw));
  if (bloqueada) return { aprovada: false, motivo: 'keyword_bloqueada', detalhe: bloqueada };

  const obrigatorias = filtros.keywordsObrigatorias.filter((kw) => normalizarTexto(kw));
  const ignoraObrigatorias =
    SEM_KEYWORD_OBRIGATORIA.includes(oferta.marketplace) || (ctx.marketplacesComCategoria ?? []).includes(oferta.marketplace);
  if (obrigatorias.length > 0 && !ignoraObrigatorias && !obrigatorias.some((kw) => contemPalavra(oferta.title, kw))) {
    return { aprovada: false, motivo: 'sem_keyword_obrigatoria' };
  }

  return { aprovada: true, desconto, origemDesconto };
}

export interface EnvioAnterior {
  marketplace: Marketplace;
  externalId: string;
  /** ISO ou Date de quando foi para a fila/enviado neste grupo (ou neste destino). */
  em: string | Date;
  /** Título, para o dedupe por título parecido (mesmo produto, outra loja/outro id). */
  titulo?: string | null;
}

const chaveDedupe = (m: Marketplace, id: string) => `${m}:${id}`;

/**
 * Mesmo produto não volta em `dedupeDias` (padrão 7): mesmo externalId da mesma loja OU título parecido
 * (`titulosParecidos`: mesmo produto vendido por lojas diferentes). Também remove repetidos dentro do próprio lote.
 */
export function removerDuplicados<T extends Pick<Offer, 'marketplace' | 'externalId'> & { title?: string }>(
  ofertas: readonly T[],
  anteriores: readonly EnvioAnterior[],
  dedupeDias: number,
  agora: Date = new Date(),
): { novas: T[]; duplicadas: T[] } {
  const limite = agora.getTime() - dedupeDias * 86_400_000;
  const validos = anteriores.filter((a) => new Date(a.em).getTime() >= limite);
  const vistos = new Set(validos.map((a) => chaveDedupe(a.marketplace, a.externalId)));
  const titulos: TokensTitulo[] = validos.filter((a) => a.titulo).map((a) => tokensDoTitulo(a.titulo!));
  const novas: T[] = [];
  const duplicadas: T[] = [];
  for (const o of ofertas) {
    const chave = chaveDedupe(o.marketplace, o.externalId);
    const tokens = o.title ? tokensDoTitulo(o.title) : null;
    if (vistos.has(chave) || (tokens && titulos.some((t) => titulosParecidos(tokens, t)))) {
      duplicadas.push(o);
    } else {
      vistos.add(chave);
      if (tokens) titulos.push(tokens);
      novas.push(o);
    }
  }
  return { novas, duplicadas };
}

export interface OfertaAprovada {
  oferta: Offer;
  desconto: number | undefined;
  /** 'informado_loja' = número da loja, sem preço antigo (Shopee). Fica registrado na fila. */
  origemDesconto: OrigemDesconto | undefined;
}

/**
 * Passa o lote inteiro: filtros do grupo + dedupe, ordenado pelo maior desconto
 * (como no n8n) e cortado em `limite`, se informado.
 */
export function aplicarFiltros(
  ofertas: readonly Offer[],
  filtros: FiltrosGrupo,
  opcoes: ContextoFiltro & { anteriores?: readonly EnvioAnterior[]; dedupeDias?: number; agora?: Date; limite?: number } = {},
): { aprovadas: OfertaAprovada[]; descartadas: { oferta: Offer; motivo: MotivoDescarte; detalhe?: string }[] } {
  const aprovadas: OfertaAprovada[] = [];
  const descartadas: { oferta: Offer; motivo: MotivoDescarte; detalhe?: string }[] = [];

  const { novas, duplicadas } = removerDuplicados(ofertas, opcoes.anteriores ?? [], opcoes.dedupeDias ?? 7, opcoes.agora);
  for (const d of duplicadas) descartadas.push({ oferta: d, motivo: 'duplicado' });

  for (const oferta of novas) {
    const r = filtrarOferta(oferta, filtros, opcoes);
    if (r.aprovada) aprovadas.push({ oferta, desconto: r.desconto, origemDesconto: r.origemDesconto });
    else descartadas.push({ oferta, motivo: r.motivo, detalhe: r.detalhe });
  }

  aprovadas.sort((a, b) => (b.desconto ?? -1) - (a.desconto ?? -1));
  return { aprovadas: opcoes.limite != null ? aprovadas.slice(0, opcoes.limite) : aprovadas, descartadas };
}
