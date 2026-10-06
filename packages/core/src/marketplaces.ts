import type { Marketplace } from './types';

export interface MarketplaceInfo {
  id: Marketplace;
  nome: string;
  /** Nome curto usado em {marketplace} nas mensagens. */
  nomeCurto: string;
  /** Texto de chamada usado em {cta} (PADRAO-MARCA.md §3). */
  cta: string;
  /** Descrição da credencial mostrada no card (docs/01-ESPECIFICACAO-TELAS.md §2). */
  credencial: string;
  /** Campos obrigatórios/opcionais do modal de configuração. */
  campos: string[];
  experimental: boolean;
}

export const MARKETPLACES: readonly MarketplaceInfo[] = [
  {
    id: 'amazon',
    nomeCurto: 'Amazon',
    cta: 'COMPRAR NA AMAZON',
    nome: 'Amazon BR',
    credencial: 'Tag de afiliado e, opcionalmente, cookies do SiteStripe.',
    campos: ['Tag de afiliado*', 'Cookies do SiteStripe (opcional)'],
    experimental: false,
  },
  {
    id: 'mercadolivre',
    nomeCurto: 'Mercado Livre',
    cta: 'COMPRAR NO MERCADO LIVRE',
    nome: 'Mercado Livre',
    credencial: 'Tag de afiliado e cookie de sessão.',
    campos: ['Tag de afiliado*', 'Cookie de sessão*'],
    experimental: false,
  },
  {
    id: 'shopee',
    nomeCurto: 'Shopee',
    cta: 'COMPRAR NA SHOPEE',
    nome: 'Shopee',
    credencial: 'AppID e Secret da API de afiliados.',
    campos: ['AppID*', 'Secret*'],
    experimental: false,
  },
  {
    id: 'aliexpress',
    nomeCurto: 'AliExpress',
    cta: 'COMPRAR NO ALIEXPRESS',
    nome: 'AliExpress',
    credencial: 'App Key, App Secret e Tracking ID.',
    campos: ['App Key*', 'App Secret*', 'Tracking ID*'],
    experimental: false,
  },
  {
    id: 'kabum',
    nomeCurto: 'KaBuM!',
    cta: 'COMPRAR NA KABUM!',
    nome: 'KaBuM! (Awin)',
    credencial: 'Publisher ID e chave do Data Feed da Awin.',
    campos: ['Publisher ID*', 'Chave do Data Feed*'],
    experimental: false,
  },
  {
    id: 'nike',
    nomeCurto: 'Nike',
    cta: 'COMPRAR NA NIKE',
    nome: 'Nike (Awin)',
    credencial: 'Publisher ID e chave do Data Feed da Awin.',
    campos: ['Publisher ID*', 'Chave do Data Feed*'],
    experimental: false,
  },
  {
    id: 'adidas',
    nomeCurto: 'Adidas',
    cta: 'COMPRAR NA ADIDAS',
    nome: 'Adidas (Awin)',
    credencial: 'Publisher ID e chave do Data Feed da Awin.',
    campos: ['Publisher ID*', 'Chave do Data Feed*'],
    experimental: false,
  },
  {
    id: 'temu',
    nomeCurto: 'Temu',
    cta: 'COMPRAR NA TEMU',
    nome: 'Temu',
    credencial: 'Share ID de afiliado.',
    campos: ['Share ID*'],
    experimental: true,
  },
  {
    id: 'shein',
    nomeCurto: 'Shein',
    cta: 'COMPRAR NA SHEIN',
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
