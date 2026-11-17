// Licenças de acesso (item 4a). Funções puras: nada aqui toca em rede, banco ou relógio.
// O HMAC (que precisa da chave do ambiente) fica no worker; aqui só o formato, a geração a partir de bytes sorteados
// pelo chamador e a normalização do que o cliente digita.

/** 31 símbolos: 23 letras e os dígitos 2–9. Fora `0 O 1 I L`, que se confundem ao ler ou digitar. */
export const ALFABETO_LICENCA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CARACTERES_LICENCA = 20;
export const GRUPOS_LICENCA = 4;
export const PREFIXO_LICENCA = 'IF';

/** Entropia da licença em bits. O mínimo exigido é 80 (docs/03-FASES.md, item 4a). */
export const LICENCA_BITS = CARACTERES_LICENCA * Math.log2(ALFABETO_LICENCA.length);

/** Maior múltiplo de 31 abaixo de 256: byte ≥ 248 é descartado, senão os primeiros símbolos saíam mais que os outros. */
const LIMITE_BYTE = 256 - (256 % ALFABETO_LICENCA.length);

/** Rodadas de sorteio antes de desistir (uma fonte de bytes travada em 255 nunca terminaria). */
const MAX_RODADAS = 64;

/**
 * Licença nova no formato `IF-XXXXX-XXXXX-XXXXX-XXXXX`. `sortear(n)` devolve n bytes aleatórios de verdade
 * (no worker: `crypto.randomBytes`). Amostragem por rejeição: sem viés.
 */
export function gerarLicenca(sortear: (n: number) => Uint8Array): string {
  let letras = '';
  for (let rodada = 0; rodada < MAX_RODADAS && letras.length < CARACTERES_LICENCA; rodada++) {
    for (const b of sortear(32)) {
      if (b >= LIMITE_BYTE) continue;
      letras += ALFABETO_LICENCA[b % ALFABETO_LICENCA.length];
      if (letras.length === CARACTERES_LICENCA) break;
    }
  }
  if (letras.length < CARACTERES_LICENCA) throw new Error('A fonte de bytes aleatórios não rendeu o suficiente.');
  const tam = CARACTERES_LICENCA / GRUPOS_LICENCA;
  const grupos = Array.from({ length: GRUPOS_LICENCA }, (_, i) => letras.slice(i * tam, (i + 1) * tam));
  return [PREFIXO_LICENCA, ...grupos].join('-');
}

const SEPARADORES = /[\s\-‐-―−_]/g;
const MAX_ENTRADA = 64;

/** O que o cliente digitou → forma canônica `IF-XXXXX-…`, ou `null` se não for uma licença possível. */
export function normalizarLicenca(entrada: unknown): string | null {
  if (typeof entrada !== 'string' || entrada.length === 0 || entrada.length > MAX_ENTRADA) return null;
  const limpo = entrada.replace(SEPARADORES, '').toUpperCase();
  if (!limpo.startsWith(PREFIXO_LICENCA)) return null;
  const corpo = limpo.slice(PREFIXO_LICENCA.length);
  if (corpo.length !== CARACTERES_LICENCA) return null;
  for (const ch of corpo) if (!ALFABETO_LICENCA.includes(ch)) return null;
  const tam = CARACTERES_LICENCA / GRUPOS_LICENCA;
  return [PREFIXO_LICENCA, ...Array.from({ length: GRUPOS_LICENCA }, (_, i) => corpo.slice(i * tam, (i + 1) * tam))].join('-');
}

/** Para a segunda barreira do log: acha uma licença escrita em qualquer texto. */
export const REGEX_LICENCA_NO_TEXTO = new RegExp(`\\b${PREFIXO_LICENCA}(?:-[${ALFABETO_LICENCA}]{5}){4}\\b`, 'gi');

const MAX_TEXTO_COLADO = 2000;

/**
 * Cliente cola a mensagem inteira do WhatsApp ("Sua licença IntelligentFlow: IF-…") em vez de só o código.
 * Acha a primeira licença no texto e devolve na forma canônica; sem licença no texto, `null`. Texto enorme é ignorado.
 */
export function extrairLicenca(texto: unknown): string | null {
  if (typeof texto !== 'string' || texto.length === 0 || texto.length > MAX_TEXTO_COLADO) return null;
  // Regex nova a cada chamada: a constante exportada tem a flag g e guarda estado entre usos.
  const achada = new RegExp(REGEX_LICENCA_NO_TEXTO.source, 'i').exec(texto);
  return achada ? normalizarLicenca(achada[0]) : null;
}
