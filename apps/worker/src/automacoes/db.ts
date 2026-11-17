// Automações, configurações (tetos e "Pausar todas") e rodadas. Mesma regra de src/db.ts: TODA função recebe
// `contaId` e filtra por account_id. EXCEÇÕES (rodam no agendador e no boot, sobre todas as contas, sem JWT):
// automacoesAtivasDoSistema, rodadasPresasDoSistema e contasQueEsperamWhatsapp — cada linha devolvida carrega o
// account_id dela, e tudo o que vem depois volta a usar as funções com conta.

import type { DadosAutomacao, DadosConfigTetos, LinhaFila, Marketplace } from '@intelligentflow/core';
import { CONFIG_TETOS_PADRAO, IDADE_MAX_ML_MS, MOTIVO_ML_EXPIRADO, limitarMl, mlExpirado, ordenarFilaDeEnvio, priorizarUmMl, soSaiAprovado } from '@intelligentflow/core';
import { checar, UNICO_VIOLADO, type Db } from '../db';

export interface LinhaAutomacao {
  id: string;
  account_id: string;
  kind: 'grupo' | 'mix' | 'marketplace';
  group_id: string | null;
  mix_marketplaces: Marketplace[];
  dispatch_enabled: boolean;
  interval_min: number;
  window_start: string;
  window_end: string;
  items_per_round_tg: number;
  items_per_round_wa: number;
  gap_tg_min_s: number;
  gap_tg_max_s: number;
  gap_wa_min_s: number;
  gap_wa_max_s: number;
  send_whatsapp: boolean;
  next_cycle_at: string | null;
  last_dispatch_at: string | null;
  paused_reason: string | null;
  paused_at: string | null;
  state: EstadoAutomacao | null;
  created_at?: string;
  updated_at?: string;
}

/** Estado guardado entre rodadas (rodízio do modo geral e última loja do Mix). */
export interface EstadoAutomacao {
  categoria_aliexpress?: string;
  /** Rodízio do Mercado Livre no modo geral: última categoria/subcategoria coletada (alvos de `alvosMl`). */
  categoria_ml?: string;
  /** Quando cada grupo coletou o Mercado Livre pela última vez (ISO). A coleta do ML é espaçada, separada do envio. */
  coleta_ml?: Record<string, string>;
  ultima_loja_mix?: Marketplace;
}

export interface LinhaRodada {
  id: string;
  account_id: string;
  automation_id: string;
  trigger: 'agenda' | 'manual';
  scheduled_for: string | null;
  started_at: string;
  finished_at: string | null;
  status: 'rodando' | 'concluida' | 'interrompida' | 'pausada' | 'fim_da_janela' | 'erro';
  reason: string | null;
  marketplaces: Marketplace[];
  origins: string[];
  fetched: number;
  queued: number;
  sent_tg: number;
  sent_wa: number;
  discarded: number;
  discards: unknown;
  notes: unknown;
}

// ===== Automações =====

export async function listarAutomacoes(db: Db, contaId: string): Promise<LinhaAutomacao[]> {
  return checar(await db.from('automations').select('*').eq('account_id', contaId).order('created_at')) as LinhaAutomacao[];
}

export async function automacaoDaConta(db: Db, contaId: string, id: string): Promise<LinhaAutomacao | null> {
  return checar(await db.from('automations').select('*').eq('account_id', contaId).eq('id', id).maybeSingle()) as LinhaAutomacao | null;
}

/** Automação (kind 'grupo') do grupo, se existir. */
export async function automacaoDoGrupo(db: Db, contaId: string, groupId: string): Promise<LinhaAutomacao | null> {
  const r = checar(await db.from('automations').select('*').eq('account_id', contaId).eq('kind', 'grupo').eq('group_id', groupId).limit(1)) as LinhaAutomacao[];
  return r[0] ?? null;
}

/** Ids dos grupos da automação, conferidos contra a conta (automation_groups não tem account_id). */
export async function idsGruposDaAutomacao(db: Db, contaId: string, automacaoId: string): Promise<string[]> {
  if (!(await automacaoDaConta(db, contaId, automacaoId))) return [];
  const ligacoes = checar(await db.from('automation_groups').select('group_id').eq('automation_id', automacaoId)) as { group_id: string }[];
  if (!ligacoes.length) return [];
  const grupos = checar(
    await db.from('dispatch_groups').select('id').eq('account_id', contaId).in('id', ligacoes.map((l) => l.group_id)),
  ) as { id: string }[];
  return grupos.map((g) => g.id);
}

async function trocarGrupos(db: Db, automacaoId: string, grupos: string[]): Promise<void> {
  checar(await db.from('automation_groups').delete().eq('automation_id', automacaoId));
  if (grupos.length) checar(await db.from('automation_groups').insert(grupos.map((g) => ({ automation_id: automacaoId, group_id: g }))));
}

type CamposAutomacao = Omit<DadosAutomacao, 'group_ids'> & { next_cycle_at: string | null };

export async function criarAutomacao(db: Db, contaId: string, d: CamposAutomacao, grupos: string[], agoraIso: string): Promise<LinhaAutomacao> {
  const r = await db
    .from('automations')
    .insert({ ...d, marketplace: null, account_id: contaId, state: {}, created_at: agoraIso, updated_at: agoraIso })
    .select('*')
    .single();
  const linha = checar(r) as LinhaAutomacao;
  try {
    await trocarGrupos(db, linha.id, grupos);
  } catch (e) {
    await db.from('automations').delete().eq('account_id', contaId).eq('id', linha.id);
    throw e;
  }
  return linha;
}

/** null = não existe nesta conta. */
export async function atualizarAutomacao(
  db: Db,
  contaId: string,
  id: string,
  campos: Partial<CamposAutomacao> & { paused_reason?: string | null; paused_at?: string | null },
  grupos: string[] | null,
  agoraIso: string,
): Promise<LinhaAutomacao | null> {
  const r = checar(await db.from('automations').update({ ...campos, updated_at: agoraIso }).eq('account_id', contaId).eq('id', id).select('*')) as LinhaAutomacao[];
  if (!r.length) return null;
  if (grupos) await trocarGrupos(db, id, grupos);
  return r[0]!;
}

export async function excluirAutomacao(db: Db, contaId: string, id: string): Promise<boolean> {
  if (!(await automacaoDaConta(db, contaId, id))) return false;
  checar(await db.from('automation_groups').delete().eq('automation_id', id));
  return (checar(await db.from('automations').delete().eq('account_id', contaId).eq('id', id).select('id')) as unknown[]).length > 0;
}

export async function salvarEstadoAutomacao(db: Db, contaId: string, id: string, state: EstadoAutomacao): Promise<void> {
  checar(await db.from('automations').update({ state }).eq('account_id', contaId).eq('id', id));
}

export async function gravarProximaRodada(db: Db, contaId: string, id: string, proximaIso: string | null): Promise<void> {
  checar(await db.from('automations').update({ next_cycle_at: proximaIso }).eq('account_id', contaId).eq('id', id));
}

/** Pausa automática (3 falhas seguidas no mesmo destino). Desliga o switch e guarda o motivo. */
export async function pausarAutomacao(db: Db, contaId: string, id: string, motivo: string, agoraIso: string): Promise<void> {
  checar(
    await db
      .from('automations')
      .update({ dispatch_enabled: false, paused_reason: motivo, paused_at: agoraIso, next_cycle_at: null, updated_at: agoraIso })
      .eq('account_id', contaId)
      .eq('id', id),
  );
}

export async function marcarUltimoDisparo(db: Db, contaId: string, id: string, agoraIso: string): Promise<void> {
  checar(await db.from('automations').update({ last_dispatch_at: agoraIso }).eq('account_id', contaId).eq('id', id));
}

// ===== Configurações (tetos e "Pausar todas") =====

export interface Configuracoes extends DadosConfigTetos {
  paused_all: boolean;
  paused_all_at: string | null;
}

export async function configuracoes(db: Db, contaId: string): Promise<Configuracoes> {
  const r = checar(await db.from('automation_settings').select('*').eq('account_id', contaId).maybeSingle()) as Partial<Configuracoes> | null;
  return { ...CONFIG_TETOS_PADRAO, paused_all: false, paused_all_at: null, ...(r ?? {}) } as Configuracoes;
}

export async function salvarConfiguracoes(db: Db, contaId: string, campos: Partial<Configuracoes>, agoraIso: string): Promise<void> {
  checar(await db.from('automation_settings').upsert({ account_id: contaId, ...campos, updated_at: agoraIso }, { onConflict: 'account_id' }));
}

// ===== Rodadas =====

/** Abre a rodada (trava: índice único parcial "uma rodando por automação"). null = já há uma rodando. */
export async function iniciarRodada(
  db: Db,
  contaId: string,
  automacaoId: string,
  d: { trigger: 'agenda' | 'manual'; programadaIso: string | null; agoraIso: string },
): Promise<string | null> {
  const r = await db
    .from('automation_runs')
    .insert({ account_id: contaId, automation_id: automacaoId, trigger: d.trigger, scheduled_for: d.programadaIso, started_at: d.agoraIso, status: 'rodando' })
    .select('id')
    .single();
  if (r.error?.code === UNICO_VIOLADO) return null;
  return (checar(r) as { id: string }).id;
}

export async function finalizarRodada(db: Db, contaId: string, runId: string, campos: Partial<LinhaRodada>): Promise<void> {
  checar(await db.from('automation_runs').update(campos).eq('account_id', contaId).eq('id', runId));
}

export async function rodadaDaConta(db: Db, contaId: string, runId: string): Promise<LinhaRodada | null> {
  return checar(await db.from('automation_runs').select('*').eq('account_id', contaId).eq('id', runId).maybeSingle()) as LinhaRodada | null;
}

/** Última rodada de cada automação da conta. */
export async function ultimasRodadas(db: Db, contaId: string, desdeIso: string): Promise<LinhaRodada[]> {
  return checar(
    await db.from('automation_runs').select('*').eq('account_id', contaId).gte('started_at', desdeIso).order('started_at', { ascending: false }).limit(500),
  ) as LinhaRodada[];
}

// ===== Itens reservados pela rodada =====

/**
 * Reserva itens do grupo para a rodada (status 'enviando' + run_id): primeiro os ids pedidos (frescos desta rodada),
 * depois os pendentes mais antigos. Item que outro pedido pegou antes não entra.
 * - `soAprovados` (grupo com "exigir aprovação"): só 'aprovado', de qualquer loja.
 * - `mlSoAprovado` (grupo com `ml_require_approval`, modo semi-automático do ML): o ML só sai 'aprovado'; as outras lojas
 *   saem 'pendente' ou 'aprovado'. Com false (modo automático) o ML 'pendente' também sai, INCLUSIVE o de catálogo (7A.7): o
 *   preço do catálogo é garantido no ENVIO (conferência na API, `conferirItemVelho`), não na reserva.
 */
/** Item reservado pela rodada, com o status que ele tinha antes (para devolver igual se não sair). */
export type Reservado = LinhaFila & { statusAntes: 'pendente' | 'aprovado' };

export async function reservarItens(
  db: Db,
  contaId: string,
  groupId: string,
  runId: string,
  d: {
    primeiro: string[];
    limite: number;
    soAprovados: boolean;
    mlSoAprovado: boolean;
    agoraIso: string;
    excluir?: string[];
    vagasMl?: number;
    /** Rateio do ML: recebe o estoque de ML elegível (sem ordem manual) e devolve quantos esta rodada usa. */
    cotaMl?: (estoque: number) => number;
  },
): Promise<Reservado[]> {
  const base = () => db.from('queue_items').select('*').eq('account_id', contaId).eq('group_id', groupId).is('run_id', null);
  // Consultas separadas (e não filtro em memória) para que dezenas de ML 'pendente' esperando aprovação não ocupem as 200 vagas
  // e escondam os 'aprovado' mais novos. Cada consulta roda duas vezes: pela idade e pela ordem manual (`position`, 5C), para
  // que um item movido para o topo entre mesmo no fundo de uma fila grande. `gte('position', 0)` exclui os sem posição.
  const buscar = async (filtro: (q: ReturnType<typeof base>) => ReturnType<typeof base>): Promise<LinhaFila[]> => {
    const [porIdade, porPosicao] = await Promise.all([
      filtro(base()).order('created_at').limit(200),
      filtro(base()).gte('position', 0).order('position').limit(200),
    ]);
    const vistos = new Set<string>();
    return [...(checar(porPosicao) as LinhaFila[]), ...(checar(porIdade) as LinhaFila[])].filter((l) => !vistos.has(l.id) && !!vistos.add(l.id));
  };
  const aprovados = (q: ReturnType<typeof base>) => q.in('status', ['aprovado']);
  const pendentesOutras = (q: ReturnType<typeof base>) => q.in('status', ['pendente']).neq('marketplace', 'mercadolivre');
  // Modo automático do ML: o 'pendente' sai sozinho, catálogo incluso (7A.7: a conferência do preço é no envio).
  const pendentesMl = (q: ReturnType<typeof base>) => q.in('status', ['pendente']).eq('marketplace', 'mercadolivre');
  let candidatos: LinhaFila[];
  if (d.soAprovados) {
    candidatos = await buscar(aprovados);
  } else if (d.mlSoAprovado) {
    candidatos = [...(await buscar(aprovados)), ...(await buscar(pendentesOutras))];
  } else {
    candidatos = [...(await buscar(aprovados)), ...(await buscar(pendentesOutras)), ...(await buscar(pendentesMl))];
  }
  // `excluir`: itens do Mercado Livre que ESTA rodada acabou de coletar. A coleta não envia nada: eles esperam a próxima rodada.
  const elegiveis = candidatos.filter((c) => !d.excluir?.includes(c.id));
  // Ordem (core, `ordenarFilaDeEnvio`, a mesma da Produção): 1º a ordem manual, 2º o que o dono APROVOU na mão (sem isso os
  // frescos de outras lojas ocupam todas as vagas e o aprovado nunca sai), 3º os frescos desta rodada, 4º o resto pela idade.
  const ordenada = ordenarFilaDeEnvio(elegiveis, d.primeiro);
  // Pelo menos 1 do ML por rodada quando a fila já tem ML elegível (sem coletar mais: a coleta do ML segue espaçada).
  // Rateio do ML (30/10): o estoque é dividido entre as rodadas até a próxima coleta, em vez de sair quase todo numa só.
  let racionada = ordenada;
  if (d.cotaMl) {
    const mlLivres = ordenada.filter((i) => i.marketplace === 'mercadolivre' && i.position == null);
    if (mlLivres.length) racionada = limitarMl(ordenada, d.cotaMl(mlLivres.length));
  }
  const ordem = d.vagasMl ? priorizarUmMl(racionada, d.vagasMl) : racionada;
  const reservados: Reservado[] = [];
  for (const c of ordem) {
    if (reservados.length >= d.limite) break;
    // Na hora de reservar vale a regra do item: se o dono desaprovou (aprovado → pendente) depois da consulta, não reserva.
    const soAprovado = soSaiAprovado({ require_approval: d.soAprovados, ml_require_approval: d.mlSoAprovado }, c);
    const permitidos = soAprovado ? ['aprovado'] : ['pendente', 'aprovado'];
    const r = checar(
      await db
        .from('queue_items')
        .update({ status: 'enviando', run_id: runId, sending_started_at: d.agoraIso, error: null })
        .eq('account_id', contaId)
        .eq('id', c.id)
        .in('status', permitidos)
        .is('run_id', null)
        .select('*'),
    ) as LinhaFila[];
    // `statusAntes`: para devolver o item ao MESMO status se ele não sair (um aprovado não pode voltar 'pendente').
    if (r.length) reservados.push({ ...r[0]!, statusAntes: c.status === 'aprovado' ? 'aprovado' : 'pendente' });
  }
  return reservados;
}

/**
 * Descarta (status 'pulado') os ANÚNCIOS ÚNICOS do Mercado Livre do grupo com mais de 24 h na fila, pendentes ou aprovados e ainda
 * fora de rodada. O preço do anúncio único não é rebuscado (a API oficial não lê anúncio de terceiro), então item velho pode sair
 * com desconto que já acabou. Catálogo fica de fora (7A.7): é conferido na API antes de cada envio. Devolve quantos descartou.
 */
export async function expirarMlVelhos(db: Db, contaId: string, groupId: string, agoraMs: number): Promise<number> {
  const corte = new Date(agoraMs - IDADE_MAX_ML_MS).toISOString();
  const candidatos = checar(
    await db
      .from('queue_items')
      .select('id, marketplace, created_at, ml_catalog, source, external_id, url')
      .eq('account_id', contaId)
      .eq('group_id', groupId)
      .eq('marketplace', 'mercadolivre')
      .in('status', ['pendente', 'aprovado'])
      .is('run_id', null)
      .lt('created_at', corte),
  ) as { id: string; marketplace: 'mercadolivre'; created_at: string; ml_catalog: boolean | null; source: string; external_id: string; url: string }[];
  // A regra de quem expira é do core (`mlExpirado`): catálogo do hub fica de fora, é conferido na API a cada envio (7A.7).
  const ids = candidatos.filter((c) => mlExpirado(c, agoraMs)).map((c) => c.id);
  if (!ids.length) return 0;
  const r = checar(
    await db
      .from('queue_items')
      .update({ status: 'pulado', error: MOTIVO_ML_EXPIRADO, sending_started_at: null })
      .eq('account_id', contaId)
      .eq('group_id', groupId)
      .in('id', ids)
      .in('status', ['pendente', 'aprovado'])
      .is('run_id', null)
      .select('id'),
  ) as unknown[];
  return r.length;
}

/** ML pendente/aprovado do grupo, livre e dentro da validade (catálogo sempre; anúncio único 24 h) — para a nota da rodada (`contarFilaMl`). */
export async function filaMlDoGrupo(db: Db, contaId: string, groupId: string, agoraMs: number): Promise<{ id: string; status: string; ml_catalog: boolean | null }[]> {
  const linhas = checar(
    await db
      .from('queue_items')
      .select('id, status, ml_catalog, created_at, source, external_id, url')
      .eq('account_id', contaId)
      .eq('group_id', groupId)
      .eq('marketplace', 'mercadolivre')
      .in('status', ['pendente', 'aprovado'])
      .is('run_id', null),
  ) as { id: string; status: string; ml_catalog: boolean | null; created_at: string; source: string; external_id: string; url: string }[];
  // O que já expirou (`mlExpirado`: anúncio único e catálogo da extensão com mais de 24 h) não conta; catálogo do hub conta sempre.
  return linhas.filter((l) => !mlExpirado({ ...l, marketplace: 'mercadolivre' }, agoraMs)).map(({ id, status, ml_catalog }) => ({ id, status, ml_catalog }));
}

/** Devolve o item à fila (não foi enviado nesta rodada: teto, parada, fim da janela). */
export async function liberarItem(db: Db, contaId: string, id: string, erro: string | null = null, voltarPara: 'pendente' | 'aprovado' = 'pendente'): Promise<void> {
  checar(
    await db.from('queue_items').update({ status: voltarPara, run_id: null, sending_started_at: null, error: erro }).eq('account_id', contaId).eq('id', id).eq('status', 'enviando'),
  );
}

/** Últimos status dos envios desta automação para um destino (mais recente primeiro). */
export async function ultimosStatusNoDestino(db: Db, contaId: string, automacaoId: string, destinoId: string, n: number): Promise<('enviado' | 'falhou')[]> {
  const r = checar(
    await db
      .from('dispatches')
      .select('status, created_at')
      .eq('account_id', contaId)
      .eq('automation_id', automacaoId)
      .eq('destination_id', destinoId)
      .order('created_at', { ascending: false })
      .limit(n),
  ) as { status: 'enviado' | 'falhou' }[];
  return r.map((l) => l.status);
}

// ===== Sistema (sem conta: agendador e boot) =====

/** Automações ligadas, de TODAS as contas (o tick decide o que fazer com cada uma). */
export async function automacoesAtivasDoSistema(db: Db): Promise<LinhaAutomacao[]> {
  return checar(await db.from('automations').select('*').eq('dispatch_enabled', true).limit(5000)) as LinhaAutomacao[];
}

/** Rodadas 'rodando' de todas as contas (no boot do worker, todas estão presas). */
export async function rodadasPresasDoSistema(db: Db): Promise<{ id: string; account_id: string }[]> {
  return checar(await db.from('automation_runs').select('id, account_id').eq('status', 'rodando').limit(1000)) as { id: string; account_id: string }[];
}

/** Contas com automação ligada que manda no WhatsApp (o monitor avisa se o WhatsApp cair). */
export async function contasQueEsperamWhatsapp(db: Db): Promise<string[]> {
  const r = checar(await db.from('automations').select('account_id').eq('dispatch_enabled', true).eq('send_whatsapp', true).limit(5000)) as { account_id: string }[];
  return [...new Set(r.map((l) => l.account_id))];
}

/** Itens que a rodada presa reservou (por conta, depois de achar a rodada). */
export async function itensDaRodada(db: Db, contaId: string, runId: string): Promise<{ id: string }[]> {
  return checar(await db.from('queue_items').select('id').eq('account_id', contaId).eq('run_id', runId).eq('status', 'enviando')) as { id: string }[];
}

export async function itemTeveEnvioNaRodada(db: Db, contaId: string, itemId: string, runId: string): Promise<boolean> {
  const r = checar(
    await db.from('dispatches').select('id').eq('account_id', contaId).eq('queue_item_id', itemId).eq('run_id', runId).eq('status', 'enviado').limit(1),
  ) as unknown[];
  return r.length > 0;
}
