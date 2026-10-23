// Motor de template (docs/02-ARQUITETURA.md, "Motor de template").
//
// O template é escrito com a marcação do WhatsApp (*negrito*, _itálico_, ~riscado~, `código`).
// Saída WhatsApp: o texto como está. Saída Telegram: a marcação vira HTML.
// Dado vindo da loja (título, link, cupom…) NUNCA é interpretado como marcação nem como HTML:
// um título com "<" ou "_" sai literal.

import { validarHeadline } from '../headline';
import { calcularDesconto, condicaoDoPreco, escaparHtml, formatarAvaliacoes, formatarNota, ehFraseDeCupom, formatarPreco, limparCupom, precoDoAnuncio } from '../formatacao';
import { marketplaceInfo } from '../marketplaces';
import type { Offer } from '../types';
import { escolherVariante, separarVariantes } from './variantes';

export type Canal = 'whatsapp' | 'telegram';

/** Limite da legenda de foto no Telegram (texto visível, sem as tags HTML). */
export const LIMITE_LEGENDA_TELEGRAM = 1024;

export const VARIAVEIS = [
  'titulo', 'preco', 'preco_antigo', 'desconto', 'preco_completo', 'link', 'marketplace',
  'preco_por_unidade', 'preco_por_unidade_line', 'parcelamento_line', 'cupom_line', 'cupom',
  'texto_extra', 'nota', 'avaliacoes', 'cta',
  // [nosso] AliExpress: a API devolve o preço sem o imposto de importação (07/10/2026).
  'imposto_line',
  // [nosso] exigidas pelo "Padrão IntelligentFlow" (PADRAO-MARCA.md §2.1 e §4)
  'headline', 'bloco_cupom', 'preco_de_por',
] as const;
export type Variavel = (typeof VARIAVEIS)[number];

/** Aviso fixo do AliExpress (a API informa o preço SEM o imposto de importação). Nunca estimamos valor. */
export const TEXTO_IMPOSTO = '🧾 + impostos de importação no checkout';

export const TEXTO_SEM_CUPOM = 'Aplique os cupons da loja antes de fechar o pedido';

export interface EntradaTemplate {
  template: string;
  oferta: Offer;
  canal: Canal;
  /** Semente do sorteio de variante (ex.: id do item da fila). Mesma semente → mesma variante. */
  semente: string;
  /** Frase da loja da oferta configurada no grupo ({texto_extra}). */
  textoExtra?: string | null;
  /** Headline da IA (validada aqui; inválida ou ausente vira "ACHADO DO DIA"). */
  headline?: string | null;
}

export interface SaidaTemplate {
  texto: string;
  /** Índice (0-based) da variante sorteada. */
  variante: number;
  totalVariantes: number;
  /** Caracteres como a plataforma conta (Telegram: texto visível em UTF-16, sem tags). */
  caracteres: number;
  /** Só Telegram: passou de 1024 → o worker manda a foto e o texto em mensagens separadas. */
  excedeLegenda: boolean;
  /** Variáveis escritas no template que não existem (ficam no texto como foram digitadas). */
  desconhecidas: string[];
}

// Trecho do texto final: 'marca' é marcação do template (vira HTML no Telegram); 'dado' é literal.
type Trecho = { tipo: 'marca' | 'dado' | 'url'; texto: string };
const marca = (texto: string): Trecho => ({ tipo: 'marca', texto });
const dado = (texto: string): Trecho => ({ tipo: 'dado', texto });
/** Link: dado que nunca é alterado (nem a troca de * e ~ do WhatsApp). */
const url = (texto: string): Trecho => ({ tipo: 'url', texto });

/**
 * Preço "POR" como o anúncio mostra (ML): "R$ 275,08 no Pix (ou R$ 299,00 em outros meios)" ou "R$ 26,25 com cupom".
 * Sem condição: só o preço. O "outros meios" só aparece quando é diferente do preço do Pix (no cupom a página não mostra).
 */
function precoPor(o: Offer): string {
  const c = condicaoDoPreco(o);
  if (!c) return formatarPreco(o.price);
  if (c.condicao === 'cupom') return `${formatarPreco(c.preco)} com cupom`;
  return c.preco < o.price ? `${formatarPreco(c.preco)} no Pix (ou ${formatarPreco(o.price)} em outros meios)` : `${formatarPreco(c.preco)} no Pix`;
}

function valorDe(nome: Variavel, e: EntradaTemplate): Trecho[] {
  const o = e.oferta;
  const desconto = calcularDesconto(precoDoAnuncio(o), o.originalPrice);
  const temAncora = desconto !== undefined && o.originalPrice != null;
  const cupom = limparCupom(o.coupon);
  const info = marketplaceInfo(o.marketplace);
  const vazio: Trecho[] = [];

  switch (nome) {
    case 'titulo':
      return [dado(o.title.trim().replace(/\s+/g, ' '))];
    case 'preco':
      return [dado(precoPor(o))];
    case 'preco_antigo':
      return temAncora ? [dado(formatarPreco(o.originalPrice!))] : vazio;
    case 'desconto':
      return temAncora ? [dado(`${desconto}%`)] : vazio;
    case 'preco_completo':
      return temAncora
        ? [marca('De ~'), dado(formatarPreco(o.originalPrice!)), marca('~ por *'), dado(precoPor(o)), marca('* ('), dado(`${desconto}% OFF`), marca(')')]
        : [marca('Por *'), dado(precoPor(o)), marca('*')];
    case 'preco_de_por':
      // Linha de preço do Padrão IntelligentFlow (PADRAO-MARCA.md §2.2).
      return temAncora
        ? [marca('*DE '), dado(formatarPreco(o.originalPrice!)), marca(' | POR '), dado(precoPor(o)), marca('*')]
        : [marca('*POR '), dado(precoPor(o)), marca('*')];
    case 'link':
      return [url(o.affiliateUrl || o.url)];
    case 'marketplace':
      return [dado(info.nomeCurto)];
    case 'cta':
      return [dado(info.cta)];
    case 'preco_por_unidade':
    case 'preco_por_unidade_line': {
      if (!o.unitPrice) return vazio;
      const t = `${formatarPreco(o.unitPrice.value)} / ${o.unitPrice.unit}`;
      return nome === 'preco_por_unidade' ? [dado(t)] : [marca('📏 '), dado(t)];
    }
    case 'parcelamento_line': {
      const p = o.installments;
      if (!p || p.count < 2) return vazio;
      return [marca('💳 Em '), dado(`${p.count}x de ${formatarPreco(p.value)}${p.interestFree ? ' sem juros' : ''}`)];
    }
    case 'cupom':
      return cupom ? [dado(cupom)] : vazio;
    case 'cupom_line':
      if (!cupom) return vazio;
      // Frase (ML "com cupom"): sem o prefixo "Cupom:" e sem crases, que são para código.
      return ehFraseDeCupom(cupom) ? [marca('🏷️ '), dado(cupom)] : [marca('🏷️ Cupom: `'), dado(cupom), marca('`')];
    case 'bloco_cupom':
      // Sempre presente (PADRAO-MARCA.md §2.1): com cupom ou a frase fixa.
      if (!cupom) return [dado(TEXTO_SEM_CUPOM)];
      return ehFraseDeCupom(cupom) ? [dado(cupom)] : [marca('Cupom: `'), dado(cupom), marca('`')];
    case 'imposto_line':
      return o.marketplace === 'aliexpress' ? [marca(TEXTO_IMPOSTO)] : vazio;
    case 'texto_extra':
      return e.textoExtra?.trim() ? [dado(e.textoExtra.trim())] : vazio;
    case 'nota':
      return o.rating != null ? [dado(formatarNota(o.rating))] : vazio;
    case 'avaliacoes':
      return o.reviews != null ? [dado(formatarAvaliacoes(o.reviews))] : vazio;
    case 'headline':
      return [dado(validarHeadline(e.headline))];
  }
}

const TOKEN = /\{([a-z_]+)\}/g;
const ehVariavel = (n: string): n is Variavel => (VARIAVEIS as readonly string[]).includes(n);
const visivel = (ts: Trecho[]) => ts.some((t) => t.texto.trim() !== '');

/**
 * Monta uma variante linha a linha.
 * - Variáveis `_line` viram uma linha própria: se há conteúdo antes delas na linha, entram com quebra.
 * - Linha formada só por variáveis que ficaram vazias some inteira (não sobra linha em branco).
 */
function montarVariante(variante: string, e: EntradaTemplate, desconhecidas: Set<string>): Trecho[] {
  const saida: Trecho[] = [];
  const linhas = variante.split('\n');

  linhas.forEach((linha, i) => {
    const trechos: Trecho[] = [];
    let temLiteral = false;
    let temVariavel = false;
    let algumaPreenchida = false;
    let ultimo = 0;

    for (const m of linha.matchAll(TOKEN)) {
      const literal = linha.slice(ultimo, m.index);
      if (literal) {
        trechos.push(marca(literal));
        if (literal.trim()) temLiteral = true;
      }
      ultimo = m.index + m[0].length;
      const nome = m[1]!;
      if (!ehVariavel(nome)) {
        desconhecidas.add(nome);
        trechos.push(marca(m[0]));
        temLiteral = true;
        continue;
      }
      temVariavel = true;
      const valor = valorDe(nome, e);
      if (!visivel(valor)) continue;
      algumaPreenchida = true;
      if (nome.endsWith('_line') && visivel(trechos)) trechos.push(marca('\n'));
      trechos.push(...valor);
    }
    const resto = linha.slice(ultimo);
    if (resto) {
      trechos.push(marca(resto));
      if (resto.trim()) temLiteral = true;
    }

    if (temVariavel && !temLiteral && !algumaPreenchida) return; // linha some
    saida.push(...trechos);
    if (i < linhas.length - 1) saida.push(marca('\n'));
  });

  return saida;
}

/** Sem linha em branco dupla e sem espaço sobrando nas pontas. */
function arrumarLinhas(texto: string): string {
  return texto
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Marcação do WhatsApp dentro de dado é trocada por caracteres de uso privado antes da conversão
// para HTML, e destrocada depois. Assim "kit_2_unidades" ou um link com "_" não vira itálico.
const PROTEGIDOS: Record<string, string> = { '*': '', _: '', '~': '', '`': '' };
const DESPROTEGER = Object.fromEntries(Object.entries(PROTEGIDOS).map(([k, v]) => [v, k]));

function paraTelegram(trechos: Trecho[]): string {
  const html = trechos
    .map((t) =>
      t.tipo !== 'marca'
        ? escaparHtml(t.texto.replace(/[-]/g, '')).replace(/[*_~`]/g, (c) => PROTEGIDOS[c]!)
        : escaparHtml(t.texto),
    )
    .join('');
  return html
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*(?=\S)([^*\n]*?\S)\*/g, '<b>$1</b>')
    .replace(/(^|[^\p{L}\p{N}])_(?=\S)([^_\n]*?\S)_(?![\p{L}\p{N}])/gu, '$1<i>$2</i>')
    .replace(/~(?=\S)([^~\n]*?\S)~/g, '<s>$1</s>')
    .replace(/[-]/g, (c) => DESPROTEGER[c]!);
}

/**
 * O WhatsApp não tem como escapar marcação: um título com "*" ou "~" quebraria o negrito/riscado
 * em volta dele. Nos dados (menos links), troca por caracteres parecidos que o WhatsApp não interpreta.
 */
function paraWhatsapp(trechos: Trecho[]): string {
  return trechos.map((t) => (t.tipo === 'dado' ? t.texto.replace(/\*/g, '∗').replace(/~/g, '∼') : t.texto)).join('');
}

/** Tamanho que o Telegram considera: texto visível (sem tags, entidades decodificadas) em UTF-16. */
export function tamanhoTelegram(html: string): number {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&').length;
}

export function renderizar(e: EntradaTemplate): SaidaTemplate {
  const variantes = separarVariantes(e.template);
  const total = variantes.length;
  const idx = escolherVariante(total, e.semente);
  const desconhecidas = new Set<string>();
  const trechos = total ? montarVariante(variantes[idx]!, e, desconhecidas) : [];

  let texto: string;
  let caracteres: number;
  if (e.canal === 'telegram') {
    texto = arrumarLinhas(paraTelegram(trechos));
    caracteres = tamanhoTelegram(texto);
  } else {
    texto = arrumarLinhas(paraWhatsapp(trechos));
    caracteres = [...texto].length;
  }

  return {
    texto,
    variante: idx,
    totalVariantes: total,
    caracteres,
    excedeLegenda: e.canal === 'telegram' && caracteres > LIMITE_LEGENDA_TELEGRAM,
    desconhecidas: [...desconhecidas],
  };
}

/** Preview: todas as variantes renderizadas (a tela mostra "VARIANTE 1, 2, 3"). */
export function renderizarTodas(e: Omit<EntradaTemplate, 'semente'>): SaidaTemplate[] {
  const variantes = separarVariantes(e.template);
  return variantes.map((v, i) => ({ ...renderizar({ ...e, template: v, semente: '' }), variante: i, totalVariantes: variantes.length }));
}
