// Interface única dos adaptadores de marketplace (docs/02-ARQUITETURA.md, "Adaptadores de marketplace").
// Regra: adaptador nunca derruba o worker. Erro esperado vira ErroMarketplace com mensagem em português.

import type { Marketplace, Offer } from '@intelligentflow/core';

/**
 * credencial: a loja recusou a credencial (assinatura, chave inexistente, sem permissão) → card vira ERRO.
 * temporario: rede, timeout, 5xx, limite de chamadas → não marca ERRO (tente de novo depois).
 */
export type TipoFalha = 'credencial' | 'temporario';

export type ResultadoTeste = { ok: true; mensagem: string } | { ok: false; tipo: TipoFalha; mensagem: string };

export class ErroMarketplace extends Error {
  constructor(
    readonly mensagem: string,
    readonly tipo: TipoFalha,
    /** Código cru da loja, para o log (nunca contém segredo). */
    readonly codigo?: string,
  ) {
    super(mensagem);
    this.name = 'ErroMarketplace';
  }
}

export interface Busca {
  keyword: string;
  limite: number;
  pagina?: number;
}

/** Campos digitados no modal, já sem espaços nas pontas. */
export type Campos = Record<string, string>;

export type FetchFn = typeof fetch;

export interface MarketplaceAdapter<C = Campos> {
  id: Marketplace;
  status: 'estavel' | 'fragil' | 'experimental';
  /** Confere formato dos campos (sem rede). Devolve a credencial tipada ou a mensagem do erro. */
  validar(campos: Campos): { ok: true; credencial: C } | { ok: false; erro: string };
  testCredentials(c: C): Promise<ResultadoTeste>;
  /** Ofertas normalizadas, já com affiliateUrl. Oferta sem link de afiliado, sem imagem ou sem preço em BRL é descartada. */
  search(c: C, busca: Busca): Promise<Offer[]>;
  affiliateLink(c: C, offer: Offer): Promise<string>;
}
