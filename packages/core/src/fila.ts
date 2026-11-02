// Fila de disparo (queue_items): conversão linha → oferta, render ÚNICO do item (preview e envio),
// filtros rápidos da busca manual e os motivos de descarte mostrados na resposta da busca.

import { aplicarFiltros, type FiltrosGrupo, type MotivoDescarte, type OrigemDesconto } from './filtros';
import type { LinhaGrupo } from './grupo';
import { proximaRodada, type ConfigAgenda } from './agenda';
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
  /** 0010: preço do anúncio com condição (ML) e card de catálogo. */
  price_condition?: 'pix' | 'cupom' | null;
  conditional_price_cents?: number | null;
  ml_catalog?: boolean;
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
  /** 0007: palavra/categoria que trouxe o item, rodada que o reservou e quando foi rebuscado na loja. */
  origin?: string | null;
  run_id?: string | null;
  refreshed_at?: string | null;
  /** Ordem manual na fila do grupo (5C): menor sai antes; null = sem ordem manual. */
  position?: number | null;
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
    priceCondition: l.price_condition ?? undefined,
    conditionalPrice: l.conditional_price_cents ?? undefined,
    mlCatalog: l.ml_catalog || undefined,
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

/** Campos do grupo que mexem no que sai (template, textos extras por loja e se leva foto). */
export type GrupoParaEnvio = Pick<LinhaGrupo, 'template' | 'extra_texts' | 'image_mode'>;

export interface EnvioMontado extends SaidaTemplate {
  /** Foto que acompanha a mensagem (modo foto do grupo e item com imagem); null = só texto. */
  fotoUrl: string | null;
}

/**
 * O que SAI de um item da fila num canal: texto, tamanho e foto. É a ÚNICA montagem usada pelo envio
 * (Telegram e WhatsApp), pelo "Editar texto" e pela tela Produção: nunca reimplemente em outro lugar.
 * `textoEditado` só é passado para pré-visualizar um rascunho; o padrão é o texto salvo no item.
 */
export function montarEnvioItem(item: LinhaFila, grupo: GrupoParaEnvio, canal: Canal, textoEditado: string | null = item.custom_text): EnvioMontado {
  const saida = renderizarItemFila({ templateGrupo: grupo.template, textoEditado, item, textosExtras: grupo.extra_texts, canal });
  return { ...saida, fotoUrl: grupo.image_mode === 'foto' && item.image_url ? item.image_url : null };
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

export type MotivoBusca = MotivoDescarte | 'sem_imagem' | 'link_longo' | 'sem_link' | 'fallback_ordenacao' | 'repetido_destino' | 'variedade' | 'loja_sem_resposta' | 'sessao_expirada' | 'preco_condicionado' | 'ml_catalogo';

/** Motivos do resumo que NÃO são descarte de oferta (só aviso): não entram no total de descartados. */
export const MOTIVOS_SO_AVISO = ['fallback_ordenacao', 'loja_sem_resposta', 'sessao_expirada'] as const;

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
  repetido_destino: { chave: 'repetido_destino', rotulo: 'Repetido no destino (já saiu neste canal/grupo no período, por outro grupo de disparo)' },
  variedade: { chave: 'variedade', rotulo: 'Variedade (mais de 2 seguidos da mesma origem)' },
  loja_sem_resposta: { chave: 'loja_sem_resposta', rotulo: 'A loja não respondeu a tempo (a rodada seguiu com as outras)' },
  sessao_expirada: { chave: 'sessao_expirada', rotulo: 'Sessão do Mercado Livre expirada (a rodada seguiu sem ele; renove o cookie em Marketplaces)' },
  preco_condicionado: { chave: 'preco_condicionado', rotulo: 'Preço só no Pix/cupom, sem preço cheio' },
  ml_catalogo: { chave: 'ml_catalogo', rotulo: 'Mercado Livre: catálogo (preço não garantido no link; grupo no automático)' },
  fallback_ordenacao: { chave: 'fallback_ordenacao', rotulo: 'Fallback de ordenação (Shopee voltou vazia em "mais vendidos"; usada a ordem por comissão)' },
};

/** Total de descartes de verdade (sem os motivos que são só aviso). */
export function totalDescartados(contagens: readonly ContagemDescarte[]): number {
  return contagens.filter((c) => !(MOTIVOS_SO_AVISO as readonly string[]).includes(c.chave)).reduce((n, c) => n + c.total, 0);
}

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
    /**
     * Grupo com o ML no automático: catálogo (`mlCatalog`) aprovado nos filtros vira descarte `ml_catalogo` em vez de entrar
     * na fila. O link de catálogo abre o vencedor da compra (outro preço possível) e catálogo pendente nunca sai sozinho (7A.6):
     * na fila ele só ocupava espaço e o dedupe até expirar. Conta depois do dedupe e dos filtros, para o número dizer quantos
     * teriam entrado.
     */
    descartarCatalogoMl?: boolean;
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
  if (!opcoes.descartarCatalogoMl) return { aprovadas: r.aprovadas, descartadas: [...descartadas, ...r.descartadas] };
  const aprovadas: ResultadoTriagem['aprovadas'] = [];
  for (const a of r.aprovadas) {
    if (a.oferta.marketplace === 'mercadolivre' && a.oferta.mlCatalog === true) descartadas.push({ oferta: a.oferta, motivo: 'ml_catalogo' });
    else aprovadas.push(a);
  }
  return { aprovadas, descartadas: [...descartadas, ...r.descartadas] };
}

// ===== Contagem de itens enviados (Dashboard) =====

/**
 * "Enviados hoje" conta ITENS, não dispatches (um item com 2 destinos é 1 enviado). Chave = loja + id do produto
 * (continua valendo depois de "Limpar enviados", quando o queue_item_id fica nulo); sem eles, o próprio item.
 */
export function contarItensEnviados(
  linhas: readonly { queue_item_id?: string | null; marketplace?: string | null; external_id?: string | null; id?: string }[],
): number {
  const chaves = new Set<string>();
  for (const l of linhas) {
    chaves.add(l.marketplace && l.external_id ? `${l.marketplace}:${l.external_id}` : (l.queue_item_id ?? l.id ?? String(chaves.size)));
  }
  return chaves.size;
}

// ===== (h) Rebusca de item velho antes de enviar =====

/** Item há mais que isso na fila (desde a entrada ou a última rebusca) é conferido na loja antes de enviar. */
export const IDADE_REBUSCA_MS = 2 * 60 * 60_000;
/**
 * O ML não tem rebusca por id (`buscarPorId`), então o preço do hub não é reconferido antes de enviar. Item do ML com mais
 * que isso na fila não sai em rodada automática (o dono precisa coletar de novo). "Enviar agora" manual não é bloqueado.
 */
export const IDADE_MAX_ML_MS = 24 * 60 * 60_000;

/** Item do Mercado Livre velho demais para sair sozinho (desde a entrada na fila; rebusca não existe para o ML). */
export function mlExpirado(item: Pick<LinhaFila, 'marketplace' | 'created_at'>, agoraMs: number): boolean {
  if (item.marketplace !== 'mercadolivre') return false;
  const base = new Date(item.created_at).getTime();
  return Number.isFinite(base) && agoraMs - base > IDADE_MAX_ML_MS;
}
export const MOTIVO_ML_EXPIRADO = 'Expirado: o preço do Mercado Livre pode ter mudado. Colete de novo.';
/** Variação de preço acima disso é "mudou" (registra o antes/depois; se não passar mais nos filtros, descarta). */
export const VARIACAO_PRECO_REBUSCA = 0.05;

export function precisaRebuscar(item: Pick<LinhaFila, 'created_at'> & { refreshed_at?: string | null }, agoraMs: number): boolean {
  const base = new Date(item.refreshed_at ?? item.created_at).getTime();
  return Number.isFinite(base) && agoraMs - base > IDADE_REBUSCA_MS;
}

export type ResultadoRebusca =
  | {
      acao: 'enviar';
      /** Colunas a gravar no item (preço, imagem, desconto…). */
      atualizar: Partial<Pick<LinhaFila, 'price_cents' | 'original_price_cents' | 'discount_pct' | 'discount_source' | 'image_url' | 'coupon' | 'rating' | 'sales'>>;
      /** Preço mudou mais de 5% (texto para o log/resumo). */
      aviso?: string;
    }
  | { acao: 'descartar'; motivo: string };

const fmt = (c: number) => `R$ ${(c / 100).toFixed(2).replace('.', ',')}`;

/**
 * Decide o que fazer com o item depois de rebuscar na loja (função pura; o worker grava e envia).
 * - Sumiu (null) → descarta "sumiu da loja".
 * - Senão os filtros do grupo valem de novo sobre o produto ATUAL (preço, desconto, nota, vendas); não passou →
 *   descarta com o motivo (e o antes/depois do preço quando mudou mais de 5%).
 * - Passou → envia com os dados atuais (o link curto e o título ficam os do item).
 */
export function avaliarRebusca(
  item: Pick<LinhaFila, 'price_cents' | 'image_url'>,
  nova: Offer | null,
  filtros: FiltrosGrupo,
  ctx: { marketplacesComCategoria?: readonly Marketplace[] } = {},
): ResultadoRebusca {
  if (!nova) return { acao: 'descartar', motivo: 'O produto sumiu da loja (indisponível)' };
  const variacao = item.price_cents > 0 ? (nova.price - item.price_cents) / item.price_cents : 0;
  const mudou = Math.abs(variacao) > VARIACAO_PRECO_REBUSCA;
  const antesDepois = `${fmt(item.price_cents)} → ${fmt(nova.price)} (${variacao > 0 ? '+' : ''}${Math.round(variacao * 100)}%)`;
  const r = aplicarFiltros([nova], filtros, { ...ctx, anteriores: [], dedupeDias: 0 });
  const ok = r.aprovadas[0];
  if (!ok) {
    const d = r.descartadas[0]!;
    const rotulo = GRUPOS_MOTIVO[d.motivo].rotulo.toLowerCase();
    return { acao: 'descartar', motivo: mudou ? `Preço mudou ${antesDepois} e não passa mais nos filtros: ${rotulo}` : `Não passa mais nos filtros: ${rotulo}` };
  }
  return {
    acao: 'enviar',
    atualizar: {
      price_cents: nova.price,
      original_price_cents: nova.originalPrice ?? null,
      discount_pct: ok.desconto ?? null,
      discount_source: ok.origemDesconto ?? null,
      image_url: nova.imageUrl || item.image_url,
      coupon: nova.coupon ?? null,
      rating: nova.rating ?? null,
      sales: nova.sales ?? null,
    },
    ...(mudou ? { aviso: `Preço atualizado na rebusca: ${antesDepois}` } : {}),
  };
}

// ===== Origem do item (5C) =====

/** Valores de queue_items.source (check da 0001). Lista fechada: o Histórico só filtra por eles. */
export const ORIGENS_ITEM = ['automacao', 'disparo_manual', 'busca_manual', 'extensao'] as const;
export type OrigemItem = (typeof ORIGENS_ITEM)[number];
export const ROTULO_ORIGEM: Record<OrigemItem, string> = {
  automacao: 'Automação',
  disparo_manual: 'Disparo manual',
  busca_manual: 'Busca manual',
  extensao: 'Extensão',
};
export const ehOrigemItem = (v: unknown): v is OrigemItem => typeof v === 'string' && (ORIGENS_ITEM as readonly string[]).includes(v);

// ===== Ordem da fila (5C) =====

export type AcaoOrdemFila = 'primeiro' | 'subir' | 'descer';
export const ACOES_ORDEM_FILA: readonly AcaoOrdemFila[] = ['primeiro', 'subir', 'descer'];

type ItemOrdenavel = { id: string; status: string; created_at: string; position?: number | null };

/**
 * Ordem em que a rodada USA os itens de um grupo (e em que a Produção os mostra):
 * 1º os com ordem manual (`position` crescente), 2º os aprovados na mão, 3º os frescos desta rodada (`primeiro`),
 * 4º o resto pela idade. A ordem só muda a PRIORIDADE: quem pode sair continua sendo decidido por `status` e pelas
 * regras do grupo/ML na reserva; esta função nunca libera item nenhum.
 */
export function ordenarFilaDeEnvio<T extends ItemOrdenavel>(itens: readonly T[], primeiro: readonly string[] = []): T[] {
  const faixa = (i: T) => (i.position != null ? 0 : i.status === 'aprovado' ? 1 : primeiro.includes(i.id) ? 2 : 3);
  return [...itens].sort((a, b) => {
    const fa = faixa(a);
    const fb = faixa(b);
    if (fa !== fb) return fa - fb;
    if (fa === 0 && a.position !== b.position) return (a.position as number) - (b.position as number);
    return a.created_at.localeCompare(b.created_at);
  });
}

/**
 * Garante 1 oferta do Mercado Livre entre as `vagas` primeiras da rodada, SEM coletar nada a mais (a coleta do ML é espaçada
 * para proteger a conta): se a fila já tem ML elegível e nenhum cabe nas primeiras vagas, o mais antigo sobe para logo depois
 * dos itens com ordem manual (a ordem do dono continua mandando). Não libera item nenhum: só muda a prioridade.
 * `elegivel` diz quais itens do ML podem mesmo sair (a lista de entrada já vem filtrada pela reserva, mas a função é pura).
 */
export function priorizarUmMl<T extends ItemOrdenavel & { marketplace: string }>(ordenados: readonly T[], vagas: number): T[] {
  const lista = [...ordenados];
  if (vagas <= 0) return lista;
  if (lista.slice(0, vagas).some((i) => i.marketplace === 'mercadolivre')) return lista;
  const idx = lista.findIndex((i) => i.marketplace === 'mercadolivre');
  if (idx < 0) return lista;
  const [ml] = lista.splice(idx, 1);
  let destino = 0;
  while (destino < lista.length && lista[destino]!.position != null) destino++;
  lista.splice(destino, 0, ml!);
  return lista;
}

/**
 * Quantos itens do Mercado Livre esta rodada pode usar, para o estoque de ML durar até a próxima coleta (pedido do dono em
 * 30/10/2026: ML em toda rodada, não 10 de uma vez e nada depois). Divide o estoque elegível pelas rodadas que ainda vêm
 * até `limiteMs` (a próxima coleta, ou a validade de 24 h do item mais velho, o que vier antes), contando esta.
 * Sem limite conhecido (o grupo nunca coletou ML) não limita. Com estoque, nunca devolve 0.
 */
export function cotaMlDaRodada(p: { estoque: number; agoraMs: number; agenda: ConfigAgenda; limiteMs: number | null }): number {
  if (p.estoque <= 0) return 0;
  if (p.limiteMs === null || !Number.isFinite(p.limiteMs) || p.limiteMs <= p.agoraMs) return p.estoque;
  let rodadas = 1;
  let t = p.agoraMs;
  // No máximo 200 passos (intervalo mínimo de 15 min cobre 50 h): proteção contra agenda estranha.
  for (let i = 0; i < 200; i++) {
    t = proximaRodada(p.agenda, t);
    if (!Number.isFinite(t) || t > p.limiteMs) break;
    rodadas++;
  }
  return Math.max(1, Math.ceil(p.estoque / rodadas));
}

/**
 * Tira da lista os itens do ML além da `cota` (eles continuam na fila para as próximas rodadas). O ML com ordem manual
 * (`position`) sempre fica: foi o dono quem pôs na frente. Os outros ML ficam na ordem em que estavam.
 */
export function limitarMl<T extends ItemOrdenavel & { marketplace: string }>(ordenados: readonly T[], cota: number): T[] {
  let usados = 0;
  return ordenados.filter((i) => {
    if (i.marketplace !== 'mercadolivre' || i.position != null) return true;
    if (usados >= cota) return false;
    usados++;
    return true;
  });
}

/**
 * Novas posições depois de mover `id` na lista JÁ ordenada (`ordenarFilaDeEnvio`). Renumera 1..k só do começo da lista
 * (até o item movido e todos os que já têm posição), então itens sem ordem manual lá no fundo continuam sem. Devolve só
 * o que mudou; [] = nada a fazer (já está no limite) e null = item não está na lista.
 */
export function moverNaFila(ordenados: readonly ItemOrdenavel[], id: string, acao: AcaoOrdemFila): { id: string; position: number }[] | null {
  const idx = ordenados.findIndex((i) => i.id === id);
  if (idx < 0) return null;
  const alvo = acao === 'primeiro' ? 0 : acao === 'subir' ? idx - 1 : idx + 1;
  if (alvo < 0 || alvo >= ordenados.length || alvo === idx) return [];
  const nova = ordenados.map((i) => i.id);
  nova.splice(idx, 1);
  nova.splice(alvo, 0, id);
  let ultimoComPosicao = -1;
  ordenados.forEach((i, n) => {
    if (i.position != null) ultimoComPosicao = n;
  });
  const k = Math.max(idx, alvo, ultimoComPosicao) + 1;
  const antes = new Map(ordenados.map((i) => [i.id, i.position ?? null]));
  const mudou: { id: string; position: number }[] = [];
  nova.slice(0, k).forEach((nid, n) => {
    if (antes.get(nid) !== n + 1) mudou.push({ id: nid, position: n + 1 });
  });
  return mudou;
}

/**
 * O item só sai depois de aprovado? (mesma regra da reserva da rodada, `reservarItens`):
 * grupo com "exigir aprovação" (todas as lojas), ou Mercado Livre com o grupo no modo semi-automático, ou ML de catálogo.
 * `ml_require_approval` ausente = exige (falha segura, como na rodada).
 */
export function soSaiAprovado(
  grupo: { require_approval?: boolean | null; ml_require_approval?: boolean | null },
  item: { marketplace?: string | null; ml_catalog?: boolean | null },
): boolean {
  if (grupo.require_approval === true) return true;
  return item.marketplace === 'mercadolivre' && (grupo.ml_require_approval !== false || item.ml_catalog === true);
}
