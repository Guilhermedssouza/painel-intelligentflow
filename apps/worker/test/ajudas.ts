// Ajudas dos testes da parte B: adaptador de loja falso (páginas controladas), ofertas, grupo pronto.

import type { AnuncioCatalogoApi, Marketplace, Offer } from '@intelligentflow/core';
import { grupoNovo } from '@intelligentflow/core';
import type { Busca, MarketplaceAdapter } from '../src/marketplaces/tipos';
import { A, B, DESTINO_A, DESTINO_B } from './cenario';

export const LINK_CURTO = 'https://s.click.aliexpress.com/e/_oCurto';
export const LINK_LONGO = 'https://s.click.aliexpress.com/s/' + 'x'.repeat(740); // ~750 caracteres, como o promotion_link real

/** Código de modelo único por id: produtos falsos diferentes nunca têm "título parecido" (dedupe por título). */
export function modeloDe(i: number | string): string {
  let h = 2166136261;
  for (const c of String(i)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return `x${h % 1_000_000}`;
}

export function oferta(i: number | string, extra: Partial<Offer> = {}): Offer {
  return {
    marketplace: 'shopee',
    externalId: String(i),
    title: `Fone Bluetooth TWS modelo ${i} ${modeloDe(i)}`,
    url: `https://shopee.com.br/product/${i}`,
    affiliateUrl: `https://s.shopee.com.br/Link${i}`,
    imageUrl: `https://cf.shopee.com.br/file/${i}.jpg`,
    price: 14990,
    discountPct: 48, // informado pela loja (Shopee não manda preço original)
    rating: 4.8,
    sales: 500,
    ...extra,
  };
}

export interface AdaptadorFalso extends MarketplaceAdapter<any> {
  buscas: Busca[];
  chamadasLinks: string[][];
}

/**
 * Loja falsa. `paginas[n]` é o que a página n+1 devolve (qualquer palavra-chave); `linksCurtos` (opcional)
 * decide o link curto de cada oferta (ausente no mapa = a loja não gerou).
 */
export function adaptadorFalso(
  id: Marketplace,
  paginas: Offer[][] | ((b: Busca) => Offer[]),
  opcoes: { linksCurtos?: (o: Offer) => string | undefined; erroNaPagina?: number; erroLinks?: string } = {},
): AdaptadorFalso {
  const buscas: Busca[] = [];
  const chamadasLinks: string[][] = [];
  const a: AdaptadorFalso = {
    id,
    status: 'estavel',
    buscas,
    chamadasLinks,
    validar: (campos) => ({ ok: true, credencial: campos }),
    testCredentials: async () => ({ ok: true, mensagem: 'ok' }),
    search: async (_c, b) => {
      buscas.push(b);
      const pagina = b.pagina ?? 1;
      if (opcoes.erroNaPagina === pagina) {
        const { ErroMarketplace } = await import('../src/marketplaces/tipos');
        throw new ErroMarketplace('A loja bloqueou por limite de chamadas.', 'temporario', 'limite');
      }
      const lista = typeof paginas === 'function' ? paginas(b) : (paginas[pagina - 1] ?? []);
      return lista.map((o) => ({ ...o }));
    },
    affiliateLink: async (_c, o) => o.affiliateUrl ?? '',
  };
  if (opcoes.linksCurtos) {
    a.linksCurtos = async (_c, ofertas) => {
      chamadasLinks.push(ofertas.map((o) => o.externalId));
      const links = new Map<string, string>();
      for (const o of ofertas) {
        const l = opcoes.linksCurtos!(o);
        if (l) links.set(o.externalId, l);
      }
      return { links, erro: opcoes.erroLinks };
    };
  }
  return a;
}

/** Corpo de grupo válido para POST /groups (da conta `quem`). */
export function corpoGrupo(quem: 'A' | 'B', extra: Record<string, unknown> = {}) {
  return {
    ...grupoNovo(),
    name: `Grupo da ${quem}`,
    marketplaces: ['shopee'],
    keywords_required: ['fone'],
    min_sales: 20,
    destination_ids: [quem === 'A' ? DESTINO_A : DESTINO_B],
    ...extra,
  };
}

export const CONTA = { A, B };

/** Conecta a loja (Testar e Salvar com o adaptador falso) na conta `quem`. */
export async function conectarLoja(
  pedir: (quem: { jwt: string } | null, metodo: string, caminho: string, corpo?: unknown) => Response | Promise<Response>,
  quem: { jwt: string },
  loja: 'shopee' | 'aliexpress',
) {
  const campos = loja === 'shopee' ? { app_id: '18300000001', secret: 'SEGREDOFICTICIO0123456789ABCDEF' } : { app_key: '512345', app_secret: 'SEGREDOAEFICTICIO0123456789ABCD', tracking_id: 'meutracking' };
  const r = await pedir(quem, 'POST', `/credentials/${loja}`, { campos });
  if (r.status !== 200) throw new Error(`não conectou ${loja}: ${await r.text()}`);
}

/**
 * API oficial do ML falsa (7A.7). Para um produto de catálogo (`/p/MLB…` na url do item da fila) devolve os anúncios com os MESMOS
 * preços do hub, ou com o `ajustar` do teste (preço diferente, sem preço, anúncio ausente). `chamadas` = ids de produto consultados.
 */
export function apiMlDaFila(
  fila: () => { url?: string; external_id?: string; price_cents?: number; original_price_cents?: number | null }[],
  ajustar?: (a: AnuncioCatalogoApi, linha: ReturnType<typeof fila>[number]) => AnuncioCatalogoApi | null,
) {
  const chamadas: string[] = [];
  return {
    chamadas,
    async precoDoCatalogo(idProduto: string): Promise<AnuncioCatalogoApi[]> {
      chamadas.push(idProduto);
      const saida: AnuncioCatalogoApi[] = [];
      for (const l of fila()) {
        if (!l.url?.includes(`/p/${idProduto}`) || !l.external_id) continue;
        const base: AnuncioCatalogoApi = {
          item_id: l.external_id,
          price: (l.price_cents ?? 0) / 100,
          original_price: l.original_price_cents ? l.original_price_cents / 100 : null,
          currency_id: 'BRL',
          condition: 'new',
        };
        const a = ajustar ? ajustar(base, l) : base;
        if (a) saida.push(a);
      }
      return saida;
    },
  };
}
