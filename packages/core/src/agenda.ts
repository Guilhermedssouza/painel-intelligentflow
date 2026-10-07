// Agenda das automações (Fase 4A): janela de horário em Brasília, horários das rodadas e próxima rodada.
//
// - Brasília = UTC−3 fixo (o Brasil não tem horário de verão desde 2019; mesmo critério de apps/worker/src/tempo.ts).
// - Janela [início, fim): início == fim = o dia todo; início > fim = vira o dia (ex.: 22:00–02:00).
// - Rodadas ANCORADAS no início da janela: 08:00, 08:00 + intervalo, … enquanto estiver dentro da janela.
//   Atraso não desloca as próximas: a próxima rodada é sempre o próximo horário PROGRAMADO depois de agora.
// - Horários do grupo (peak_hours): marcados, eles VIRAM os horários das rodadas (início de cada hora marcada que cai
//   dentro da janela) e o intervalo é ignorado. Nenhuma hora marcada dentro da janela → volta para o intervalo
//   (nunca zero rodadas), e a tela avisa.

export const MINUTOS_DIA = 1440;
const MS_MIN = 60_000;
const MS_DIA = MINUTOS_DIA * MS_MIN;
/** Brasília em relação ao UTC, em minutos. */
export const FUSO_BRASILIA_MIN = -180;

/** Intervalos oferecidos (mínimo 15 min — decisão do dono, 07/10/2026). */
export const INTERVALOS_RODADA_MIN = [15, 20, 30, 45, 60, 120, 180, 240, 300] as const;

export interface ConfigAgenda {
  intervaloMin: number;
  /** 'HH:MM' ou 'HH:MM:SS' (coluna time do Postgres). */
  janelaInicio: string;
  janelaFim: string;
  /** peak_hours do grupo (0–23). Vazio/ausente = segue o intervalo. */
  horasGrupo?: readonly number[];
}

export function minutosDe(hora: string): number {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(hora.trim());
  if (!m) throw new Error(`horário inválido: ${hora}`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59 || (h === 24 && min > 0)) throw new Error(`horário inválido: ${hora}`);
  return (h * 60 + min) % MINUTOS_DIA;
}

/** Meia-noite (Brasília) do dia de `ms`, em ms UTC. */
export function meiaNoiteBrasilia(ms: number): number {
  const local = ms + FUSO_BRASILIA_MIN * MS_MIN;
  return Math.floor(local / MS_DIA) * MS_DIA - FUSO_BRASILIA_MIN * MS_MIN;
}

/** Minuto do dia em Brasília (0–1439). */
export function minutoBrasilia(ms: number): number {
  return Math.floor((ms - meiaNoiteBrasilia(ms)) / MS_MIN);
}

/** Duração da janela em minutos (1–1440). */
export function duracaoJanela(c: Pick<ConfigAgenda, 'janelaInicio' | 'janelaFim'>): number {
  const ini = minutosDe(c.janelaInicio);
  const fim = minutosDe(c.janelaFim);
  const d = (fim - ini + MINUTOS_DIA) % MINUTOS_DIA;
  return d === 0 ? MINUTOS_DIA : d;
}

/** A janela que contém `ms` (início e fim em ms), ou null se `ms` está fora. */
export function janelaAtual(c: Pick<ConfigAgenda, 'janelaInicio' | 'janelaFim'>, ms: number): { inicioMs: number; fimMs: number } | null {
  const ini = minutosDe(c.janelaInicio);
  const dur = duracaoJanela(c);
  // A janela que pode conter `ms` começou hoje ou ontem (Brasília).
  for (const dia of [meiaNoiteBrasilia(ms), meiaNoiteBrasilia(ms) - MS_DIA]) {
    const inicioMs = dia + ini * MS_MIN;
    const fimMs = inicioMs + dur * MS_MIN;
    if (ms >= inicioMs && ms < fimMs) return { inicioMs, fimMs };
  }
  return null;
}

export const dentroDaJanela = (c: Pick<ConfigAgenda, 'janelaInicio' | 'janelaFim'>, ms: number) => janelaAtual(c, ms) !== null;

/** Horas do grupo que caem dentro da janela (em ordem a partir do início da janela). */
export function horasDoGrupoNaJanela(c: ConfigAgenda): number[] {
  const ini = minutosDe(c.janelaInicio);
  const dur = duracaoJanela(c);
  const horas = [...new Set((c.horasGrupo ?? []).filter((h) => Number.isInteger(h) && h >= 0 && h <= 23))];
  return horas
    .map((h) => ({ h, deslocamento: (h * 60 - ini + MINUTOS_DIA) % MINUTOS_DIA }))
    .filter((x) => x.deslocamento < dur)
    .sort((a, b) => a.deslocamento - b.deslocamento)
    .map((x) => x.h);
}

export type ModoAgenda =
  | { modo: 'intervalo'; horasForaDaJanela: boolean }
  | { modo: 'horas'; horas: number[] };

/** Horas marcadas que caem na janela mandam; senão vale o intervalo (com aviso se havia horas marcadas). */
export function modoAgenda(c: ConfigAgenda): ModoAgenda {
  const marcadas = (c.horasGrupo ?? []).length > 0;
  const horas = horasDoGrupoNaJanela(c);
  if (horas.length) return { modo: 'horas', horas };
  return { modo: 'intervalo', horasForaDaJanela: marcadas };
}

/** Deslocamentos (minutos desde o início da janela) dos horários de rodada de UMA janela. */
export function horariosDaJanela(c: ConfigAgenda): number[] {
  const m = modoAgenda(c);
  const ini = minutosDe(c.janelaInicio);
  if (m.modo === 'horas') return m.horas.map((h) => (h * 60 - ini + MINUTOS_DIA) % MINUTOS_DIA);
  if (!Number.isInteger(c.intervaloMin) || c.intervaloMin < 15) throw new Error('intervalo mínimo é 15 minutos');
  const dur = duracaoJanela(c);
  const lista: number[] = [];
  for (let d = 0; d < dur; d += c.intervaloMin) lista.push(d);
  return lista;
}

/** Próximo horário PROGRAMADO estritamente depois de `depoisDeMs` (ms UTC). */
export function proximaRodada(c: ConfigAgenda, depoisDeMs: number): number {
  const ini = minutosDe(c.janelaInicio);
  const deslocamentos = horariosDaJanela(c);
  const hoje = meiaNoiteBrasilia(depoisDeMs);
  let melhor = Infinity;
  for (const dia of [hoje - MS_DIA, hoje, hoje + MS_DIA, hoje + 2 * MS_DIA]) {
    for (const d of deslocamentos) {
      const t = dia + (ini + d) * MS_MIN;
      if (t > depoisDeMs && t < melhor) melhor = t;
    }
  }
  return melhor;
}

/** "08h", "14h30" (Brasília). */
export function rotuloHora(ms: number): string {
  const m = minutoBrasilia(ms);
  const h = Math.floor(m / 60);
  const min = m % 60;
  return `${String(h).padStart(2, '0')}h${min ? String(min).padStart(2, '0') : ''}`;
}

/** Prévia "Próximas rodadas: 08h, 11h, 14h…" a partir de `agoraMs`. */
export function proximasRodadas(c: ConfigAgenda, agoraMs: number, quantas = 5): number[] {
  const lista: number[] = [];
  let t = agoraMs;
  for (let i = 0; i < quantas; i++) {
    t = proximaRodada(c, t);
    lista.push(t);
  }
  return lista;
}

export function previaRodadas(c: ConfigAgenda, agoraMs: number, quantas = 5): string {
  return `Próximas rodadas: ${proximasRodadas(c, agoraMs, quantas).map(rotuloHora).join(', ')}…`;
}

export type DecisaoTick =
  | { acao: 'agendar'; proxima: number }
  | { acao: 'rodar'; programada: number; proxima: number }
  | { acao: 'pular'; motivo: 'fora_da_janela'; proxima: number }
  | { acao: 'esperar' };

/**
 * O que o tick (a cada minuto) faz com uma automação ativa:
 * - sem próxima rodada gravada → só agenda (a primeira é o próximo horário programado);
 * - próxima rodada vencida e agora dentro da janela → roda UMA vez (mesmo atrasada) e a próxima é o próximo
 *   horário programado depois de agora (atraso não desloca a agenda; rodadas perdidas não acumulam);
 * - vencida mas fora da janela (worker parado até depois do fim) → pula e reagenda.
 */
export function decidirTick(c: ConfigAgenda, proximaGravada: number | null, agoraMs: number): DecisaoTick {
  if (proximaGravada === null || !Number.isFinite(proximaGravada)) return { acao: 'agendar', proxima: proximaRodada(c, agoraMs - 1) };
  if (proximaGravada > agoraMs) return { acao: 'esperar' };
  const proxima = proximaRodada(c, agoraMs);
  if (!dentroDaJanela(c, agoraMs)) return { acao: 'pular', motivo: 'fora_da_janela', proxima };
  return { acao: 'rodar', programada: proximaGravada, proxima };
}
