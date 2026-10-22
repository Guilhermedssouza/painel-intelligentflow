// Dia em Brasília (UTC−3 fixo: o Brasil não tem horário de verão desde 2019). Mesmo critério do painel (apps/web/src/lib/datas.ts).

const FUSO = 'America/Sao_Paulo';

export function diaBrasilia(ms: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}

/** Início do dia (00:00 em Brasília) como ISO. */
export function inicioDoDiaBrasilia(ms: number): string {
  return new Date(`${diaBrasilia(ms)}T00:00:00-03:00`).toISOString();
}

/** Data e hora em Brasília para textos curtos (ex.: "23/10 08:30"). */
export function formatarHoraBrasilia(ms: number): string {
  const f = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));
  return f.replace(',', '');
}
