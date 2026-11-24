// Agendador das automações. Independente de pg-boss (que só chama `tick` a cada minuto e executa as rodadas
// enfileiradas: ver ./fila.ts), para ser testável com relógio falso.
//
// tick (a cada minuto):
//   1. para cada automação ligada (de todas as contas): decidirTick (core) → agenda / roda / pula fora da janela.
//      A próxima rodada é gravada ANTES de rodar, a partir do horário programado (atraso não desloca a agenda).
//      "Pausar todas" ligado: não roda, só mantém a agenda andando.
//   3. teste diário da sessão do Mercado Livre (marketplaces/sessaoMl.ts): expirou → erro + aviso crítico.
//   4. regras de aviso novas (automacoes/avisos.ts): sem loja/grupo, rodada com erro, fila vazia, ML aprovado parado.
//   2. monitor do WhatsApp: conta com automação ligada que manda no WhatsApp e WhatsApp fora do ar →
//      aviso crítico (no máximo 1 minuto depois; a regra pede até 5). Voltou → resolve o aviso.
// recuperarRodadas (ao subir o worker): rodada 'rodando' ficou presa (o processo caiu) → 'interrompida' com motivo;
//   item que já saiu em algum destino nessa rodada → 'enviado'; o resto volta para a fila.

import { decidirTick, janelaAtual, proximaRodada, type ConfigAgenda } from '@intelligentflow/core';
import { abrirAlerta, resolverAlerta } from '../alertas';
import { motivoSemDisparo } from '../assinatura';
import { whatsappPorConta, type Db } from '../db';
import { avaliarAvisos } from './avisos';
import { finalizarItem } from '../dbFila';
import { grupoDaConta } from '../dbGrupos';
import { log } from '../log';
import { atrasoJitterMs, folgaAteFimDaHora } from './parametros';
import {
  automacoesAtivasDoSistema,
  configuracoes,
  contasQueEsperamWhatsapp,
  finalizarRodada,
  gravarProximaRodada,
  itemTeveEnvioNaRodada,
  itensDaRodada,
  liberarItem,
  rodadasPresasDoSistema,
  type LinhaAutomacao,
} from './db';

export interface PedidoRodada {
  contaId: string;
  automacaoId: string;
  /** Horário programado (ms) que venceu. */
  programada: number;
}

export interface DepsAgendador {
  db: Db;
  agora: () => number;
  /** Põe a rodada na fila (pg-boss) ou roda em segundo plano (modo sem DATABASE_URL). */
  enfileirarRodada: (p: PedidoRodada) => Promise<void>;
  /** Jitter no início das rodadas agendadas, em segundos (JITTER_MAX_SEGUNDOS). Ausente ou 0 = sem jitter. */
  jitterMaxSeg?: number;
  /** Teste diário das credenciais que expiram (Mercado Livre). Ausente = não testa. */
  testeDiario?: () => Promise<void>;
  /** Transmissões agendadas que venceram (enviadas em segundo plano, sem segurar o tick). Ausente = não verifica. */
  transmissoes?: () => Promise<unknown>;
  /** Convites automáticos na hora marcada (enviados em segundo plano). Ausente = não verifica. */
  convites?: () => Promise<unknown>;
  /** Monitoramento: foto do nº de participantes dos grupos (no máximo 1 por conta por hora). Ausente = não faz. */
  monitoramento?: () => Promise<unknown>;
  /** Devolução do plano pago depois do bônus (de hora em hora; a própria função decide se já é hora). Ausente = não faz. */
  bonus?: () => Promise<unknown>;
}

export const CODIGO_ALERTA_WA = 'wa_desconectado';

/** Agenda da automação: intervalo + janela; na de grupo, os horários do grupo (peak_hours) mandam quando marcados. */
export async function configDaAutomacao(db: Db, a: LinhaAutomacao): Promise<ConfigAgenda> {
  const base: ConfigAgenda = { intervaloMin: a.interval_min, janelaInicio: a.window_start, janelaFim: a.window_end };
  if (a.kind !== 'grupo' || !a.group_id) return base; // Mix segue o intervalo (os horários de cada grupo não valem no Mix)
  const g = await grupoDaConta(db, a.account_id, a.group_id);
  return { ...base, horasGrupo: g?.peak_hours ?? [] };
}

export async function tick(deps: DepsAgendador): Promise<{ enfileiradas: PedidoRodada[] }> {
  const agora = deps.agora();
  const enfileiradas: PedidoRodada[] = [];
  const pausadas = new Map<string, boolean>();
  const semDisparo = new Map<string, boolean>();
  const ligadas = await automacoesAtivasDoSistema(deps.db);
  for (const a of ligadas) {
    try {
      const config = await configDaAutomacao(deps.db, a);
      const proxima = a.next_cycle_at ? Date.parse(a.next_cycle_at) : null;
      const d = decidirTick(config, proxima, agora);
      if (d.acao === 'esperar') continue;
      // Jitter: a rodada vencida espera o atraso desta automação nesta hora. Nada é gravado enquanto espera (a agenda
      // fica como está e o próximo tick reavalia, com o mesmo atraso), então não há rodada duplicada nem perdida.
      // O atraso é limitado pelo fim da hora, pelo fim da janela e pela rodada seguinte: nunca empurra para fora delas.
      if (d.acao === 'rodar' && deps.jitterMaxSeg && deps.jitterMaxSeg > 0) {
        const fimJanela = janelaAtual(config, d.programada)?.fimMs;
        const limite = Math.min(
          folgaAteFimDaHora(d.programada),
          fimJanela === undefined ? Infinity : fimJanela - d.programada - 1,
          proximaRodada(config, d.programada) - d.programada - 1,
        );
        if (agora < d.programada + atrasoJitterMs(a.id, d.programada, deps.jitterMaxSeg, limite)) continue;
      }
      await gravarProximaRodada(deps.db, a.account_id, a.id, new Date(d.proxima).toISOString());
      if (d.acao !== 'rodar') continue;
      if (!pausadas.has(a.account_id)) pausadas.set(a.account_id, (await configuracoes(deps.db, a.account_id)).paused_all);
      if (pausadas.get(a.account_id)) continue;
      // Conta suspensa ou com a assinatura bloqueada: a agenda anda (como na pausa), mas nada é enfileirado.
      if (!semDisparo.has(a.account_id)) semDisparo.set(a.account_id, (await motivoSemDisparo(deps.db, a.account_id, agora)) !== null);
      if (semDisparo.get(a.account_id)) continue;
      const pedido = { contaId: a.account_id, automacaoId: a.id, programada: d.programada };
      await deps.enfileirarRodada(pedido);
      enfileiradas.push(pedido);
    } catch (e) {
      log.erro(`[agendador] automação ${a.id}: ${(e as Error).message}`);
    }
  }
  await avaliarAvisos(deps.db, ligadas, agora).catch((e) => log.erro(`[agendador] avisos: ${(e as Error).message}`));
  await monitorarWhatsapp(deps).catch((e) => log.erro(`[agendador] monitor do WhatsApp: ${(e as Error).message}`));
  await deps.testeDiario?.().catch((e) => log.erro(`[agendador] teste diário das credenciais: ${(e as Error).message}`));
  await deps.transmissoes?.().catch((e) => log.erro(`[agendador] transmissões agendadas: ${(e as Error).message}`));
  await deps.convites?.().catch((e) => log.erro(`[agendador] convites: ${(e as Error).message}`));
  await deps.monitoramento?.().catch((e) => log.erro(`[agendador] monitoramento: ${(e as Error).message}`));
  await deps.bonus?.().catch((e) => log.erro(`[agendador] devolução do plano depois do bônus: ${(e as Error).message}`));
  return { enfileiradas };
}

/** Aviso crítico quando o WhatsApp de uma conta que manda posts no WhatsApp está fora do ar; resolve quando volta. */
export async function monitorarWhatsapp(deps: Pick<DepsAgendador, 'db' | 'agora'>): Promise<void> {
  const iso = new Date(deps.agora()).toISOString();
  for (const contaId of await contasQueEsperamWhatsapp(deps.db)) {
    const wa = await whatsappPorConta(deps.db, contaId);
    if (wa?.status === 'conectado') {
      await resolverAlerta(deps.db, contaId, CODIGO_ALERTA_WA, iso);
      continue;
    }
    const criou = await abrirAlerta(
      deps.db,
      contaId,
      {
        level: 'critico',
        code: CODIGO_ALERTA_WA,
        message: 'WhatsApp desconectado: as automações com "Enviar no WhatsApp" estão postando só no Telegram. Reconecte o número em Canais.',
        action_label: 'Conectar WhatsApp',
        action_href: '/canais',
      },
      iso,
    );
    if (criou) log.aviso(`[agendador] WhatsApp desconectado: conta=${contaId} (aviso crítico aberto)`);
  }
}

/** Boot do worker: fecha rodadas presas e devolve os itens delas. */
export async function recuperarRodadas(db: Db, agora: number): Promise<number> {
  const iso = new Date(agora).toISOString();
  const presas = await rodadasPresasDoSistema(db);
  for (const r of presas) {
    for (const item of await itensDaRodada(db, r.account_id, r.id)) {
      if (await itemTeveEnvioNaRodada(db, r.account_id, item.id, r.id)) {
        await finalizarItem(db, r.account_id, item.id, { status: 'enviado', erro: 'rodada interrompida (reinício do worker) depois de enviar', agoraIso: iso });
      } else {
        await liberarItem(db, r.account_id, item.id, null);
      }
    }
    await finalizarRodada(db, r.account_id, r.id, { status: 'interrompida', reason: 'Rodada interrompida: o worker reiniciou no meio. O que não saiu voltou para a fila.', finished_at: iso });
  }
  if (presas.length) log.aviso(`[agendador] ${presas.length} rodada(s) presa(s) encerrada(s) no boot`);
  return presas.length;
}
