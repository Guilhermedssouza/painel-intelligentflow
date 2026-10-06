// "Enviar mensagem de teste": oferta fictícia no template Padrão IntelligentFlow.

import { renderizar, templatePronto, type Offer } from '@intelligentflow/core';

export const OFERTA_TESTE: Offer = {
  marketplace: 'aliexpress',
  externalId: 'teste-intelligentflow',
  title: 'Produto de teste — esta oferta não existe',
  url: 'https://painel-intelligentflow.netlify.app',
  affiliateUrl: 'https://painel-intelligentflow.netlify.app',
  imageUrl: '',
  price: 14990,
  originalPrice: 27990,
  coupon: 'TESTE10',
  rating: 4.8,
  reviews: 1200,
};

/** HTML pronto para o Telegram. Sem foto: o teste não depende de imagem de terceiros. */
export function mensagemDeTeste(): string {
  const r = renderizar({ template: templatePronto('padrao_if').template, oferta: OFERTA_TESTE, canal: 'telegram', semente: 'teste' });
  return `🧪 <b>Mensagem de teste do IntelligentFlow</b> (pode apagar)\n\n${r.texto}`;
}

/** No máximo 1 teste a cada `intervaloMs` por conta. Memória do processo (um worker só). */
export class LimiteTeste {
  private ultimo = new Map<string, number>();
  constructor(private readonly intervaloMs = 10_000) {}

  /** 0 = pode enviar (e já registra); > 0 = milissegundos que faltam. */
  tentar(contaId: string, agora: number): number {
    const antes = this.ultimo.get(contaId);
    if (antes !== undefined && agora - antes < this.intervaloMs) return this.intervaloMs - (agora - antes);
    this.ultimo.set(contaId, agora);
    if (this.ultimo.size > 10_000) this.ultimo.clear();
    return 0;
  }
}
