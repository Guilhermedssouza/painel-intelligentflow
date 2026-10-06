// Validação da headline (PADRAO-MARCA.md §4). Porta de validarHeadline() de montar-mensagem.code.js.
// Não conserta nem pede de novo: violou qualquer regra, usa o fallback fixo.

export const HEADLINE_FALLBACK = 'ACHADO DO DIA';

const PALAVRAS_PROIBIDAS = [
  'COMPRE', 'CLIQUE', 'CORRE', 'IMPERDIVEL', 'APROVEITE', 'NAO PERCA', 'MELHOR PRECO',
  'BARATO', 'DESCONTO', 'PROMOCAO', 'OFERTA',
];

/** Nomes de loja também são proibidos na headline ("sem nome de marca de loja"). */
const LOJAS = ['AMAZON', 'MERCADO LIVRE', 'SHOPEE', 'ALIEXPRESS', 'KABUM', 'NIKE', 'ADIDAS', 'TEMU', 'SHEIN'];

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

export function validarHeadline(bruta: string | null | undefined): string {
  if (!bruta) return HEADLINE_FALLBACK;
  const h = bruta.trim().toUpperCase().replace(/\s+/g, ' ');
  if (h.length < 30 || h.length > 60) return HEADLINE_FALLBACK;
  if (/[0-9%]/.test(h) || h.includes('R$')) return HEADLINE_FALLBACK;
  if (/[\p{Extended_Pictographic}]/u.test(h)) return HEADLINE_FALLBACK;
  const comparavel = ` ${semAcento(h).replace(/[^A-Z ]+/g, ' ').replace(/\s+/g, ' ')} `;
  if ([...PALAVRAS_PROIBIDAS, ...LOJAS].some((p) => comparavel.includes(` ${p}`))) return HEADLINE_FALLBACK;
  return h;
}
