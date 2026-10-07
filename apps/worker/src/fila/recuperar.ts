// Item preso em 'enviando' (o worker caiu no meio do envio) vira 'falhou'. Roda ao subir o worker e a cada 5 minutos
// (cobre o caso de o worker ter reiniciado há menos de 10 minutos). Só mexe em quem está há mais de 10 minutos.

import type { Db } from '../db';
import { recuperarEnviandoPreso } from '../dbFila';
import { log } from '../log';

export const LIMITE_ENVIANDO_PRESO_MS = 10 * 60_000;
export const VARREDURA_MS = 5 * 60_000;

export async function recuperarEnviando(db: Db, agora: number): Promise<number> {
  const n = await recuperarEnviandoPreso(db, new Date(agora - LIMITE_ENVIANDO_PRESO_MS).toISOString());
  if (n > 0) log.aviso(`[envio] ${n} item(ns) preso(s) em 'enviando' marcado(s) como falhou`);
  return n;
}

/** Roda já e depois a cada 5 minutos. Falha de banco não derruba o worker. */
export function iniciarRecuperacao(db: Db, agora: () => number = Date.now): () => void {
  const rodar = () => recuperarEnviando(db, agora()).catch((e) => log.erro(`[envio] recuperação falhou: ${(e as Error).message}`));
  void rodar();
  const t = setInterval(rodar, VARREDURA_MS);
  t.unref();
  return () => clearInterval(t);
}
