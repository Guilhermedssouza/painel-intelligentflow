// Extensão do Chrome: produto do Mercado Livre lido da PÁGINA que o dono está vendendo (descoberta de 26/10/2026 em
// claude/EXTENSAO-DESCOBERTA.md). É o único caminho do ML em que o preço do post é o da página que o link abre: o hub dá o
// preço do card, que no catálogo pode ser de outro vendedor. Funções puras: a extensão lê o DOM e manda o texto cru; o
// worker valida de novo com estas mesmas funções (é ele que vale).

import type { Offer } from './types';

export type ProdutoMl =
  | { ok: true; externalId: string; catalogo: boolean; url: string }
  | { ok: false; erro: string };

export const MSG_ML_COM_FILTRO =
  'Você está vendo a oferta de um vendedor específico deste produto. O link de afiliado abre o vencedor do catálogo, que pode ter outro preço. Abra o produto sem escolher vendedor e tente de novo.';

/**
 * Endereço de produto do ML → id e endereço limpo (sem query nem #), o mesmo que vai para o gerador de links.
 * - `www.mercadolivre.com.br/<nome>/p/MLB123` → catálogo
 * - `www.mercadolivre.com.br/<nome>/up/MLBU123` → anúncio (produto do vendedor)
 * - `produto.mercadolivre.com.br/MLB-123-<nome>-_JM` → anúncio
 * Página de catálogo com `pdp_filters` (vendedor escolhido) é recusada: o link de afiliado perde o filtro.
 */
export function identificarProdutoMl(entrada: string): ProdutoMl {
  let u: URL;
  try {
    u = new URL((entrada ?? '').trim());
  } catch {
    return { ok: false, erro: 'Endereço inválido.' };
  }
  if (u.protocol !== 'https:') return { ok: false, erro: 'Endereço inválido.' };
  const host = u.hostname.toLowerCase();
  const naoProduto = { ok: false as const, erro: 'Abra a página de um produto do Mercado Livre (não a busca nem a lista).' };

  if (host === 'www.mercadolivre.com.br' || host === 'mercadolivre.com.br') {
    const cat = /^\/([a-z0-9-]{1,300})\/p\/(MLB\d{4,15})\/?$/i.exec(u.pathname);
    if (cat) {
      if (u.searchParams.has('pdp_filters')) return { ok: false, erro: MSG_ML_COM_FILTRO };
      return { ok: true, externalId: cat[2]!.toUpperCase(), catalogo: true, url: `https://www.mercadolivre.com.br/${cat[1]}/p/${cat[2]!.toUpperCase()}` };
    }
    const up = /^\/([a-z0-9-]{1,300})\/up\/(MLBU\d{4,15})\/?$/i.exec(u.pathname);
    if (up) return { ok: true, externalId: up[2]!.toUpperCase(), catalogo: false, url: `https://www.mercadolivre.com.br/${up[1]}/up/${up[2]!.toUpperCase()}` };
    return naoProduto;
  }
  if (host === 'produto.mercadolivre.com.br') {
    const m = /^\/(MLB)-(\d{4,15})(-[a-z0-9-]{0,300})?-_JM\/?$/i.exec(u.pathname);
    if (m) return { ok: true, externalId: `MLB${m[2]}`, catalogo: false, url: `https://produto.mercadolivre.com.br${u.pathname.replace(/\/$/, '')}` };
    return naoProduto;
  }
  return { ok: false, erro: 'Não é uma página do Mercado Livre.' };
}

/**
 * Texto de acessibilidade do preço do ML → centavos. A página em português usa o texto em espanhol:
 * "275 reales con 08 centavos", "Antes: 699 reales", "1299 reales". Aceita também "reais com".
 */
export function centavosDoAriaMl(aria: string | null | undefined): number | null {
  if (typeof aria !== 'string') return null;
  const m = /(\d{1,3}(?:\.\d{3})+|\d{1,9})\s+(?:reales|reais)(?:\s+(?:con|com)\s+(\d{1,2})\s+centavos?)?/i.exec(aria);
  if (!m) return null;
  const inteiro = Number(m[1]!.replace(/\./g, ''));
  const cent = m[2] ? Number(m[2]) : 0; // "con 9 centavos" = R$ 0,09
  const total = inteiro * 100 + cent;
  return Number.isSafeInteger(total) && total > 0 ? total : null;
}

/** O que a extensão lê da página (texto cru). Nada disso é confiável até passar por `ofertaDaPaginaMl`. */
export interface PaginaMl {
  url: string;
  titulo: string;
  imagem: string;
  /** aria-label de cada `.andes-money-amount` dentro de `#price`, na ordem da página */
  precos: string[];
  /** innerText do bloco `#price` (diz "no Pix", "com Cupom", "em outros meios") */
  textoPreco: string;
  /** `meta[itemprop=price]` (ex.: "275.08"): conferência do preço principal */
  metaPreco?: string | null;
}

const PRECO_MAX = 10_000_000_00; // R$ 10 milhões
const IMG_ML = /^https:\/\/([a-z0-9-]+\.)*mlstatic\.com\/[^\s"'<>]{1,400}$/i;

/**
 * Dados da página → oferta, ou o motivo de não confiar. Regras (as mesmas do hub, 7A.5/7A.6):
 * - "no Pix"/"com Cupom" + "ou R$ X em outros meios": `price` = X, `conditionalPrice` = o preço grande, condição pix/cupom;
 * - condição sem "outros meios": `price` = `conditionalPrice` = o preço grande;
 * - sem condição: `price` = o preço grande;
 * - "Antes: …" vira `originalPrice` só se for maior que o preço.
 * O preço grande tem que bater com o `meta[itemprop=price]` quando ele existe (senão a leitura está errada: recusa).
 */
export function ofertaDaPaginaMl(p: PaginaMl): { ok: true; oferta: Offer } | { ok: false; erro: string } {
  const id = identificarProdutoMl(p?.url ?? '');
  if (!id.ok) return id;
  const titulo = typeof p.titulo === 'string' ? p.titulo.replace(/\s+/g, ' ').trim() : '';
  if (titulo.length < 3 || titulo.length > 300) return { ok: false, erro: 'Não consegui ler o título do produto. Recarregue a página e tente de novo.' };
  const imagem = typeof p.imagem === 'string' ? p.imagem.trim() : '';
  if (!IMG_ML.test(imagem)) return { ok: false, erro: 'Não consegui ler a foto do produto. Recarregue a página e tente de novo.' };

  const precos = Array.isArray(p.precos) ? p.precos.filter((x): x is string => typeof x === 'string').slice(0, 10) : [];
  const antigoTxt = precos.find((x) => /^\s*antes/i.test(x));
  const valores = precos.filter((x) => !/^\s*antes/i.test(x)).map(centavosDoAriaMl);
  const principal = valores[0] ?? null;
  if (principal === null || principal > PRECO_MAX) return { ok: false, erro: 'Não consegui ler o preço desta página. Recarregue e tente de novo.' };

  if (p.metaPreco !== undefined && p.metaPreco !== null && p.metaPreco !== '') {
    const meta = Math.round(Number(p.metaPreco) * 100);
    if (!Number.isFinite(meta) || meta !== principal) return { ok: false, erro: 'O preço da página mudou enquanto eu lia. Recarregue a página e tente de novo.' };
  }

  const texto = typeof p.textoPreco === 'string' ? p.textoPreco.replace(/\s+/g, ' ') : '';
  const condicao: 'pix' | 'cupom' | undefined = /\bno pix\b/i.test(texto) ? 'pix' : /\bcom cupom\b/i.test(texto) ? 'cupom' : undefined;
  const outros = /outros meios/i.test(texto) ? (valores[1] ?? null) : null;

  let price = principal;
  let conditionalPrice: number | undefined;
  if (condicao) {
    conditionalPrice = principal;
    if (outros !== null && outros > principal && outros <= PRECO_MAX) price = outros;
  }
  const antigo = centavosDoAriaMl(antigoTxt);
  const originalPrice = antigo !== null && antigo > price && antigo <= PRECO_MAX ? antigo : undefined;

  return {
    ok: true,
    oferta: {
      marketplace: 'mercadolivre',
      externalId: id.externalId,
      title: titulo,
      url: id.url,
      imageUrl: imagem,
      price,
      ...(originalPrice ? { originalPrice } : {}),
      ...(condicao ? { priceCondition: condicao, conditionalPrice } : {}),
      ...(id.catalogo ? { mlCatalog: true } : {}),
    },
  };
}
