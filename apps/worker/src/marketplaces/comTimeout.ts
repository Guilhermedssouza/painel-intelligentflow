// Prazo por chamada de marketplace DENTRO DA RODADA (Fase 4B).
//
// O HTTP dos adaptadores já tem 15 s por tentativa (http.ts), mas a rodada precisa de um prazo próprio: um adaptador
// cuja promessa nunca resolve (fetch que ignora o sinal, SDK sem timeout, bug) prendia a rodada até o EXPIRA_RODADA_S
// (4 h) e, pelo índice único, bloqueava todas as rodadas seguintes da automação.
//
// Valor: 35 s = 2 tentativas de 15 s do http.ts + folga. Menor que isso cortaria a nova tentativa que o adaptador faz
// de propósito. A promessa pendurada não é cancelada (a interface não tem sinal), mas a rodada deixa de esperar por ela.

import { ErroMarketplace, type MarketplaceAdapter } from './tipos';

export const TIMEOUT_CHAMADA_RODADA_MS = 35_000;

/** A loja não respondeu dentro do prazo da rodada. É ErroMarketplace temporário: não marca a credencial como ERRO. */
export class ErroTempoEsgotado extends ErroMarketplace {
  constructor(loja: string, readonly ms: number) {
    super(`A ${loja} não respondeu a tempo (${Math.round(ms / 1000)} s). A rodada seguiu com as outras lojas.`, 'temporario', 'timeout_rodada');
    this.name = 'ErroTempoEsgotado';
  }
}

export async function comPrazo<T>(loja: string, ms: number, chamada: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<never>((_, rejeitar) => {
    timer = setTimeout(() => rejeitar(new ErroTempoEsgotado(loja, ms)), ms);
  });
  try {
    return await Promise.race([chamada(), prazo]);
  } finally {
    clearTimeout(timer);
  }
}

/** Mesmo adaptador, com prazo em cada chamada que fala com a loja. */
export function comTimeout<C>(a: MarketplaceAdapter<C>, ms: number, nomeLoja: string): MarketplaceAdapter<C> {
  const envolvido: MarketplaceAdapter<C> = {
    ...a,
    search: (c, b) => comPrazo(nomeLoja, ms, () => a.search(c, b)),
    affiliateLink: (c, o) => comPrazo(nomeLoja, ms, () => a.affiliateLink(c, o)),
  };
  if (a.linksCurtos) envolvido.linksCurtos = (c, o) => comPrazo(nomeLoja, ms, () => a.linksCurtos!(c, o));
  if (a.buscarPorId) envolvido.buscarPorId = (c, id) => comPrazo(nomeLoja, ms, () => a.buscarPorId!(c, id));
  return envolvido;
}
