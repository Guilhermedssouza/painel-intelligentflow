import type { Offer } from '../src';

export function oferta(extra: Partial<Offer> = {}): Offer {
  return {
    marketplace: 'aliexpress',
    externalId: '1005001',
    title: 'Fone Bluetooth TWS com Cancelamento de Ruído',
    url: 'https://pt.aliexpress.com/item/1005001.html',
    affiliateUrl: 'https://s.click.aliexpress.com/e/_abc_def',
    imageUrl: 'https://ae01.alicdn.com/kf/x.jpg',
    price: 14990,
    originalPrice: 27990,
    rating: 4.8,
    reviews: 1200,
    sales: 5000,
    ...extra,
  };
}
