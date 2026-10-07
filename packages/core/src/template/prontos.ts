import type { Marketplace } from '../types';

// Os 7 templates prontos (docs/01-ESPECIFICACAO-TELAS.md §4 item 7).
// Textos nossos: copiamos a função (modelos prontos com variantes), não os textos do concorrente.
// Regra: as variáveis de preço já trazem "R$" — nenhum template escreve "R$" antes delas.

export type IdTemplatePronto = 'oferta_direta' | 'urgencia' | 'casual' | 'simples' | 'mercado' | 'variantes' | 'padrao_if';

export interface TemplatePronto {
  /** Valor gravado em dispatch_groups.template_preset. */
  id: IdTemplatePronto;
  emoji: string;
  nome: string;
  template: string;
}

const OFERTA_DIRETA = `🔥 *{titulo}*

{preco_completo}{imposto_line}{parcelamento_line}{preco_por_unidade_line}{cupom_line}

🛒 {link}`;

const URGENCIA = `😱 *CORRE, ESSE PREÇO PODE NÃO DURAR!*

{titulo}

{preco_completo}{imposto_line}{cupom_line}

⏳ Preço e estoque podem mudar a qualquer momento
👉 {link}`;

const CASUAL = `💡 Olha o que eu achei ({marketplace}):

{titulo}

Tá saindo por *{preco}*{imposto_line}{parcelamento_line}{cupom_line}

{link}`;

const SIMPLES = `📦 {titulo}

💰 {preco}{imposto_line}{cupom_line}

{link}`;

const MERCADO = `🛒 *{marketplace}* | {titulo}

{preco_completo}{imposto_line}{parcelamento_line}{preco_por_unidade_line}{cupom_line}
{texto_extra}

➡️ {cta}: {link}`;

const VARIANTES = `🔥 *{titulo}*

{preco_completo}{imposto_line}{parcelamento_line}{cupom_line}

🛒 {link}
---
😱 *Olha esse achado!* ({marketplace})

{titulo}

{preco_completo}{imposto_line}{cupom_line}

👉 {link}
---
💡 Separei essa pra você:

*{titulo}*
{preco_completo}{imposto_line}{parcelamento_line}{cupom_line}

{link}`;

/** PADRAO-MARCA.md §2, convertido para a marcação do WhatsApp (no Telegram vira o HTML do padrão). */
const PADRAO_IF = `*{headline}*

✅ {titulo}

🔥 {preco_de_por}{imposto_line}

🎟️ {bloco_cupom}
{texto_extra}

🔗 {link}

📢 Anúncio`;

export const TEMPLATES_PRONTOS: readonly TemplatePronto[] = [
  { id: 'oferta_direta', emoji: '🔥', nome: 'Oferta direta', template: OFERTA_DIRETA },
  { id: 'urgencia', emoji: '😱', nome: 'Urgência', template: URGENCIA },
  { id: 'casual', emoji: '💡', nome: 'Casual', template: CASUAL },
  { id: 'simples', emoji: '📦', nome: 'Simples', template: SIMPLES },
  { id: 'mercado', emoji: '🛒', nome: 'Mercado', template: MERCADO },
  { id: 'variantes', emoji: '🎲', nome: '3 variantes aleatórias', template: VARIANTES },
  { id: 'padrao_if', emoji: '🏷️', nome: 'Padrão IntelligentFlow', template: PADRAO_IF },
];

/** Template de um grupo novo (especificação: "3 variantes aleatórias (padrão)"). */
export const TEMPLATE_PRONTO_PADRAO: IdTemplatePronto = 'variantes';

/** Frase fixa da loja no Padrão IntelligentFlow (PADRAO-MARCA.md §3), sugerida como {texto_extra}. */
export const TEXTO_EXTRA_PADRAO: Partial<Record<Marketplace, string>> = {
  aliexpress: '🪙 Use suas moedas no checkout para baixar mais o preço',
};

export function templatePronto(id: IdTemplatePronto): TemplatePronto {
  const t = TEMPLATES_PRONTOS.find((x) => x.id === id);
  if (!t) throw new Error(`Template pronto desconhecido: ${id}`);
  return t;
}
