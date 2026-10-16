// Loja pronta para buscar: adaptador da fase + credencial 'conectado' que ainda decifra e passa no `validar`.
// Usado pela busca manual, pela rodada da automação e pela rebusca de item velho. Conta SEMPRE do JWT/da automação.

import type { Marketplace, Offer } from '@intelligentflow/core';
import { credencialMarketplace, type Db } from '../db';
import type { Adaptadores } from './registro';
import { abrirCredencial } from './rotas';
import type { MarketplaceAdapter } from './tipos';

export interface LojaPronta {
  marketplace: Marketplace;
  adaptador: MarketplaceAdapter<any>;
  credencial: unknown;
}

export async function lojaPronta(db: Db, chave: Buffer, adaptadores: Adaptadores, contaId: string, m: Marketplace): Promise<LojaPronta | null> {
  const adaptador = adaptadores[m];
  if (!adaptador) return null;
  const salva = await credencialMarketplace(db, contaId, m);
  const segredo = abrirCredencial(chave, contaId, m, salva);
  const valido = salva?.status === 'conectado' && segredo ? adaptador.validar({ ...salva.publicos, ...segredo }) : null;
  return valido?.ok ? { marketplace: m, adaptador, credencial: valido.credencial } : null;
}

/**
 * Rebusca um produto na loja (item há mais de 2 h na fila). null = a loja não devolveu o produto.
 * 'sem_suporte' = loja sem rebusca ou sem credencial pronta (o item segue como está).
 * Erro temporário (rede, limite) sobe como ErroMarketplace.
 */
export type Rebuscar = (contaId: string, marketplace: Marketplace, externalId: string) => Promise<Offer | null | 'sem_suporte'>;

export function criarRebuscador(db: Db, chave: Buffer, adaptadores: Adaptadores): Rebuscar {
  return async (contaId, m, externalId) => {
    const loja = await lojaPronta(db, chave, adaptadores, contaId, m);
    if (!loja?.adaptador.buscarPorId) return 'sem_suporte';
    return loja.adaptador.buscarPorId(loja.credencial, externalId);
  };
}
