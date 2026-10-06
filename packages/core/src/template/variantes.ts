// Variantes separadas por "---" e sorteio determinístico por semente.

/** Separa o template nas variantes (linha contendo só "---"). Variantes vazias são ignoradas. */
export function separarVariantes(template: string): string[] {
  return template
    .replace(/\r\n?/g, '\n')
    .split(/^[ \t]*---[ \t]*$/m)
    .map((v) => v.replace(/^\n+|\n+$/g, ''))
    .filter((v) => v.trim() !== '');
}

/** Hash FNV-1a de 32 bits. */
function hash32(texto: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: espalha o hash para a escolha não depender só dos últimos caracteres da semente. */
function aleatorio(semente: number): number {
  let t = (semente + 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Índice da variante para uma semente (ex.: id do item da fila).
 * Mesma semente → mesma variante, no preview e no envio.
 */
export function escolherVariante(total: number, semente: string): number {
  if (total <= 1) return 0;
  return Math.floor(aleatorio(hash32(semente)) * total);
}
