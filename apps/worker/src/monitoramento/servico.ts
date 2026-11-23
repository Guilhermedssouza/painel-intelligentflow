// Monitoramento de membros dos grupos de WhatsApp.
// - Webhook `group-participants.update` → uma linha em group_member_events por participante (com hash, nunca o número).
// - Tick do agendador (de hora em hora por conta): foto do nº de participantes de cada grupo ativo (destinations.participants
//   e group_daily_stats do dia), e garante que a instância conectada assina o evento (instâncias conectadas ANTES desta
//   versão não recebiam: a Evolution só troca a lista de eventos no /webhook/set).
// - Resumo para a tela: core/resumoMonitoramento.

import { createHmac } from 'node:crypto';
import { PERIODOS_MONITORAMENTO, resumoMonitoramento, type EventoMembro, type EventoParticipantes, type FotoParticipantes, type ResumoMonitoramento } from '@intelligentflow/core';
import { checar, whatsappPorConta, type CanalWhatsapp, type Db } from '../db';
import { log } from '../log';
import type { ApiEvolution } from '../whatsapp/evolution';
import { webhookDaContaWa } from '../whatsapp/webhook';

/**
 * Hash da identidade do participante, por conta (HMAC-SHA256 com a chave do worker; 32 hex). Serve só para casar a
 * entrada com a saída da mesma pessoa (retenção). Sem a chave, não dá para voltar ao número nem testar números.
 */
export function hashMembro(chave: Buffer, contaId: string, identidade: string): string {
  return createHmac('sha256', chave).update(`membro\0${contaId}\0${identidade}`).digest('hex').slice(0, 32);
}

/** Log do FORMATO dos primeiros eventos (para conferir ao vivo; sem números). */
let formatosLogados = 0;
export function logarFormatoParticipantes(contaId: string, data: unknown): void {
  if (formatosLogados >= 20) return;
  formatosLogados++;
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const p = Array.isArray(d.participants) ? d.participants : [];
  const forma = p.length === 0 ? 'vazio' : typeof p[0] === 'string' ? `texto(${String(p[0]).split('@')[1] ?? '?'})` : `objeto(${Object.keys(p[0] as object).sort().join(',')})`;
  const dados = Array.isArray(d.participantsData) && d.participantsData[0] && typeof d.participantsData[0] === 'object' ? Object.keys(d.participantsData[0] as object).sort().join(',') : 'não';
  log.info(
    `[monitoramento] evento conta=${contaId} chaves=${Object.keys(d).sort().join(',')} action=${String(d.action)} participantes=${p.length} forma=${forma} participantsData=${dados} autor=${typeof d.author === 'string' ? (d.author.split('@')[1] ?? '?') : 'não'}`,
  );
}

/** Grava o evento. Grupo que não é destino da conta → ignora. O próprio número do bot não conta. */
export async function registrarParticipantes(
  deps: { db: Db; chave: Buffer; agora: () => number },
  contaId: string,
  canal: CanalWhatsapp,
  ev: EventoParticipantes,
): Promise<number> {
  const destino = checar(
    await deps.db.from('destinations').select('id').eq('account_id', contaId).eq('channel', 'whatsapp').eq('external_id', ev.grupoJid).maybeSingle(),
  ) as { id: string } | null;
  if (!destino) return 0;
  const bot = canal.telefone ? canal.telefone.replace(/\D/g, '') : null;
  const at = new Date(deps.agora()).toISOString();
  const linhas = ev.participantes
    .filter((id) => id !== bot)
    .map((id) => ({ account_id: contaId, destination_id: destino.id, action: ev.acao, participant_hash: hashMembro(deps.chave, contaId, id), at }));
  if (!linhas.length) return 0;
  checar(await deps.db.from('group_member_events').insert(linhas));
  return linhas.length;
}

// ---------------------------------------------------------------- foto de hora em hora

export interface DepsMonitoramento {
  db: Db;
  evolution?: ApiEvolution;
  chave: Buffer;
  /** Base do webhook na rede interna (http://if-worker:3000). */
  urlWebhook?: string;
  agora: () => number;
}

const diaBrt = (ms: number) => new Date(ms - 3 * 3_600_000).toISOString().slice(0, 10);

/** Tick: no máximo uma foto por conta por hora (estado em memória: reiniciar o worker só antecipa uma foto). */
export function criarMonitoramento(deps: DepsMonitoramento) {
  const ultimaHora = new Map<string, number>();
  const webhookOk = new Set<string>();

  async function fotografarConta(contaId: string): Promise<void> {
    const canal = await whatsappPorConta(deps.db, contaId);
    if (!canal || canal.status !== 'conectado' || !deps.evolution) return;
    if (!webhookOk.has(contaId) && deps.urlWebhook) {
      try {
        await deps.evolution.configurarWebhook(canal.instancia, await webhookDaContaWa({ db: deps.db, chave: deps.chave, urlWebhook: deps.urlWebhook }, contaId, canal));
        webhookOk.add(contaId);
      } catch (e) {
        log.erro(`[monitoramento] conta=${contaId}: não consegui atualizar o webhook: ${(e as Error).message}`);
      }
    }
    const grupos = checar(
      await deps.db.from('destinations').select('id, external_id').eq('account_id', contaId).eq('channel', 'whatsapp').eq('active', true).limit(200),
    ) as { id: string; external_id: string }[];
    const agora = deps.agora();
    for (const g of grupos) {
      try {
        const info = await deps.evolution.infoGrupo(canal.instancia, g.external_id);
        if (!info) continue;
        checar(await deps.db.from('destinations').update({ participants: info.participantes }).eq('account_id', contaId).eq('id', g.id));
        checar(
          await deps.db
            .from('group_daily_stats')
            .upsert({ destination_id: g.id, day: diaBrt(agora), participants: info.participantes }, { onConflict: 'destination_id,day' }),
        );
      } catch (e) {
        log.erro(`[monitoramento] conta=${contaId} grupo=${g.id}: ${(e as Error).message}`);
      }
    }
  }

  return {
    async tick(): Promise<number> {
      if (!deps.evolution) return 0;
      const hora = Math.floor(deps.agora() / 3_600_000);
      const contas = checar(await deps.db.from('channel_whatsapp').select('account_id').eq('status', 'conectado').limit(500)) as { account_id: string }[];
      let feitas = 0;
      for (const { account_id } of contas) {
        if (ultimaHora.get(account_id) === hora) continue;
        ultimaHora.set(account_id, hora);
        await fotografarConta(account_id).catch((e) => log.erro(`[monitoramento] conta=${account_id}: ${(e as Error).message}`));
        feitas++;
      }
      return feitas;
    },
  };
}

// ---------------------------------------------------------------- resumo (tela)

export interface GrupoMonitorado {
  id: string;
  name: string | null;
  participants: number | null;
  active: boolean;
}

/** Janela de eventos lida: cobre o período e a retenção D30 (entradas de até 60 dias). */
const DIAS_EVENTOS = 61;
const MAX_EVENTOS = 20_000;

export async function gruposMonitorados(db: Db, contaId: string): Promise<GrupoMonitorado[]> {
  return checar(
    await db.from('destinations').select('id, name, participants, active').eq('account_id', contaId).eq('channel', 'whatsapp').order('name').limit(200),
  ) as GrupoMonitorado[];
}

export type ResumoComAviso = ResumoMonitoramento & { eventosTruncados: boolean };

/**
 * Resumo de TODOS os períodos da tela (7 e 30 dias) com UMA leitura de eventos e UMA de fotos, feitas em paralelo.
 * Os dois períodos usam a mesma janela de eventos (a de 61 dias, por causa da retenção D30), então ler duas vezes
 * seria gastar banda do Supabase à toa. A tela troca de período sem voltar ao servidor.
 */
export async function resumosDoGrupo(db: Db, contaId: string, grupo: GrupoMonitorado, agora: number): Promise<Record<number, ResumoComAviso>> {
  const maior = Math.max(...PERIODOS_MONITORAMENTO);
  const desde = new Date(agora - Math.max(maior, DIAS_EVENTOS) * 86_400_000).toISOString();
  const [rEventos, rFotos] = await Promise.all([
    db
      .from('group_member_events')
      .select('action, participant_hash, at')
      .eq('account_id', contaId)
      .eq('destination_id', grupo.id)
      .gte('at', desde)
      .order('at', { ascending: false })
      .limit(MAX_EVENTOS),
    db
      .from('group_daily_stats')
      .select('day, participants')
      .eq('destination_id', grupo.id)
      .gte('day', diaBrt(agora - (maior + 120) * 86_400_000))
      .order('day')
      .limit(400),
  ]);
  const eventos = checar(rEventos) as EventoMembro[];
  const fotos = checar(rFotos) as FotoParticipantes[];
  const truncado = eventos.length >= MAX_EVENTOS;
  const out: Record<number, ResumoComAviso> = {};
  for (const dias of PERIODOS_MONITORAMENTO) {
    out[dias] = { ...resumoMonitoramento({ eventos, fotos, participantesAtual: grupo.participants ?? null, agoraMs: agora, dias }), eventosTruncados: truncado };
  }
  return out;
}

export async function resumoDoGrupo(db: Db, contaId: string, grupo: GrupoMonitorado, dias: number, agora: number): Promise<ResumoComAviso> {
  const todos = await resumosDoGrupo(db, contaId, grupo, agora);
  return todos[dias] ?? todos[PERIODOS_MONITORAMENTO[0]]!;
}
