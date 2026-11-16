// Logger do worker com redação de segredos. Nunca logar corpo de requisição, URL assinada nem credencial.
// redigir() tira qualquer campo cujo nome lembre segredo (secret, app_secret, cookie, token, sign,
// authorization, app_key, app_id) e redigirTexto() limpa "chave=valor" dentro de mensagens e URLs.

import { REGEX_LICENCA_NO_TEXTO } from '@intelligentflow/core';

const CHAVE_SENSIVEL = /secret|cookie|token|^sign$|signature|authorization|app_?key|app_?id|senha|password|licen[cç]a|license/i;
const PADRAO_TEXTO =
  /\b(app_secret|secret|cookie|token|access_token|session|sign|signature|authorization|app_key|app_id|credential)(["']?\s*[=:]\s*["']?)([^&\s,"';]+)/gi;

export function redigirTexto(texto: string): string {
  // Licença de acesso (item 4a) em qualquer texto: nunca no log, mesmo que um erro a carregue sem querer.
  return texto.replace(PADRAO_TEXTO, (_m, chave: string, sep: string) => `${chave}${sep}[redigido]`).replace(REGEX_LICENCA_NO_TEXTO, '[licença]');
}

export function redigir(valor: unknown, profundidade = 0): unknown {
  if (profundidade > 6) return '[…]';
  if (typeof valor === 'string') return redigirTexto(valor);
  if (Array.isArray(valor)) return valor.map((v) => redigir(v, profundidade + 1));
  if (valor && typeof valor === 'object') {
    if (valor instanceof Error) return redigirTexto(`${valor.name}: ${valor.message}`);
    return Object.fromEntries(
      Object.entries(valor as Record<string, unknown>).map(([k, v]) => [k, CHAVE_SENSIVEL.test(k) ? '[redigido]' : redigir(v, profundidade + 1)]),
    );
  }
  return valor;
}

function linha(args: unknown[]): string {
  return args.map((a) => (typeof a === 'string' ? redigirTexto(a) : JSON.stringify(redigir(a)))).join(' ');
}

export const log = {
  info: (...args: unknown[]) => console.log(linha(args)),
  aviso: (...args: unknown[]) => console.warn(linha(args)),
  erro: (...args: unknown[]) => console.error(linha(args)),
};
