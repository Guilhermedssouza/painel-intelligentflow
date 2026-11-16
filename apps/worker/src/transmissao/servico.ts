// Transmissão: envia um texto para os destinos da conta (Telegram e grupos do WhatsApp), um de cada vez, com intervalo
// entre eles.
// "Enviar agora" roda em segundo plano a partir da rota; a agendada é pega pelo tick do agendador (uma vez só: a troca
// de status agendada → enviando é condicional, então dois ticks nunca enviam a mesma transmissão).

import { motivoSemDisparo } from '../assinatura';
import {
  destinosDaTransmissao,
  statusFinalTransmissao,
  textoTransmissaoTelegram,
  textoTransmissaoWhatsapp,
  type ResultadoDestinoTransmissao,
} from '@intelligentflow/core';
import { decifrar } from '../cripto';
import { canalTelegram, checar, whatsappPorConta, type Db, type Destino } from '../db';
import { log } from '../log';
import { ErroEvolution, traduzirErroEvolution, type ApiEvolution } from '../whatsapp/evolution';
import type { ChamarTelegram } from '../telegram/api';
import { enviarParaDestino } from '../telegram/envio';
import { contextoToken } from '../telegram/rotas';

export interface DepsTransmissao {
  db: Db;
  chave: Buffer;
  chamarTelegram: ChamarTelegram;
  /** undefined = WhatsApp não configurado no worker: grupos do WhatsApp falham com o motivo. */
  evolution?: ApiEvolution;
  agora: () => number;
  /** Espera entre um destino e o próximo (o teste troca por uma que só registra). */
  esperar: (ms: number) => Promise<void>;
  /** Onde a tarefa em segundo plano é registrada (o teste espera por ela). */
  segundoPlano?: (p: Promise<unknown>) => void;
}

export interface LinhaTransmissao {
  id: string;
  account_id: string;
  text: string;
  destination_ids: string[] | null;
  scheduled_at: string | null;
  interval_seconds: number;
  status: string;
}

const COLUNAS = 'id, account_id, text, destination_ids, scheduled_at, interval_seconds, status';

/** Destinos ATIVOS da conta que recebem transmissão: primeiro os do Telegram, depois os grupos do WhatsApp (por nome). */
export async function destinosAtivosTransmissao(db: Db, contaId: string): Promise<Destino[]> {
  const r = await db
    .from('destinations')
    .select('id, channel, external_id, name, active')
    .eq('account_id', contaId)
    .in('channel', ['telegram', 'whatsapp'])
    .eq('active', true)
    .order('name');
  const todos = checar(r) as Destino[];
  return [...todos.filter((d) => d.channel === 'telegram'), ...todos.filter((d) => d.channel === 'whatsapp')];
}

/**
 * Troca o status de `de` para 'enviando' só se ainda estiver em `de` (quem chegar primeiro leva). Devolve a linha
 * reivindicada ou null.
 */
export async function reivindicar(db: Db, contaId: string, id: string, de: 'agendada'): Promise<LinhaTransmissao | null> {
  const r = await db.from('broadcasts').update({ status: 'enviando' }).eq('account_id', contaId).eq('id', id).eq('status', de).select(COLUNAS);
  const linhas = checar(r) as LinhaTransmissao[];
  return linhas[0] ?? null;
}

async function gravar(db: Db, contaId: string, id: string, campos: Record<string, unknown>): Promise<void> {
  checar(await db.from('broadcasts').update(campos).eq('account_id', contaId).eq('id', id));
}

/** Envia uma transmissão que JÁ está em 'enviando'. Grava o resultado de cada destino conforme avança. Nunca lança. */
export async function executarTransmissao(deps: DepsTransmissao, t: LinhaTransmissao): Promise<void> {
  const contaId = t.account_id;
  const resultados: ResultadoDestinoTransmissao[] = [];
  const agoraIso = () => new Date(deps.agora()).toISOString();
  try {
    const destinos = destinosDaTransmissao(t.destination_ids ?? [], await destinosAtivosTransmissao(deps.db, contaId));
    if (destinos.length === 0) {
      await gravar(deps.db, contaId, t.id, {
        status: 'falhou',
        results: [{ destination_id: '', nome: '', ok: false, erro: 'Nenhum dos destinos escolhidos está ativo.', em: agoraIso() }],
        sent_at: agoraIso(),
      });
      return;
    }
    // Credenciais só do canal que vai ser usado. Canal desconectado: os destinos dele falham com o motivo; os outros saem.
    let token: string | null = null;
    if (destinos.some((d) => d.channel === 'telegram')) {
      const canal = await canalTelegram(deps.db, contaId);
      token = canal?.token ? decifrar(canal.token, deps.chave, contextoToken(contaId)) : null;
    }
    let instancia: string | null = null;
    let motivoWa = 'O WhatsApp não está configurado no servidor.';
    if (destinos.some((d) => d.channel === 'whatsapp') && deps.evolution) {
      const wa = await whatsappPorConta(deps.db, contaId);
      if (wa && wa.status === 'conectado') instancia = wa.instancia;
      else motivoWa = 'O WhatsApp está desconectado. Conecte em Canais.';
    }
    const textoTg = textoTransmissaoTelegram(t.text);
    const textoWa = textoTransmissaoWhatsapp(t.text);

    for (const [i, d] of destinos.entries()) {
      if (i > 0) await deps.esperar(t.interval_seconds * 1000);
      const nome = d.name ?? d.external_id;
      let r: ResultadoDestinoTransmissao;
      try {
        if (d.channel === 'whatsapp') {
          if (!instancia || !deps.evolution) r = { destination_id: d.id, nome, ok: false, erro: motivoWa, em: agoraIso() };
          else {
            await deps.evolution.enviarTexto(instancia, d.external_id, textoWa, { previa: true });
            r = { destination_id: d.id, nome, ok: true, em: agoraIso() };
          }
        } else if (!token) {
          r = { destination_id: d.id, nome, ok: false, erro: 'O bot do Telegram não está conectado.', em: agoraIso() };
        } else {
          const env = await enviarParaDestino({ db: deps.db, chamar: deps.chamarTelegram, contaId, token }, d, { texto: textoTg });
          r = env.ok ? { destination_id: d.id, nome, ok: true, em: agoraIso() } : { destination_id: d.id, nome, ok: false, erro: env.erro, em: agoraIso() };
        }
      } catch (e) {
        if (e instanceof ErroEvolution) r = { destination_id: d.id, nome, ok: false, erro: traduzirErroEvolution(e), em: agoraIso() };
        else {
          r = { destination_id: d.id, nome, ok: false, erro: 'Erro inesperado ao enviar (veja os logs do worker).', em: agoraIso() };
          log.erro(`[transmissao] conta=${contaId} transmissao=${t.id} destino=${d.id}: ${(e as Error).name}: ${(e as Error).message}`);
        }
      }
      resultados.push(r);
      await gravar(deps.db, contaId, t.id, { results: resultados }).catch(() => undefined);
    }
    await gravar(deps.db, contaId, t.id, { status: statusFinalTransmissao(resultados), results: resultados, sent_at: agoraIso() });
  } catch (e) {
    log.erro(`[transmissao] conta=${contaId} transmissao=${t.id} falhou: ${(e as Error).name}: ${(e as Error).message}`);
    await gravar(deps.db, contaId, t.id, { status: statusFinalTransmissao(resultados), results: resultados, sent_at: agoraIso() }).catch(() => undefined);
  }
}

/** Tick do agendador: pega as agendadas vencidas (todas as contas), reivindica cada uma e envia em segundo plano. */
const POR_TICK = 20;
const LEITURA_VENCIDAS = 200;

export async function iniciarTransmissoesVencidas(deps: DepsTransmissao): Promise<number> {
  const agoraIso = new Date(deps.agora()).toISOString();
  // Lê mais de 20: transmissão de conta suspensa/bloqueada fica 'agendada' e não pode ocupar a fila das outras contas.
  const r = await deps.db.from('broadcasts').select('id, account_id').eq('status', 'agendada').lte('scheduled_at', agoraIso).order('scheduled_at').limit(LEITURA_VENCIDAS);
  const vencidas = checar(r) as { id: string; account_id: string }[];
  let iniciadas = 0;
  const liberada = new Map<string, boolean>();
  for (const v of vencidas) {
    if (iniciadas >= POR_TICK) break;
    // Conta suspensa ou com a assinatura vencida há mais de 7 dias: a transmissão continua agendada, nada sai.
    if (!liberada.has(v.account_id)) liberada.set(v.account_id, (await motivoSemDisparo(deps.db, v.account_id, deps.agora())) === null);
    if (!liberada.get(v.account_id)) continue;
    const t = await reivindicar(deps.db, v.account_id, v.id, 'agendada').catch(() => null);
    if (!t) continue;
    iniciadas++;
    (deps.segundoPlano ?? ((p) => void p))(executarTransmissao(deps, t));
  }
  return iniciadas;
}

/** Boot do worker: transmissão que ficou em 'enviando' (o worker reiniciou no meio) é fechada com o que já saiu (nenhum = falhou). */
export async function recuperarTransmissoes(db: Db, agora: number): Promise<number> {
  const r = await db.from('broadcasts').select('id, account_id, results').eq('status', 'enviando');
  const presas = checar(r) as { id: string; account_id: string; results: ResultadoDestinoTransmissao[] | null }[];
  for (const p of presas) {
    const feitos = Array.isArray(p.results) ? p.results : [];
    await gravar(db, p.account_id, p.id, { status: statusFinalTransmissao(feitos), sent_at: new Date(agora).toISOString() }).catch(() => undefined);
  }
  return presas.length;
}
