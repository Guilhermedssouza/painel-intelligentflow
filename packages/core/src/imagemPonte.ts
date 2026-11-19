// Imagem da Página Ponte enviada pelo painel (Fase 9B.2). Funções puras: reconhecem o tipo REAL do arquivo pelos
// primeiros bytes (a extensão e o Content-Type que o navegador manda não valem nada) e montam/leem o caminho no Storage.
// SVG fica de fora de propósito: pode carregar script.

export const BUCKET_IMAGENS_PONTE = 'bridge-images';
export const MAX_IMAGEM_BYTES = 1024 * 1024;
export const MAX_IMAGENS_POR_CONTA = 30;

export type TipoImagem = 'image/png' | 'image/jpeg' | 'image/webp';
export type ExtensaoImagem = 'png' | 'jpg' | 'webp';

export interface ImagemReconhecida {
  tipo: TipoImagem;
  ext: ExtensaoImagem;
}

type Resultado<T> = { ok: true; valor: T } | { ok: false; erro: string };

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];

const comeca = (b: Uint8Array, assinatura: number[], desde = 0) => b.length >= desde + assinatura.length && assinatura.every((v, i) => b[desde + i] === v);

/** PNG, JPEG ou WebP pelos bytes iniciais; qualquer outra coisa (inclusive SVG, GIF, HTML) é null. */
export function tipoDaImagem(bytes: Uint8Array): ImagemReconhecida | null {
  if (comeca(bytes, PNG)) return { tipo: 'image/png', ext: 'png' };
  if (comeca(bytes, JPEG)) return { tipo: 'image/jpeg', ext: 'jpg' };
  // WebP: "RIFF" + 4 bytes de tamanho + "WEBP"
  if (comeca(bytes, [0x52, 0x49, 0x46, 0x46]) && comeca(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return { tipo: 'image/webp', ext: 'webp' };
  return null;
}

export function validarEnvioImagem(bytes: Uint8Array): Resultado<ImagemReconhecida> {
  if (bytes.length === 0) return { ok: false, erro: 'O arquivo está vazio.' };
  if (bytes.length > MAX_IMAGEM_BYTES) {
    return { ok: false, erro: `A imagem pode ter até ${MAX_IMAGEM_BYTES / 1024 / 1024} MB. Reduza o tamanho e envie de novo.` };
  }
  const t = tipoDaImagem(bytes);
  if (!t) return { ok: false, erro: 'Envie uma imagem PNG, JPG ou WebP.' };
  return { ok: true, valor: t };
}

const RE_UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const RE_CAMINHO = new RegExp(`^(${RE_UUID})/(${RE_UUID})\\.(png|jpg|webp)$`);

/** `<conta>/<id>.<ext>` dentro do bucket. Cada conta só escreve na própria pasta. */
export function caminhoImagemPonte(contaId: string, idArquivo: string, ext: ExtensaoImagem): string {
  return `${contaId}/${idArquivo}.${ext}`;
}

/**
 * Devolve o caminho no bucket SE a URL for uma imagem pública deste projeto E estiver na pasta da conta; senão null.
 * Serve para apagar a imagem antiga sem nunca tocar em arquivo de outra conta nem em link colado de fora.
 */
export function caminhoDaUrlDaConta(url: string | null | undefined, supabaseUrl: string, contaId: string): string | null {
  if (!url) return null;
  try {
    const base = new URL(supabaseUrl);
    const u = new URL(url);
    if (u.origin !== base.origin || u.search || u.hash) return null;
    const prefixo = `/storage/v1/object/public/${BUCKET_IMAGENS_PONTE}/`;
    if (!u.pathname.startsWith(prefixo)) return null;
    const caminho = u.pathname.slice(prefixo.length);
    const m = RE_CAMINHO.exec(caminho);
    return m && m[1] === contaId.toLowerCase() ? caminho : null;
  } catch {
    return null;
  }
}
