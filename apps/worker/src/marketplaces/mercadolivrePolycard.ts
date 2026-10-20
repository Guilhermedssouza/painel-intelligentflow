// Resposta do hub de afiliados do Mercado Livre (`POST /affiliate-program/api/hub/search`) → Offer. Funções puras.
// Forma vista em 20/10/2026 (107 cards reais conferidos): `polycard_client_model.polycards[]`, cada card com
// `metadata` (id, type, url SEM esquema, extra_commission como texto), `pictures.pictures[0].id` e `components[]`
// (title, price, review_compacted, chip). Lemos só JSON; nunca HTML.

import { type Offer } from '@intelligentflow/core';
import { ErroMarketplace } from './tipos';
import { centavosDeDecimal, texto } from './valores';

type Json = Record<string, any>;

/** Só `esquema + host + caminho`: sem `?query` e sem `#fragmento` (a URL longa de catálogo deu 400 no site). */
export function limparUrlProduto(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new ErroMarketplace('A URL do produto do Mercado Livre é inválida.', 'temporario', 'url_invalida');
  }
  return `${u.protocol}//${u.host}${u.pathname}`;
}

/** `metadata.url` vem SEM `https://` (100% dos 107 cards reais). Com esquema, mantém; só https é aceito. */
export function urlDoCard(bruta: unknown): string | undefined {
  const s = texto(bruta);
  if (!s) return undefined;
  const completa = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s.replace(/^\/+/, '')}`;
  if (!/^https:\/\//i.test(completa)) return undefined;
  try {
    return limparUrlProduto(completa);
  } catch {
    return undefined;
  }
}

/** Foto = só o id; `-F.webp` carrega com 1200 px (verificado em 20/10). O id vai para a URL: só caracteres seguros. */
export function imagemDoCard(id: unknown): string {
  const s = texto(id);
  return s && /^[A-Za-z0-9_-]+$/.test(s) ? `https://http2.mlstatic.com/D_NQ_NP_${s}-F.webp` : '';
}

/**
 * Vendas abreviadas do texto do card: "25", "1000", "5mil", "10mil", "250mil", "1M" → número.
 * mil = ×1000, M = ×1.000.000. "1.000" (ponto de milhar) vale 1000. Sem o trecho "produtos vendidos" → undefined.
 */
export function vendasDoTexto(alt: string): number | undefined {
  const m = /(\d+(?:[.,]\d+)?)\s*(mil|m)?\s+produtos?\s+vendidos?/i.exec(alt);
  if (!m) return undefined;
  const base = m[1]!;
  const sufixo = m[2]?.toLowerCase();
  if (!sufixo) {
    if (/^\d{1,3}(\.\d{3})+$/.test(base)) return Number(base.replace(/\./g, ''));
    return /^\d+$/.test(base) ? Number(base) : undefined;
  }
  const n = Number(base.replace(',', '.'));
  return Math.round(n * (sufixo === 'mil' ? 1_000 : 1_000_000));
}

/** "Classificação 4.8 de 5 estrelas. ..." → 4.8; fora de 0–5 ou ausente → undefined. */
export function notaDoTexto(alt: string): number | undefined {
  const m = /Classifica[çc][ãa]o\s+(\d+(?:[.,]\d+)?)\s+de\s+5/i.exec(alt);
  if (!m) return undefined;
  const n = Number(m[1]!.replace(',', '.'));
  return n >= 0 && n <= 5 ? n : undefined;
}

/** "GANHOS 5%" / "GANHOS EXTRAS 31%" → { pct, extra }. Fica só em `raw`: não entra em filtro. */
export function comissaoDoTexto(t: string): { pct: number; extra: boolean } | undefined {
  const m = /GANHOS(\s+EXTRAS)?\s+(\d+(?:[.,]\d+)?)\s*%/i.exec(t);
  return m ? { pct: Number(m[2]!.replace(',', '.')), extra: !!m[1] } : undefined;
}

const componente = (c: Json[], tipo: string): Json | undefined => c.find((x) => x && x.type === tipo)?.[tipo];

/** Um card → Offer. Sem id, título, preço ou URL → null. */
export function normalizarCardHub(card: unknown): Offer | null {
  if (!card || typeof card !== 'object') return null;
  const c = card as Json;
  const meta = (c.metadata ?? {}) as Json;
  const comps: Json[] = Array.isArray(c.components) ? c.components : [];

  const id = texto(meta.id);
  const titulo = texto(componente(comps, 'title')?.text);
  const precos = (componente(comps, 'price') ?? {}) as Json;
  const preco = centavosDeDecimal(precos.current_price?.value);
  const url = urlDoCard(meta.url);
  if (!id || !titulo || preco === undefined || !url) return null;

  // O preço antigo só vale se for MAIOR que o atual. `discount_label` é texto exibido e o atual pode ser o "no Pix": não usar.
  const antigo = centavosDeDecimal(precos.previous_price?.value);
  const alt = texto(componente(comps, 'review_compacted')?.alt_text) ?? '';
  const chip = comps.filter((x) => x?.type === 'chip').map((x) => texto(x.chip?.pill?.text)).find((t) => t && comissaoDoTexto(t));
  const comissao = chip ? comissaoDoTexto(chip) : undefined;

  return {
    marketplace: 'mercadolivre',
    externalId: id,
    title: titulo,
    url,
    // O link de afiliado só nasce depois do filtro (linksCurtos): aqui é a URL do produto, sem tag.
    affiliateUrl: undefined,
    imageUrl: imagemDoCard(((c.pictures ?? {}) as Json).pictures?.[0]?.id),
    price: preco,
    originalPrice: antigo !== undefined && antigo > preco ? antigo : undefined,
    rating: notaDoTexto(alt),
    sales: vendasDoTexto(alt),
    raw: {
      tipo: texto(meta.type),
      extra_commission: texto(meta.extra_commission) === 'true',
      ...(comissao ? { comissao_pct: comissao.pct, comissao_extra: comissao.extra } : {}),
    },
  };
}

/** Resposta inteira do hub → ofertas (cards sem id/título/preço/URL ficam de fora). Formato inesperado → erro temporário. */
export function normalizarRespostaHub(resposta: unknown): Offer[] {
  const cards = ((resposta ?? {}) as Json).polycard_client_model?.polycards;
  if (!Array.isArray(cards)) throw new ErroMarketplace('O Mercado Livre respondeu a busca num formato inesperado.', 'temporario', 'formato');
  return cards.map(normalizarCardHub).filter((o): o is Offer => o !== null);
}
