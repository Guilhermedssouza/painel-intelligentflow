import { MAX_IMAGEM_BYTES } from '@intelligentflow/core';

const TIPOS_ACEITOS = ['image/png', 'image/jpeg', 'image/webp'];
const LADO_MAXIMO = 1600;
const QUALIDADES = [0.85, 0.75, 0.65, 0.5];

function paraBlob(canvas: HTMLCanvasElement, qualidade: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', qualidade));
}

/**
 * Prepara a imagem escolhida para o envio. Se já cabe em 1 MB, vai como está. Se passar (foto de celular, por exemplo),
 * reduz para no máximo 1600 px de lado e salva como JPEG, baixando a qualidade até caber. O worker confere tudo de novo.
 */
export async function prepararImagem(arquivo: File): Promise<{ ok: true; blob: Blob } | { ok: false; erro: string }> {
  if (!TIPOS_ACEITOS.includes(arquivo.type)) return { ok: false, erro: 'Escolha uma imagem PNG, JPG ou WebP.' };
  if (arquivo.size <= MAX_IMAGEM_BYTES) return { ok: true, blob: arquivo };
  try {
    const bitmap = await createImageBitmap(arquivo);
    const escala = Math.min(1, LADO_MAXIMO / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * escala));
    canvas.height = Math.max(1, Math.round(bitmap.height * escala));
    const ctx = canvas.getContext('2d');
    if (!ctx) return { ok: false, erro: 'Seu navegador não conseguiu reduzir a imagem. Escolha uma menor que 1 MB.' };
    ctx.fillStyle = '#FFFFFF'; // JPEG não tem transparência
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    for (const q of QUALIDADES) {
      const blob = await paraBlob(canvas, q);
      if (blob && blob.size <= MAX_IMAGEM_BYTES) return { ok: true, blob };
    }
    return { ok: false, erro: 'Não consegui reduzir essa imagem para 1 MB. Escolha uma menor.' };
  } catch {
    return { ok: false, erro: 'Não consegui ler essa imagem. Escolha outro arquivo PNG, JPG ou WebP.' };
  }
}
