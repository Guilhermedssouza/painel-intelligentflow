// Trava de infraestrutura de teste: erro engolido pelo try/catch de avisos ou do agendador faz o teste FALHAR.
//
// Por quê: o BancoFalso devolve 22P02 em `.eq('id' | 'account_id' | 'user_id', <não-uuid>)` e o try/catch por conta de
// avaliarAvisos (e o por automação do agendador) transforma isso em `log.erro` e segue. Um teste com id não-UUID passava
// sem avaliar o que dizia avaliar (descoberto em 01/12/2026 no corte B).
//
// Como: o setup (test/setup-guarda.ts, via vitest.config.ts) embrulha `log.erro` de src/log.ts. Toda mensagem que começa
// com `[avisos]` ou `[agendador]` é anotada; no fim do teste, qualquer mensagem NÃO declarada falha o teste. Quem espera
// o erro de propósito declara com `esperarErros(/trecho/)`; a declaração também falha se o erro não acontecer.

import { afterEach, beforeEach } from 'vitest';
import { log } from '../src/log';

const PREFIXOS = /^\[(avisos|agendador)\]/;

let vistos: string[] = [];
let esperados: RegExp[] = [];

/** Opt-in explícito: este teste espera que avisos/agendador loguem um erro que case com o padrão. Vale só para o teste corrente. */
export function esperarErros(...padroes: RegExp[]): void {
  esperados.push(...padroes);
}

/** Instala o embrulho e os hooks (chamado uma vez pelo setup). */
export function instalarGuardaDeErros(): void {
  const original = log.erro;
  log.erro = (...args: unknown[]) => {
    const texto = args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
    if (PREFIXOS.test(texto)) vistos.push(texto);
    return original(...args);
  };
  beforeEach(() => {
    vistos = [];
    esperados = [];
  });
  afterEach(() => {
    const inesperados = vistos.filter((m) => !esperados.some((p) => p.test(m)));
    const naoOcorridos = esperados.filter((p) => !vistos.some((m) => p.test(m)));
    const problemas: string[] = [];
    if (inesperados.length) {
      problemas.push(`erro(s) engolido(s) por avisos/agendador sem esperarErros():\n  - ${[...new Set(inesperados)].join('\n  - ')}\n(ids não-UUID dão 22P02 no BancoFalso; use UUID ou declare esperarErros(/…/))`);
    }
    if (naoOcorridos.length) problemas.push(`esperarErros() declarado mas o erro não ocorreu: ${naoOcorridos.join(', ')}`);
    if (problemas.length) throw new Error(problemas.join('\n'));
  });
}
