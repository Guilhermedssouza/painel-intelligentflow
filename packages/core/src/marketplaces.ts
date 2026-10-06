import type { Marketplace } from './types';

export interface MarketplaceInfo {
  id: Marketplace;
  nome: string;
  /** Descrição da credencial mostrada no card (docs/01-ESPECIFICACAO-TELAS.md §2). */
  credencial: string;
  /** Campos obrigatórios/opcionais do modal de configuração. */
  campos: string[];
  experimental: boolean;
}

export const MARKETPLACES: readonly MarketplaceInfo[] = [
  {
    id: 'amazon',
    nome: 'Amazon BR',
    credencial: 'Tag de afiliado e, opcionalmente, cookies do SiteStripe.',
    campos: ['Tag de afiliado*', 'Cookies do SiteStripe (opcional)'],
    experimental: false,
  },
  {
    id: 'mercadolivre',
    nome: 'Mercado Livre',
    credencial: 'Tag de afiliado e cookie de sessão.',
    campos: ['Tag de afiliado*', 'Cookie de sessão*'],
    experimental: false,
  },
  {
    id: 'shopee',
    nome: 'Shopee',
    credencial: 'AppID e Secret da API de afiliados.',
    campos: ['AppID*', 'Secret*'],
    experimental: false,
  },
  {
    id: 'aliexpress',
    nome: 'AliExpress',
    credencial: 'App Key, App Secret e Tracking ID.',
    campos: ['App Key*', 'App Secret*', 'Tracking ID*'],
    experimental: false,
  },
  {
    id: 'kabum',
    nome: 'KaBuM! (Awin)',
    credencial: 'Publisher ID e chave do Data Feed da Awin.',
    campos: ['Publisher ID*', 'Chave do Data Feed*'],
    experimental: false,
  },
  {
    id: 'nike',
    nome: 'Nike (Awin)',
    credencial: 'Publisher ID e chave do Data Feed da Awin.',
    campos: ['Publisher ID*', 'Chave do Data Feed*'],
    experimental: false,
  },
  {
    id: 'adidas',
    nome: 'Adidas (Awin)',
    credencial: 'Publisher ID e chave do Data Feed da Awin.',
    campos: ['Publisher ID*', 'Chave do Data Feed*'],
    experimental: false,
  },
  {
    id: 'temu',
    nome: 'Temu',
    credencial: 'Share ID de afiliado.',
    campos: ['Share ID*'],
    experimental: true,
  },
  {
    id: 'shein',
    nome: 'Shein',
    credencial: 'ID de afiliado direto (url_from=affiliate_koc_...).',
    campos: ['ID de afiliado direto*'],
    experimental: true,
  },
];

export function marketplaceInfo(id: Marketplace): MarketplaceInfo {
  const info = MARKETPLACES.find((m) => m.id === id);
  if (!info) throw new Error(`Marketplace desconhecido: ${id}`);
  return info;
}
