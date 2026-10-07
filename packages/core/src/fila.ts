// Fila de disparo (queue_items): conversão linha → oferta, render ÚNICO do item (preview e envio),
// filtros rápidos da busca manual e os motivos de descarte mostrados na resposta da busca.

import { aplicarFiltros, type FiltrosGrupo, type MotivoDescarte, type OrigemDesconto } from './filtros';
import type { Marketplace, Offer } from './types';
import { renderizar, type Canal, type SaidaTemplate } from './template/motor';

/** Nenhuma mensagem renderizada pode ter link maior que isso (o link longo da AliExpress comia 3/4 da legenda). */
export const MAX_CHARS_LINK = 100;

export const linkCurtoOk = (url: string | null | undefined): url is string => !!url && url.length <= MAX_CHARS_LINK;

export type StatusItemFila = 'pendente' | 'aprovado' | 'enviando' | 'enviado' | 'falhou' | 'pulado';

/** Linha de queue_items (colunas que o painel e o worker usam). */
export interface LinhaFila {
  id: string;
  account_id: string;
  group_id: string;
  marketplace: Marketplace;
  external_id: string;
  title: string;
  url: string;
  affiliate_url: string | null;
  image_url: string | null;
  price_cents: number;
  original_price_cents: number | null;
  discount_pct: number | string | null;
  /** 'informado_loja' = % informado pela loja (sem preço antigo): nunca vira "De R$" no post. */
  discount_source: OrigemDesconto | null;
  coupon: string | null;
  installments: { count: number; value: number; interestFree: boolean } | null;
  unit_price: { value: number; unit: string } | null;
  rating: number | string | null;
  reviews: number | null;
  sales: number | null;
  custom_text: string | null;
  source: string;
  status: StatusItemFila;
  error: string | null;
  created_at: string;
  sent_at: string | null;
  sending_started_at?: string | null;
}

const num = (v: unknown): number | undefined => {
  if (v === null || v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

/**
 * Linha da fila → Offer (o mesmo que o motor de template recebe no preview e no envio).
 * Desconto INFORMADO pela loja nunca chega ao post: sem preço antigo confiável o motor não tem âncora e
 * {desconto}/{preco_completo}/{preco_de_por} saem sem % (a Shopee calcula contra o preço mais alto entre variantes).
 * Por segurança, se a origem é 'informado_loja', o preço antigo e o % são zerados aqui também.
 */
export function ofertaDeLinhaFila(l: LinhaFila): Offer {
  const informado = l.discount_source === 'informado_loja';
  return {
    marketplace: l.marketplace,
    externalId: l.external_id,
    title: l.title,
    url: l.url,
    affiliateUrl: l.affiliate_url ?? undefined,
    imageUrl: l.image_url ?? '',
    price: l.price_cents,
    originalPrice: informado ? undefined : (l.original_price_cents ?? undefined),
    discountPct: informado ? undefined : num(l.discount_pct),
    coupon: l.coupon ?? undefined,
    installments: l.installments ?? undefined,
    unitPrice: l.unit_price ?? undefined,
    rating: num(l.rating),
    reviews: l.reviews ?? undefined,
    sales: l.sales ?? undefined,
  };
}

export interface EntradaRenderItem {
  /** Template do grupo (dispatch_groups.template). */
  templateGrupo: string;
  /** Texto editado à mão na fila (queue_items.custom_text): quando preenchido, vale no lugar do template do grupo. */
  textoEditado?: string | null;
  item: Pick<LinhaFila, 'id'> & Partial<LinhaFila> & Pick<LinhaFila, 'marketplace' | 'external_id' | 'title' | 'url' | 'price_cents'>;
  /** dispatch_groups.extra_texts (um texto por loja). */
  textosExtras?: Partial<Record<Marketplace, string>> | null;
  canal: Canal;
}

/**
 * ÚNICA função de render de um item da fila. O envio e o preview ("Editar texto", preview do grupo)
 * passam por aqui: mesma semente (id do item) → mesma variante e mesmo texto.
 */
export function renderizarItemFila(e: EntradaRenderItem): SaidaTemplate {
  const editado = e.textoEditado?.trim();
  return renderizar({
    template: editado ? e.textoEditado! : e.templateGrupo,
    oferta: ofertaDeLinhaFila(e.item as LinhaFila),
    canal: e.canal,
    semente: e.item.id,
    textoExtra: e.textosExtras?.[e.item.marketplace] ?? null,
  });
}

// ===== Filtros rápidos da busca manual =====

export type IdFiltroRapido = 'sem' | 'ate50' | 'ate100' | 'off30' | 'off50';

export const FILTROS_RAPIDOS: readonly { id: IdFiltroRapido; rotulo: string }[] = [
  { id: 'sem', rotulo: 'Sem filtro' },
  { id: 'ate50', rotulo: '💰 Até R$50' },
  { id: 'ate100', rotulo: '💰 Até R$100' },
  { id: 'off30', rotulo: '🔥 +30% OFF' },
  { id: 'off50', rotulo: '🔥 +50% OFF' },
];

export const ehFiltroRapido = (v: unknown): v is IdFiltroRapido => FILTROS_RAPIDOS.some((f) => f.id === v);

/** Aperta (nunca afrouxa) os filtros do grupo. "Sem filtro" = nenhum filtro rápido; as regras do grupo continuam valendo. */
export function aplicarFiltroRapido(filtros: FiltrosGrupo, id: IdFiltroRapido): FiltrosGrupo {
  const f = { ...filtros };
  const menor = (atual: number | null, novo: number) => (atual === null ? novo : Math.min(atual, novo));
  const maior = (atual: number | null, novo: number) => (atual === null ? novo : Math.max(atual, novo));
  if (id === 'ate50') f.precoMaxCentavos = menor(f.precoMaxCentavos, 5000);
  if (id === 'ate100') f.precoMaxCentavos = menor(f.precoMaxCentavos, 10000);
  if (id === 'off30') f.descontoMin = maior(f.descontoMin, 30);
  if (id === 'off50') f.descontoMin = maior(f.descontoMin, 50);
  // Os filtros rápidos valem mesmo se o grupo estiver em "Sem filtros".
  if (id !== 'sem') f.filtrosAtivos = true;
  return f;
}

// ===== Motivos de descarte da busca =====

export type MotivoBusca = MotivoDescarte | 'sem_imagem' | 'link_longo' | 'sem_link';

const GRUPOS_MOTIVO: Record<MotivoBusca, { chave: string; rotulo: string }> = {
  desconto_abaixo_do_minimo: { chave: 'desconto', rotulo: 'Desconto abaixo do mínimo' },
  desconto_acima_do_maximo: { chave: 'desconto_suspeito', rotulo: 'Desconto suspeito (acima do máximo)' },
  sem_desconto: { chave: 'sem_desconto', rotulo: 'Sem desconto informado' },
  preco_invalido: { chave: 'preco', rotulo: 'Preço fora da faixa' },
  preco_abaixo_do_minimo: { chave: 'preco', rotulo: 'Preço fora da faixa' },
  preco_acima_do_maximo: { chave: 'preco', rotulo: 'Preço fora da faixa' },
  vendas_abaixo_do_minimo: { chave: 'vendas', rotulo: 'Poucas vendas' },
  nota_abaixo_do_minimo: { chave: 'nota', rotulo: 'Nota baixa' },
  avaliacoes_abaixo_do_minimo: { chave: 'avaliacoes', rotulo: 'Poucas avaliações' },
  keyword_bloqueada: { chave: 'keyword', rotulo: 'Palavra bloqueada no título' },
  sem_keyword_obrigatoria: { chave: 'sem_keyword', rotulo: 'Título sem a palavra-chave' },
  duplicado: { chave: 'repetido', rotulo: 'Repetido (já na fila ou enviado no período)' },
  sem_imagem: { chave: 'sem_imagem', rotulo: 'Sem imagem' },
  link_longo: { chave: 'link_longo', rotulo: 'Link longo (sem link curto)' },
  sem_link: { chave: 'sem_link', rotulo: 'Sem link de afiliado' },
};

export interface ContagemDescarte {
  chave: string;
  rotulo: string;
  total: number;
}

/** Soma os descartes por motivo, do maior para o menor. */
export function contarDescartes(motivos: readonly MotivoBusca[]): ContagemDescarte[] {
  const mapa = new Map<string, ContagemDescarte>();
  for (const m of motivos) {
    const g = GRUPOS_MOTIVO[m];
    const atual = mapa.get(g.chave);
    if (atual) atual.total++;
    else mapa.set(g.chave, { ...g, total: 1 });
  }
  return [...mapa.values()].sort((a, b) => b.total - a.total || a.rotulo.localeCompare(b.rotulo));
}

// ===== Pipeline puro da busca (filtro + dedupe + sem imagem) =====

export interface ResultadoTriagem {
  aprovadas: { oferta: Offer; desconto: number | undefined; origemDesconto: OrigemDesconto | undefined }[];
  descartadas: { oferta: Offer; motivo: MotivoBusca; detalhe?: string }[];
}

/**
 * Triagem das candidatas da loja: sem imagem (quando o grupo usa foto) → dedupe + filtros do grupo.
 * Mantém a ordem do `aplicarFiltros` (maior desconto primeiro).
 */
export function triarCandidatas(
  candidatas: readonly Offer[],
  filtros: FiltrosGrupo,
  opcoes: {
    exigirImagem: boolean;
    anteriores: { marketplace: Marketplace; externalId: string; em: string | Date }[];
    dedupeDias: number;
    marketplacesComCategoria?: readonly Marketplace[];
    agora?: Date;
  },
): ResultadoTriagem {
  const descartadas: ResultadoTriagem['descartadas'] = [];
  const comImagem: Offer[] = [];
  for (const o of candidatas) {
    if (opcoes.exigirImagem && !o.imageUrl) descartadas.push({ oferta: o, motivo: 'sem_imagem' });
    else comImagem.push(o);
  }
  const r = aplicarFiltros(comImagem, filtros, {
    anteriores: opcoes.anteriores,
    dedupeDias: opcoes.dedupeDias,
    marketplacesComCategoria: opcoes.marketplacesComCategoria,
    agora: opcoes.agora,
  });
  return { aprovadas: r.aprovadas, descartadas: [...descartadas, ...r.descartadas] };
}
