// Fila de disparo (queue_items), dispatches e histórico. Mesma regra de src/db.ts: TODA função recebe
// `contaId` (do JWT) e filtra por account_id. Única exceção: recuperarEnviandoPreso (roda no boot).

import { moverNaFila, ordenarFilaDeEnvio, type AcaoOrdemFila, type OrigemItem, type EnvioAnterior, type LinhaFila, type Marketplace, type StatusItemFila } from '@intelligentflow/core';
import { checar, type Db } from './db';

/** Item novo da busca. Os campos de preço/oferta vêm do Offer já filtrado. */
export interface NovoItemFila {
  /** Só o Disparo manual escolhe o id (o painel mostra a prévia com a mesma semente de variante). */
  id?: string;
  /** Texto editado à mão (custom_text). */
  custom_text?: string | null;
  marketplace: Marketplace;
  external_id: string;
  title: string;
  url: string;
  affiliate_url: string;
  image_url: string | null;
  price_cents: number;
  original_price_cents: number | null;
  discount_pct: number | null;
  discount_source: 'calculado' | 'informado_loja' | null;
  coupon: string | null;
  /** 0010 (ML): preço do anúncio com condição e card de catálogo. */
  price_condition?: 'pix' | 'cupom' | null;
  conditional_price_cents?: number | null;
  ml_catalog?: boolean;
  installments: { count: number; value: number; interestFree: boolean } | null;
  unit_price: { value: number; unit: string } | null;
  rating: number | null;
  reviews: number | null;
  sales: number | null;
  /** Palavra-chave ou categoria que trouxe o item (variedade da rodada). */
  origin?: string | null;
}

/**
 * O que já saiu ou está na fila deste grupo desde `desdeIso`: base do dedupe (dedupe_days).
 * Soma queue_items (qualquer status) e dispatches enviados (continuam valendo depois de "Limpar enviados").
 */
export async function anterioresDoGrupo(db: Db, contaId: string, groupId: string, desdeIso: string): Promise<EnvioAnterior[]> {
  const fila = checar(
    await db.from('queue_items').select('marketplace, external_id, title, created_at').eq('account_id', contaId).eq('group_id', groupId).gte('created_at', desdeIso),
  ) as { marketplace: Marketplace; external_id: string; title: string | null; created_at: string }[];
  const enviados = checar(
    await db
      .from('dispatches')
      .select('marketplace, external_id, title, created_at')
      .eq('account_id', contaId)
      .eq('group_id', groupId)
      .eq('status', 'enviado')
      .gte('created_at', desdeIso),
  ) as { marketplace: Marketplace | null; external_id: string | null; title: string | null; created_at: string }[];
  return [
    ...fila.map((l) => ({ marketplace: l.marketplace, externalId: l.external_id, titulo: l.title, em: l.created_at })),
    ...enviados
      .filter((l) => l.marketplace && l.external_id)
      .map((l) => ({ marketplace: l.marketplace!, externalId: l.external_id!, titulo: l.title, em: l.created_at })),
  ];
}

/**
 * (i) DEDUPE POR DESTINO: o que já SAIU (dispatch 'enviado') em cada destino desde `desdeIso`, venha de qual grupo
 * de disparo vier. Chave do mapa = id do destino. `queueItemId` serve para não contar o próprio item.
 */
export async function anterioresDosDestinos(
  db: Db,
  contaId: string,
  destinoIds: readonly string[],
  desdeIso: string,
): Promise<Map<string, (EnvioAnterior & { queueItemId: string | null })[]>> {
  const mapa = new Map<string, (EnvioAnterior & { queueItemId: string | null })[]>();
  if (!destinoIds.length) return mapa;
  const r = checar(
    await db
      .from('dispatches')
      .select('destination_id, queue_item_id, marketplace, external_id, title, created_at')
      .eq('account_id', contaId)
      .eq('status', 'enviado')
      .in('destination_id', destinoIds as string[])
      .gte('created_at', desdeIso),
  ) as { destination_id: string; queue_item_id: string | null; marketplace: Marketplace | null; external_id: string | null; title: string | null; created_at: string }[];
  for (const l of r) {
    if (!l.marketplace || !l.external_id) continue;
    const lista = mapa.get(l.destination_id) ?? [];
    lista.push({ marketplace: l.marketplace, externalId: l.external_id, titulo: l.title, em: l.created_at, queueItemId: l.queue_item_id });
    mapa.set(l.destination_id, lista);
  }
  return mapa;
}

/** Quantos posts saíram (dispatch 'enviado') num destino desde `desdeIso`, somando todas as automações e o manual. */
export async function enviadosNoDestino(db: Db, contaId: string, destinoId: string, desdeIso: string): Promise<number> {
  const r = await db
    .from('dispatches')
    .select('id', { count: 'exact', head: true })
    .eq('account_id', contaId)
    .eq('destination_id', destinoId)
    .eq('status', 'enviado')
    .gte('created_at', desdeIso);
  checar(r);
  return (r as { count?: number | null }).count ?? 0;
}

/** Quantas mensagens saíram por um canal da conta desde `desdeIso` (teto por instância do WhatsApp: todos os grupos). */
export async function enviadosNoCanal(db: Db, contaId: string, canal: 'whatsapp' | 'telegram', desdeIso: string): Promise<number> {
  const r = await db
    .from('dispatches')
    .select('id', { count: 'exact', head: true })
    .eq('account_id', contaId)
    .eq('channel', canal)
    .eq('status', 'enviado')
    .gte('created_at', desdeIso);
  checar(r);
  return (r as { count?: number | null }).count ?? 0;
}

/** Itens DIFERENTES que o grupo enviou desde `desdeIso` (máx./dia do grupo). Conta pelos dispatches: vale depois de limpar a fila. */
export async function itensEnviadosDoGrupo(db: Db, contaId: string, groupId: string, desdeIso: string): Promise<number> {
  const r = checar(
    await db.from('dispatches').select('marketplace, external_id').eq('account_id', contaId).eq('group_id', groupId).eq('status', 'enviado').gte('created_at', desdeIso),
  ) as { marketplace: string | null; external_id: string | null }[];
  return new Set(r.map((l) => `${l.marketplace}:${l.external_id}`)).size;
}

/** Grava o resultado da rebusca (preço, imagem…) e quando foi rebuscado. */
export async function atualizarItemRebuscado(db: Db, contaId: string, id: string, campos: Record<string, unknown>, agoraIso: string): Promise<void> {
  checar(await db.from('queue_items').update({ ...campos, refreshed_at: agoraIso }).eq('account_id', contaId).eq('id', id));
}

export async function inserirItens(
  db: Db,
  contaId: string,
  groupId: string,
  itens: NovoItemFila[],
  agoraIso: string,
  origem: 'busca_manual' | 'automacao' | 'disparo_manual' | 'extensao' = 'busca_manual',
): Promise<LinhaFila[]> {
  if (!itens.length) return [];
  const linhas = itens.map((i) => ({
    ...i,
    account_id: contaId,
    group_id: groupId,
    source: origem,
    status: 'pendente',
    created_at: agoraIso,
  }));
  return checar(await db.from('queue_items').insert(linhas).select('*')) as LinhaFila[];
}

export async function itemDaConta(db: Db, contaId: string, id: string): Promise<LinhaFila | null> {
  const r = await db.from('queue_items').select('*').eq('account_id', contaId).eq('id', id).maybeSingle();
  return checar(r) as LinhaFila | null;
}

const REENVIAVEIS: StatusItemFila[] = ['pendente', 'aprovado', 'falhou', 'pulado'];

/** Marca 'enviando' só se o item ainda está num status que pode ser enviado. false = outro pedido chegou antes. */
export async function reivindicarItem(db: Db, contaId: string, id: string, agoraIso: string): Promise<boolean> {
  const r = await db
    .from('queue_items')
    .update({ status: 'enviando', sending_started_at: agoraIso, error: null })
    .eq('account_id', contaId)
    .eq('id', id)
    .in('status', REENVIAVEIS)
    .select('id');
  return (checar(r) as unknown[]).length > 0;
}

/** Há item da conta em 'enviando'? (Um envio manual por vez por conta.) */
export async function haEnvioEmAndamento(db: Db, contaId: string): Promise<boolean> {
  // Item reservado por uma rodada de automação (run_id) não trava o envio manual.
  const r = await db.from('queue_items').select('id').eq('account_id', contaId).eq('status', 'enviando').is('run_id', null).limit(1);
  return (checar(r) as unknown[]).length > 0;
}

export async function finalizarItem(
  db: Db,
  contaId: string,
  id: string,
  d: { status: 'enviado' | 'falhou' | 'pulado' | 'pendente'; erro: string | null; agoraIso: string },
): Promise<void> {
  checar(
    await db
      .from('queue_items')
      .update({ status: d.status, error: d.erro, sent_at: d.status === 'enviado' ? d.agoraIso : null, sending_started_at: null, run_id: null })
      .eq('account_id', contaId)
      .eq('id', id),
  );
}

/** Edita o texto (custom_text). null/vazio volta a usar o template do grupo. Não mexe em item enviando/enviado. */
export async function atualizarTextoItem(db: Db, contaId: string, id: string, texto: string | null): Promise<boolean> {
  const r = await db
    .from('queue_items')
    .update({ custom_text: texto })
    .eq('account_id', contaId)
    .eq('id', id)
    .in('status', REENVIAVEIS)
    .select('id');
  return (checar(r) as unknown[]).length > 0;
}

/**
 * Pular = tirar da vez sem apagar: pendente/aprovado → 'pulado' (a rodada só pega pendente/aprovado). Voltar = 'pulado' → 'pendente'.
 * Usa o status 'pulado' que já existe no banco; item enviando/enviado não muda. false = o item não estava no status esperado.
 */
export async function pularItem(db: Db, contaId: string, id: string, pular: boolean): Promise<boolean> {
  const campos = pular ? { status: 'pulado', error: 'Pulado na Produção' } : { status: 'pendente', error: null };
  const r = await db
    .from('queue_items')
    .update(campos)
    .eq('account_id', contaId)
    .eq('id', id)
    .in('status', pular ? ['pendente', 'aprovado'] : ['pulado'])
    .select('id');
  return (checar(r) as unknown[]).length > 0;
}

/**
 * Aprovar = liberar para a rodada automática: 'pendente' → 'aprovado'. Desaprovar = 'aprovado' → 'pendente'.
 * Só nesses dois status (enviando/enviado/pulado/falhou não mudam). false = o item não estava no status esperado.
 */
export async function aprovarItem(db: Db, contaId: string, id: string, aprovar: boolean): Promise<boolean> {
  const r = await db
    .from('queue_items')
    .update({ status: aprovar ? 'aprovado' : 'pendente' })
    .eq('account_id', contaId)
    .eq('id', id)
    .eq('status', aprovar ? 'pendente' : 'aprovado')
    .is('run_id', null)
    .select('id');
  return (checar(r) as unknown[]).length > 0;
}

/**
 * Ordem manual (5C): "Enviar primeiro" / subir / descer. Só mexe em item da conta, 'pendente' ou 'aprovado' e livre
 * (sem rodada). A lista de referência é a MESMA que a rodada usa (`ordenarFilaDeEnvio`) sobre os itens móveis do grupo.
 * 'nao_encontrado' = não é da conta, ou não está em status que permita mover.
 */
export async function ordenarItem(db: Db, contaId: string, id: string, acao: AcaoOrdemFila): Promise<'ok' | 'nao_encontrado'> {
  const movivel = ['pendente', 'aprovado'];
  const alvo = (checar(
    await db.from('queue_items').select('id, group_id').eq('account_id', contaId).eq('id', id).in('status', movivel).is('run_id', null).limit(1),
  ) as { id: string; group_id: string }[])[0];
  if (!alvo) return 'nao_encontrado';
  const lista = checar(
    await db
      .from('queue_items')
      .select('id, status, created_at, position')
      .eq('account_id', contaId)
      .eq('group_id', alvo.group_id)
      .in('status', movivel)
      .is('run_id', null)
      .order('created_at')
      .limit(1000),
  ) as { id: string; status: string; created_at: string; position: number | null }[];
  const mudancas = moverNaFila(ordenarFilaDeEnvio(lista), id, acao);
  if (mudancas === null) return 'nao_encontrado';
  for (const m of mudancas) {
    checar(await db.from('queue_items').update({ position: m.position }).eq('account_id', contaId).eq('id', m.id).in('status', movivel).is('run_id', null));
  }
  return 'ok';
}

/** Remove um item (nunca um que está sendo enviado). */
export async function removerItem(db: Db, contaId: string, id: string): Promise<boolean> {
  const r = await db.from('queue_items').delete().eq('account_id', contaId).eq('id', id).neq('status', 'enviando').select('id');
  return (checar(r) as unknown[]).length > 0;
}

/** "Limpar enviados" / "Excluir todos". Item em 'enviando' nunca é apagado. Devolve quantos saíram. */
export async function removerItens(db: Db, contaId: string, escopo: 'enviados' | 'todos'): Promise<number> {
  let q = db.from('queue_items').delete().eq('account_id', contaId).neq('status', 'enviando');
  if (escopo === 'enviados') q = q.eq('status', 'enviado');
  return (checar(await q.select('id')) as unknown[]).length;
}

/** Quantos itens do grupo já saíram desde `desdeIso` (limite diário do envio manual: só aviso). */
export async function enviadosDesde(db: Db, contaId: string, groupId: string, desdeIso: string): Promise<number> {
  const r = await db.from('queue_items').select('id').eq('account_id', contaId).eq('group_id', groupId).eq('status', 'enviado').gte('sent_at', desdeIso);
  return (checar(r) as unknown[]).length;
}

export interface NovoDispatch {
  queueItemId: string;
  groupId: string;
  destinoId: string;
  canal: 'whatsapp' | 'telegram';
  marketplace: Marketplace;
  externalId: string;
  titulo: string;
  texto: string | null;
  status: 'enviado' | 'falhou';
  erro: string | null;
  mensagemId: string | null;
  link: string | null;
  /** queue_items.source do item (guardado no dispatch: sobrevive a "Limpar enviados"). */
  origem?: string | null;
  agoraIso: string;
  automationId?: string | null;
  runId?: string | null;
}

export async function registrarDispatch(db: Db, contaId: string, d: NovoDispatch): Promise<void> {
  checar(
    await db.from('dispatches').insert({
      account_id: contaId,
      queue_item_id: d.queueItemId,
      group_id: d.groupId,
      destination_id: d.destinoId,
      channel: d.canal,
      marketplace: d.marketplace,
      external_id: d.externalId,
      title: d.titulo,
      rendered_text: d.texto,
      status: d.status,
      error: d.erro,
      external_message_id: d.mensagemId,
      affiliate_url: d.link,
      source: d.origem ?? null,
      created_at: d.agoraIso,
      ...(d.automationId ? { automation_id: d.automationId, run_id: d.runId ?? null } : {}),
    }),
  );
}

/**
 * Boot do worker: item preso em 'enviando' (o processo caiu no meio) vira 'falhou'. SEM conta: roda sobre todas.
 * Só mexe em quem está há mais de `cutoffIso` em 'enviando'.
 */
export async function recuperarEnviandoPreso(db: Db, cutoffIso: string): Promise<number> {
  const r = await db
    .from('queue_items')
    .update({ status: 'falhou', error: 'envio interrompido (reinício do worker)', sending_started_at: null })
    .eq('status', 'enviando')
    .is('run_id', null) // reservado por rodada: quem cuida é a recuperação das rodadas (src/automacoes/recuperar.ts)
    .lt('sending_started_at', cutoffIso)
    .select('id');
  return (checar(r) as unknown[]).length;
}

// ===== Histórico =====

export interface FiltroHistorico {
  de?: string;
  ate?: string;
  marketplace?: string;
  groupId?: string;
  status?: 'enviado' | 'falhou';
  origem?: OrigemItem;
}

export interface LinhaHistorico {
  id: string;
  created_at: string;
  title: string | null;
  marketplace: Marketplace | null;
  group_id: string | null;
  destination_id: string | null;
  channel: 'whatsapp' | 'telegram';
  status: 'enviado' | 'falhou';
  error: string | null;
  affiliate_url: string | null;
  source: OrigemItem | null;
}

export async function historico(
  db: Db,
  contaId: string,
  f: FiltroHistorico,
  pagina: number,
  porPagina: number,
): Promise<{ linhas: (LinhaHistorico & { grupo: string | null; destino: string | null })[]; total: number }> {
  let q = db
    .from('dispatches')
    .select('id, created_at, title, marketplace, group_id, destination_id, channel, status, error, affiliate_url, source', { count: 'exact' })
    .eq('account_id', contaId);
  if (f.de) q = q.gte('created_at', f.de);
  if (f.ate) q = q.lt('created_at', f.ate);
  if (f.marketplace) q = q.eq('marketplace', f.marketplace);
  if (f.groupId) q = q.eq('group_id', f.groupId);
  if (f.status) q = q.eq('status', f.status);
  if (f.origem) q = q.eq('source', f.origem);
  const de = (pagina - 1) * porPagina;
  const r = await q.order('created_at', { ascending: false }).range(de, de + porPagina - 1);
  const linhas = checar(r) as LinhaHistorico[];
  const total = (r as { count?: number | null }).count ?? linhas.length;

  // Nomes de grupo e destino (sempre filtrados pela conta).
  const grupoIds = [...new Set(linhas.map((l) => l.group_id).filter((x): x is string => !!x))];
  const destinoIds = [...new Set(linhas.map((l) => l.destination_id).filter((x): x is string => !!x))];
  const grupos = grupoIds.length
    ? (checar(await db.from('dispatch_groups').select('id, name').eq('account_id', contaId).in('id', grupoIds)) as { id: string; name: string }[])
    : [];
  const destinos = destinoIds.length
    ? (checar(await db.from('destinations').select('id, name').eq('account_id', contaId).in('id', destinoIds)) as { id: string; name: string | null }[])
    : [];
  return {
    total,
    linhas: linhas.map((l) => ({
      ...l,
      grupo: grupos.find((g) => g.id === l.group_id)?.name ?? null,
      destino: destinos.find((d) => d.id === l.destination_id)?.name ?? null,
    })),
  };
}
