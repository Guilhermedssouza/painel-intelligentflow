// Conversões de valores vindos das APIs das lojas. Sem float: preço errado em post público custa a credibilidade do grupo.

/**
 * Preço decimal com ponto (formato das APIs: "149.9", "0.99", "1234.5", 149.9) → centavos (14990, 99, 123450).
 * Feito com texto, não com multiplicação de float. Mais de 2 casas decimais: arredonda meio para cima.
 * Qualquer outra coisa (vírgula, "R$", vazio, zero, negativo) → undefined.
 */
export function centavosDeDecimal(valor: unknown): number | undefined {
  if (typeof valor === 'number') {
    if (!Number.isFinite(valor) || valor <= 0) return undefined;
    valor = String(valor);
  }
  if (typeof valor !== 'string') return undefined;
  const m = /^(\d+)(?:\.(\d+))?$/.exec(valor.trim());
  if (!m) return undefined;
  const inteiro = Number(m[1]);
  const dec = (m[2] ?? '').padEnd(3, '0');
  let centavos = inteiro * 100 + Number(dec.slice(0, 2));
  if (Number(dec[2]) >= 5) centavos += 1;
  return Number.isSafeInteger(centavos) && centavos > 0 ? centavos : undefined;
}

/** "92.1%" / "92.1" / 92.1 → número; inválido → undefined. */
export function numero(valor: unknown): number | undefined {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : undefined;
  if (typeof valor !== 'string') return undefined;
  const s = valor.replace('%', '').trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) return undefined;
  return Number(s);
}

export function texto(valor: unknown): string | undefined {
  if (typeof valor === 'number') return String(valor);
  if (typeof valor !== 'string') return undefined;
  const s = valor.trim();
  return s ? s : undefined;
}

/** Só aceita https (link e imagem que vão para post público). */
export function urlHttps(valor: unknown): string | undefined {
  const s = texto(valor);
  if (!s) return undefined;
  const u = s.startsWith('//') ? `https:${s}` : s;
  try {
    return new URL(u).protocol === 'https:' ? u : undefined;
  } catch {
    return undefined;
  }
}
