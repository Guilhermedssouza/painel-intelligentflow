// Parâmetros de ambiente do agendador e a conta do jitter (funções puras, testadas em test/parametros.test.ts).
//
// - RODADAS_SIMULTANEAS: quantas rodadas rodam ao mesmo tempo neste processo (padrão 4, inteiro de 1 a 32).
// - JITTER_MAX_SEGUNDOS: atraso aleatório (estável) no início de cada rodada agendada (padrão 120, inteiro de 0 a 600; 0 desliga).
// Valor inválido, vazio ou fora da faixa → padrão + aviso (nunca derruba o worker).

import { createHash } from 'node:crypto';

export const RODADAS_SIMULTANEAS_PADRAO = 4;
export const RODADAS_SIMULTANEAS_MIN = 1;
export const RODADAS_SIMULTANEAS_MAX = 32;
export const JITTER_MAX_SEGUNDOS_PADRAO = 120;
export const JITTER_MAX_SEGUNDOS_MIN = 0;
export const JITTER_MAX_SEGUNDOS_MAX = 600;

type Avisar = (mensagem: string) => void;

/** Inteiro decimal em [min, max]; senão o padrão e um aviso. Variável ausente (undefined) usa o padrão em silêncio. */
export function lerInteiroNaFaixa(nome: string, valor: string | undefined, padrao: number, min: number, max: number, avisar: Avisar): number {
  if (valor === undefined) return padrao;
  const texto = valor.trim();
  if (!/^\d+$/.test(texto)) {
    avisar(`${nome}="${texto.slice(0, 40)}" inválida (use um inteiro de ${min} a ${max}): usando o padrão ${padrao}.`);
    return padrao;
  }
  const n = Number(texto);
  if (n < min || n > max) {
    avisar(`${nome}=${texto.slice(0, 40)} fora da faixa (${min} a ${max}): usando o padrão ${padrao}.`);
    return padrao;
  }
  return n;
}

export function lerRodadasSimultaneas(env: NodeJS.ProcessEnv, avisar: Avisar): number {
  return lerInteiroNaFaixa('RODADAS_SIMULTANEAS', env.RODADAS_SIMULTANEAS, RODADAS_SIMULTANEAS_PADRAO, RODADAS_SIMULTANEAS_MIN, RODADAS_SIMULTANEAS_MAX, avisar);
}

export function lerJitterMaxSegundos(env: NodeJS.ProcessEnv, avisar: Avisar): number {
  return lerInteiroNaFaixa('JITTER_MAX_SEGUNDOS', env.JITTER_MAX_SEGUNDOS, JITTER_MAX_SEGUNDOS_PADRAO, JITTER_MAX_SEGUNDOS_MIN, JITTER_MAX_SEGUNDOS_MAX, avisar);
}

const MS_HORA = 3_600_000;

/**
 * Atraso do jitter (ms) de uma automação para o horário programado `programada`.
 * Estável: depende só do id da automação e da hora cheia (UTC) da rodada, então todo tick (e toda nova tentativa)
 * calcula o mesmo valor. O atraso nunca passa de `maxSeg`, nem de `limiteMs` (folga até o fim da hora, da janela
 * ou da rodada seguinte, calculada pelo chamador): jamais empurra a rodada para fora da hora dela.
 */
export function atrasoJitterMs(automacaoId: string, programada: number, maxSeg: number, limiteMs: number = Infinity): number {
  if (!(maxSeg > 0)) return 0;
  const hora = Math.floor(programada / MS_HORA);
  const teto = Math.min(maxSeg * 1000, Math.max(0, limiteMs));
  if (teto <= 0) return 0;
  const h = createHash('sha256').update(`${automacaoId}|${hora}`).digest().readUInt32BE(0);
  return Math.floor((h / 0x1_0000_0000) * teto);
}

/** Folga (ms, exclusiva) entre `programada` e o fim da hora cheia dela. */
export function folgaAteFimDaHora(programada: number): number {
  return (Math.floor(programada / MS_HORA) + 1) * MS_HORA - programada - 1;
}
