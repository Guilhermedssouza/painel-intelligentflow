// Títulos parecidos: o mesmo produto vendido por lojas diferentes (ou relistado com outro id) não pode sair duas vezes
// no mesmo destino. Puro e determinístico: normaliza (sem acento, sem caixa), tira palavras vazias e compara tokens.
//
// Regra (testada em packages/core/test/similaridade.test.ts):
// 1. Tokens "de modelo" (têm dígito: i12, 520bt, 2m, 128gb) que só um lado tem E só o outro lado tem → produtos
//    diferentes ("iPhone 13" × "iPhone 14", "Cabo 1m" × "Cabo 2m", "i12" × "i15").
// 2. Senão: Jaccard dos tokens ≥ 0,7, ou o título menor (≥ 4 tokens) ≥ 85% contido no maior.
// Errar para "diferente" (post repetido) é menos grave que sumir com produto bom; por isso o limiar é alto.

import { normalizarTexto, singular } from './formatacao';

/** Palavras que não identificam produto (artigos, preposições e o vocabulário de marketing dos títulos). */
const VAZIAS = new Set([
  'a', 'o', 'as', 'os', 'um', 'uma', 'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'com', 'para', 'pra', 'por', 'no', 'na',
  'nos', 'nas', 'ao', 'the', 'and', 'for', 'with', 'of',
  'novo', 'nova', 'original', 'oferta', 'promocao', 'envio', 'imediato', 'pronta', 'entrega', 'frete', 'gratis',
  'lancamento', 'premium', 'top', 'qualidade', 'alta', 'kit', 'unidade', 'unidades', 'pecas', 'peca', 'cor', 'cores',
  'brasil', 'br', 'loja', 'oficial',
]);

export interface TokensTitulo {
  todos: Set<string>;
  modelo: Set<string>;
}

/** Tokens comparáveis do título (normalizados, no singular, sem palavras vazias). */
export function tokensDoTitulo(titulo: string): TokensTitulo {
  const todos = new Set<string>();
  const modelo = new Set<string>();
  for (const bruto of normalizarTexto(titulo).split(' ')) {
    if (!bruto || VAZIAS.has(bruto)) continue;
    const t = singular(bruto);
    if (VAZIAS.has(t)) continue;
    todos.add(t);
    if (/\d/.test(t)) modelo.add(t);
  }
  return { todos, modelo };
}

export const LIMIAR_JACCARD = 0.7;
export const LIMIAR_CONTIDO = 0.85;
export const MIN_TOKENS_CONTIDO = 4;

const aceitaTokens = (t: string | TokensTitulo): TokensTitulo => (typeof t === 'string' ? tokensDoTitulo(t) : t);

/** Mesmo produto? (títulos ou tokens já calculados). */
export function titulosParecidos(a: string | TokensTitulo, b: string | TokensTitulo): boolean {
  const ta = aceitaTokens(a);
  const tb = aceitaTokens(b);
  if (!ta.todos.size || !tb.todos.size) return false;

  // 1. Cada lado tem um "modelo" que o outro não tem → produtos diferentes.
  const soA = [...ta.modelo].some((m) => !tb.modelo.has(m));
  const soB = [...tb.modelo].some((m) => !ta.modelo.has(m));
  if (soA && soB) return false;

  // 2. Jaccard ou contido.
  let comuns = 0;
  for (const t of ta.todos) if (tb.todos.has(t)) comuns++;
  const uniao = ta.todos.size + tb.todos.size - comuns;
  if (comuns / uniao >= LIMIAR_JACCARD) return true;
  const menor = Math.min(ta.todos.size, tb.todos.size);
  return menor >= MIN_TOKENS_CONTIDO && comuns / menor >= LIMIAR_CONTIDO;
}
