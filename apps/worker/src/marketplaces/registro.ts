// Quais lojas têm adaptador nesta fase. As outras mostram o modal com o botão desabilitado.

import { MARKETPLACE_IDS, marketplaceInfo, type Marketplace } from '@intelligentflow/core';
import { criarAdaptadorAliExpress } from './aliexpress';
import { criarAdaptadorMercadoLivre } from './mercadolivre';
import { criarAdaptadorShopee } from './shopee';
import type { FetchFn, MarketplaceAdapter } from './tipos';

export type Adaptadores = Partial<Record<Marketplace, MarketplaceAdapter<any>>>;

export function criarAdaptadores(o: { fetchFn?: FetchFn; agora?: () => number; pausa?: (ms: number) => Promise<void> } = {}): Adaptadores {
  return { aliexpress: criarAdaptadorAliExpress(o), shopee: criarAdaptadorShopee(o), mercadolivre: criarAdaptadorMercadoLivre(o) };
}

export function ehMarketplace(v: string): v is Marketplace {
  return (MARKETPLACE_IDS as readonly string[]).includes(v);
}

/** Campos secretos e públicos da loja (catálogo em packages/core/src/marketplaces.ts). */
export function camposDaLoja(m: Marketplace): { secretos: string[]; publicos: string[] } {
  const campos = marketplaceInfo(m).campos;
  return { secretos: campos.filter((c) => c.segredo).map((c) => c.chave), publicos: campos.filter((c) => !c.segredo).map((c) => c.chave) };
}
