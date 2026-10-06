const FUSO = 'America/Sao_Paulo';

/** Data (AAAA-MM-DD) no fuso de Brasília. */
export function diaBrasilia(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Início do dia em Brasília, como ISO. O Brasil não tem horário de verão desde 2019 (UTC−3 fixo). */
export function inicioDoDiaBrasilia(diasAtras = 0): string {
  const d = new Date(Date.now() - diasAtras * 86_400_000);
  return new Date(`${diaBrasilia(d)}T00:00:00-03:00`).toISOString();
}

export function horaBrasilia(d: Date = new Date()): number {
  return Number(new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, hour: '2-digit', hour12: false }).format(d));
}

export function saudacao(d: Date = new Date()): string {
  const h = horaBrasilia(d);
  if (h >= 5 && h < 12) return 'Bom dia';
  if (h >= 12 && h < 18) return 'Boa tarde';
  return 'Boa noite';
}

export function formatarDataHora(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));
}

export function formatarData(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, dateStyle: 'long' }).format(new Date(iso));
}
