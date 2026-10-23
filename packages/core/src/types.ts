// Tipos compartilhados entre painel e worker.
// Espelham os enums do banco (supabase/migrations/0001_schema.sql).

export const MARKETPLACE_IDS = [
  'amazon',
  'mercadolivre',
  'shopee',
  'aliexpress',
  'kabum',
  'nike',
  'adidas',
  'temu',
  'shein',
] as const;

export type Marketplace = (typeof MARKETPLACE_IDS)[number];

export type MarketplaceStatus = 'nao_configurado' | 'conectado' | 'erro' | 'manutencao';

export type ChannelKind = 'whatsapp' | 'telegram';

/** Recursos liberados por plano (coluna `plans.features`). */
export type PlanFeature =
  | 'transmissao'
  | 'monitoramento'
  | 'ia'
  | 'links'
  | 'paginas_ponte'
  | 'meta_ads'
  | 'campanhas'
  | 'business';

/** Oferta normalizada. Preços sempre em centavos. */
export interface Offer {
  marketplace: Marketplace;
  externalId: string;
  title: string;
  url: string;
  affiliateUrl?: string;
  imageUrl: string;
  price: number;
  originalPrice?: number;
  discountPct?: number;
  coupon?: string;
  /** ML: o preço do anúncio só vale nesta condição (`price` segue sendo o preço de qualquer forma de pagamento). */
  priceCondition?: 'pix' | 'cupom';
  /** ML: preço do anúncio com a condição, em centavos. */
  conditionalPrice?: number;
  /** ML: card de catálogo (/p/MLB…); o link de afiliado abre o vencedor da compra, que pode ser outro vendedor. */
  mlCatalog?: boolean;
  installments?: { count: number; value: number; interestFree: boolean };
  unitPrice?: { value: number; unit: string };
  rating?: number;
  reviews?: number;
  sales?: number;
  category?: string;
  raw?: unknown;
}
