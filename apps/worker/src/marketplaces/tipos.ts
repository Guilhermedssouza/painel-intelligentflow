// Interface única dos adaptadores de marketplace (docs/02-ARQUITETURA.md, "Adaptadores de marketplace").
// Regra: adaptador nunca derruba o worker. Erro esperado vira ErroMarketplace com mensagem em português.

import type { Marketplace, Offer } from '@intelligentflow/core';

/**
 * credencial: a loja recusou a credencial (assinatura, chave inexistente, sem permissão) → card vira ERRO.
 * temporario: rede, timeout, 5xx, limite de chamadas → não marca ERRO (tente de novo depois).
 */
export type TipoFalha = 'credencial' | 'temporario';

export type ResultadoTeste = { ok: true; mensagem: string } | { ok: false; tipo: TipoFalha; mensagem: string; /** Código cru do erro (ex.: bloqueio_403), para quem decide por contagem. */ codigo?: string };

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
  /** Vazia = modo geral (só a Shopee aceita: mais vendidos sem palavra). */
  keyword: string;
  limite: number;
  pagina?: number;
  /** Só o Mercado Livre usa: código da categoria (MLB…), filtro `category` do hub. Código inexistente NÃO dá erro: o hub devolve mais vendidos gerais. */
  categoria?: string;
  /** Chamado quando a loja usou a consulta de reserva (Shopee: 1ª página vazia em "mais vendidos"). Vai para o log e o resumo. */
  aoUsarReserva?: (motivo: 'fallback_ordenacao') => void;
  /** Mercado Livre: card descartado dentro do adaptador (preço só no Pix/cupom, sem preço cheio). Entra no resumo da rodada. */
  aoDescartar?: (motivo: 'preco_condicionado') => void;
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
  /**
   * Ofertas normalizadas da busca. `affiliateUrl` é o que a busca devolveu (na AliExpress pode ser o link LONGO,
   * ~750 caracteres). Oferta sem imagem ou sem link vem assim mesmo (imageUrl vazio / sem affiliateUrl): quem
   * decide e conta o descarte é o pipeline de busca. Só é descartada aqui a que não dá nem para mostrar
   * (sem id, sem título ou sem preço em BRL).
   */
  search(c: C, busca: Busca): Promise<Offer[]>;
  /**
   * Link de afiliado FINAL (curto), em lote, só para as ofertas que vão entrar na fila (ou aparecer no "Testar busca").
   * Chave do mapa = externalId. Quem não aparece no mapa não ganhou link curto. `erro` = a loja recusou algum lote. `sessaoExpirada` = a sessão do navegador (Mercado Livre) venceu no meio: o que já saiu em `links` vale, o resto não. `bloqueio403` = o site respondeu 403 (sessão vencida OU bloqueio): o lote parou, quem chama conta quantas vezes seguidas antes de marcar erro.
   * Lojas cujo link da busca já é curto não implementam.
   */
  linksCurtos?(c: C, ofertas: readonly Offer[]): Promise<{ links: Map<string, string>; erro?: string; sessaoExpirada?: boolean; bloqueio403?: boolean }>;
  affiliateLink(c: C, offer: Offer): Promise<string>;
  /**
   * Rebusca de UM produto pelo id (item há mais de 2 h na fila, antes de enviar): preço, imagem e disponibilidade.
   * null = a loja não devolveu o produto (sumiu / indisponível). Erro de rede/limite = ErroMarketplace('temporario').
   */
  buscarPorId?(c: C, externalId: string): Promise<Offer | null>;
}
