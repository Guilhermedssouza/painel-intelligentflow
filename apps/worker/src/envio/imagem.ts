// Baixa a imagem do produto para mandá-la ao Telegram como upload (o Telegram recusa algumas URLs de CDN).
// A URL vem da API da loja, mas o worker roda perto da Evolution e do Postgres: só https, só nome de domínio
// com ponto (nunca IP nem "localhost" nem nome interno do Docker como "evolution"), sem redirecionar,
// no máximo 10 MB (limite de foto do Telegram), e só se a resposta for imagem.

import type { ImagemBaixada } from '../telegram/api';

export const LIMITE_IMAGEM_BYTES = 10 * 1024 * 1024;

export class ErroImagem extends Error {}

export type BaixarImagem = (url: string) => Promise<ImagemBaixada>;

const IP_V4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** Só domínio público por nome. Recusa IP (v4/v6), localhost, nomes sem ponto e sufixos internos. */
export function urlDeImagemSegura(entrada: string): URL | null {
  let u: URL;
  try {
    u = new URL(entrada);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  if (u.port && u.port !== '443') return null;
  const h = u.hostname.toLowerCase();
  if (!h.includes('.') || h.startsWith('[') || IP_V4.test(h)) return null;
  if (h === 'localhost' || /\.(local|localhost|internal|lan|home|corp)$/.test(h)) return null;
  return u;
}

const EXTENSAO: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

export function criarBaixarImagem(fetchFn: typeof fetch = fetch): BaixarImagem {
  return async (url) => {
    const u = urlDeImagemSegura(url);
    if (!u) throw new ErroImagem('endereço da imagem não permitido');
    let r: Response;
    try {
      r = await fetchFn(u, { redirect: 'error', signal: AbortSignal.timeout(15_000), headers: { accept: 'image/*' } });
    } catch {
      throw new ErroImagem('não consegui baixar a imagem');
    }
    if (!r.ok) throw new ErroImagem(`a loja respondeu HTTP ${r.status} para a imagem`);
    const tipo = (r.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    if (!EXTENSAO[tipo]) throw new ErroImagem('o endereço da imagem não devolveu uma imagem');
    const declarado = Number(r.headers.get('content-length') ?? 0);
    if (declarado > LIMITE_IMAGEM_BYTES) throw new ErroImagem('imagem grande demais (mais de 10 MB)');
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (bytes.length === 0) throw new ErroImagem('imagem vazia');
    if (bytes.length > LIMITE_IMAGEM_BYTES) throw new ErroImagem('imagem grande demais (mais de 10 MB)');
    return { bytes, tipo, nome: `oferta.${EXTENSAO[tipo]}` };
  };
}
