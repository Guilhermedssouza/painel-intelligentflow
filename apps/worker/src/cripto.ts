// Criptografia das credenciais (CLAUDE.md, regra 3): AES-256-GCM com a chave CREDENTIALS_KEY.
// Grava iv + tag + ciphertext em colunas separadas (ex.: channel_telegram.token_iv/token_tag/token_ciphertext).
//
// "contexto" vira AAD (dado autenticado, não cifrado): amarra o segredo à conta e ao uso.
// Um ciphertext copiado para a linha de outra conta não decifra.

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export interface Cifrado {
  iv: Buffer;
  tag: Buffer;
  ciphertext: Buffer;
}

/** Lê CREDENTIALS_KEY (base64 de 32 bytes). Gere com: openssl rand -base64 32 */
export function lerChave(base64: string | undefined): Buffer {
  if (!base64) throw new Error('CREDENTIALS_KEY não definida');
  const chave = Buffer.from(base64, 'base64');
  if (chave.length !== 32) throw new Error(`CREDENTIALS_KEY precisa ter 32 bytes em base64 (tem ${chave.length})`);
  return chave;
}

export function cifrar(texto: string, chave: Buffer, contexto: string): Cifrado {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', chave, iv);
  c.setAAD(Buffer.from(contexto, 'utf8'));
  const ciphertext = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
  return { iv, tag: c.getAuthTag(), ciphertext };
}

/** Lança erro se a chave, o contexto ou qualquer byte estiver errado (GCM autentica tudo). */
export function decifrar(d: Cifrado, chave: Buffer, contexto: string): string {
  const dc = createDecipheriv('aes-256-gcm', chave, d.iv);
  dc.setAAD(Buffer.from(contexto, 'utf8'));
  dc.setAuthTag(d.tag);
  return Buffer.concat([dc.update(d.ciphertext), dc.final()]).toString('utf8');
}

// bytea pelo PostgREST: escreve e lê como texto hex "\x0a1b...".
export const paraBytea = (b: Buffer): string => `\\x${b.toString('hex')}`;
export function deBytea(v: unknown): Buffer {
  if (typeof v !== 'string' || !v.startsWith('\\x')) throw new Error('valor bytea inválido');
  return Buffer.from(v.slice(2), 'hex');
}
