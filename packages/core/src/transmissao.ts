// Transmissão (docs/01-ESPECIFICACAO-TELAS.md §10): um aviso, recado ou cupom relâmpago para vários destinos de uma vez,
// agora ou agendado, para destinos do Telegram e grupos do WhatsApp. Regras puras: o worker valida de novo (é ele que
// vale) e o painel usa as mesmas funções para avisar rápido.

import { escaparHtml } from './formatacao';

/** Mensagem de texto do Telegram aceita até 4096 caracteres; sobra margem para o escape de HTML (& < >). */
export const LIMITE_TEXTO_TRANSMISSAO = 3500;
/** Intervalo entre um destino e o próximo, em segundos. */
export const INTERVALO_TRANSMISSAO = { min: 5, max: 300, padrao: 20 } as const;
/** Com algum grupo de WhatsApp na transmissão, o intervalo mínimo (e o padrão) sobe: rajada de mensagens arrisca o número. */
export const INTERVALO_MIN_WHATSAPP = 30;
/** Agendamento: pelo menos 1 minuto à frente e no máximo 30 dias. */
export const AGENDAMENTO_MIN_MS = 60_000;
export const AGENDAMENTO_MAX_MS = 30 * 24 * 60 * 60_000;

export type StatusTransmissao = 'rascunho' | 'agendada' | 'enviando' | 'concluida' | 'falhou' | 'cancelada';

export interface DadosTransmissao {
  text: string;
  /** Vazio = todos os destinos ativos (Telegram e WhatsApp) na hora do envio. */
  destination_ids: string[];
  scheduled_at: string | null;
  interval_seconds: number;
}

export interface ResultadoDestinoTransmissao {
  destination_id: string;
  nome: string;
  ok: boolean;
  erro?: string;
  em: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Valida o pedido do painel. `destinosTelegramAtivos` / `destinosWhatsappAtivos`: ids dos destinos ATIVOS da conta em
 * cada canal (o worker consulta; destino de outra conta nunca está aqui). `agoraMs`: relógio do servidor.
 */
export function validarTransmissao(
  entrada: unknown,
  ctx: { destinosTelegramAtivos: ReadonlySet<string>; destinosWhatsappAtivos?: ReadonlySet<string>; agoraMs: number },
): { ok: true; dados: DadosTransmissao } | { ok: false; erros: string[] } {
  const wa = ctx.destinosWhatsappAtivos ?? new Set<string>();
  const ativo = (id: string) => ctx.destinosTelegramAtivos.has(id) || wa.has(id);
  const e = (entrada && typeof entrada === 'object' ? entrada : {}) as Record<string, unknown>;
  const erros: string[] = [];

  const text = typeof e.text === 'string' ? e.text.replace(/\r\n?/g, '\n').trim() : '';
  if (!text) erros.push('Escreva a mensagem.');
  else if (text.length > LIMITE_TEXTO_TRANSMISSAO) erros.push(`A mensagem passa de ${LIMITE_TEXTO_TRANSMISSAO} caracteres (tem ${text.length}).`);

  let destination_ids: string[] = [];
  if (e.destination_ids !== undefined && e.destination_ids !== null) {
    if (!Array.isArray(e.destination_ids) || e.destination_ids.some((d) => typeof d !== 'string' || !UUID.test(d))) erros.push('Destino inválido.');
    else {
      destination_ids = [...new Set(e.destination_ids as string[])];
      if (destination_ids.some((d) => !ativo(d))) erros.push('Um dos destinos não existe ou está inativo. Atualize a lista e escolha de novo.');
    }
  }
  if (ctx.destinosTelegramAtivos.size === 0 && wa.size === 0) {
    erros.push('Nenhum destino ativo. Conecte o Telegram ou o WhatsApp em Canais e adicione um canal ou grupo.');
  }

  // Vai para algum grupo de WhatsApp? (lista vazia = todos, então basta a conta ter um ativo)
  const comWhatsapp = destination_ids.length === 0 ? wa.size > 0 : destination_ids.some((d) => wa.has(d));
  const minimo = comWhatsapp ? INTERVALO_MIN_WHATSAPP : INTERVALO_TRANSMISSAO.min;
  let interval_seconds: number = comWhatsapp ? Math.max(INTERVALO_TRANSMISSAO.padrao, INTERVALO_MIN_WHATSAPP) : INTERVALO_TRANSMISSAO.padrao;
  if (e.interval_seconds !== undefined && e.interval_seconds !== null) {
    const n = Number(e.interval_seconds);
    if (!Number.isInteger(n) || n < INTERVALO_TRANSMISSAO.min || n > INTERVALO_TRANSMISSAO.max) {
      erros.push(`Intervalo entre destinos: um número inteiro entre ${INTERVALO_TRANSMISSAO.min} e ${INTERVALO_TRANSMISSAO.max} segundos.`);
    } else if (n < minimo) {
      erros.push(`Com grupo de WhatsApp na transmissão, o intervalo mínimo é ${INTERVALO_MIN_WHATSAPP} segundos (protege o número).`);
    } else interval_seconds = n;
  }

  let scheduled_at: string | null = null;
  if (e.scheduled_at !== undefined && e.scheduled_at !== null && e.scheduled_at !== '') {
    const ms = typeof e.scheduled_at === 'string' ? Date.parse(e.scheduled_at) : NaN;
    if (!Number.isFinite(ms)) erros.push('Data do agendamento inválida.');
    else if (ms < ctx.agoraMs + AGENDAMENTO_MIN_MS) erros.push('Agende para pelo menos 1 minuto à frente (ou envie agora).');
    else if (ms > ctx.agoraMs + AGENDAMENTO_MAX_MS) erros.push('Agende para no máximo 30 dias à frente.');
    else scheduled_at = new Date(ms).toISOString();
  }

  if (erros.length) return { ok: false, erros };
  return { ok: true, dados: { text, destination_ids, scheduled_at, interval_seconds } };
}

/** Texto como sai no Telegram (parse_mode HTML): escapado, nunca interpretado como HTML. */
export function textoTransmissaoTelegram(text: string): string {
  return escaparHtml(text);
}

/** Texto como sai no WhatsApp: igual ao digitado (o WhatsApp já entende *negrito* e _itálico_; não há HTML). */
export function textoTransmissaoWhatsapp(text: string): string {
  return text;
}

/** Destinos que recebem: os escolhidos que continuam ativos, ou todos os ativos quando a lista é vazia. Ordem estável. */
export function destinosDaTransmissao<T extends { id: string }>(escolhidos: readonly string[], ativos: readonly T[]): T[] {
  if (escolhidos.length === 0) return [...ativos];
  const set = new Set(escolhidos);
  return ativos.filter((d) => set.has(d.id));
}

/** Status final: pelo menos um destino recebeu = concluída; nenhum = falhou. */
export function statusFinalTransmissao(resultados: readonly Pick<ResultadoDestinoTransmissao, 'ok'>[]): 'concluida' | 'falhou' {
  return resultados.some((r) => r.ok) ? 'concluida' : 'falhou';
}
