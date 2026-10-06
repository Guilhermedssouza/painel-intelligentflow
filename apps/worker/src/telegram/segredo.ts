// Segredo do webhook (header X-Telegram-Bot-Api-Secret-Token), um por conta.
// O banco guarda só o SHA-256 do segredo: quem lê a tabela não consegue forjar updates.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** 64 caracteres [0-9a-f]: dentro do que o Telegram aceita (1–256, A-Z a-z 0-9 _ -). */
export function gerarSegredo(): string {
  return randomBytes(32).toString('hex');
}

export function hashSegredo(segredo: string): string {
  return createHash('sha256').update(segredo, 'utf8').digest('hex');
}

/** Compara em tempo constante. Sem header, ou sem segredo gravado → recusa. */
export function segredoConfere(header: string | undefined | null, hashGuardado: string | null | undefined): boolean {
  if (!header || !hashGuardado) return false;
  const a = Buffer.from(hashSegredo(header), 'hex');
  const b = Buffer.from(hashGuardado, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
