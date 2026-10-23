// Formatação e normalização de texto/preço. Funções puras, usadas por filtros e templates.

/** 14990 → "R$ 149,90". O "R$" já vem incluído: o template nunca deve repetir. */
export function formatarPreco(centavos: number): string {
  // Intl usa espaço não separável entre "R$" e o número; trocamos por espaço comum
  // para o texto ser previsível em WhatsApp, Telegram e nos testes.
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
    .format(centavos / 100)
    .replace(/ /g, ' ');
}

/** 4.85 → "4,9" */
export function formatarNota(nota: number): string {
  // toFixed sozinho erra em binário (4.85 → "4,8"); arredonda antes.
  return (Math.round((nota + Number.EPSILON) * 10) / 10).toFixed(1).replace('.', ',');
}

/** 320 → "320" · 45400 → "45,4 mil" (porta de montar-mensagem.code.js) */
export function formatarAvaliacoes(qtd: number): string {
  const n = Math.max(0, Math.floor(qtd));
  if (n < 1000) return String(n);
  return (n / 1000).toFixed(1).replace('.', ',') + ' mil';
}

/**
 * Desconto calculado pelos preços, nunca confiado da loja. Truncado (nunca arredondado para cima), igual ao anúncio do ML.
 * Sem preço antigo maior que o atual → undefined (não há âncora para anunciar desconto).
 */
/** Preço e condição do anúncio (Pix/cupom). Condição sem preço válido (≤ 0 ou acima do preço cheio) é ignorada. */
export function condicaoDoPreco(o: { price: number; priceCondition?: 'pix' | 'cupom'; conditionalPrice?: number }): { condicao: 'pix' | 'cupom'; preco: number } | undefined {
  const c = o.conditionalPrice;
  return o.priceCondition && c !== undefined && c > 0 && c <= o.price ? { condicao: o.priceCondition, preco: c } : undefined;
}

/** O preço que o anúncio mostra: o da condição (Pix/cupom) quando houver; senão `price`. Base do desconto do filtro e do post. */
export const precoDoAnuncio = (o: { price: number; priceCondition?: 'pix' | 'cupom'; conditionalPrice?: number }): number => condicaoDoPreco(o)?.preco ?? o.price;

export function calcularDesconto(precoCentavos: number, precoAntigoCentavos?: number | null): number | undefined {
  if (!precoAntigoCentavos || precoAntigoCentavos <= precoCentavos || precoCentavos <= 0) return undefined;
  // Trunca como o Mercado Livre ("60% OFF" para 60,6%): o post nunca anuncia desconto maior que o real. Conta inteira em
  // centavos para não errar por ponto flutuante (29,999… virando 29).
  const pct = Math.floor(((precoAntigoCentavos - precoCentavos) * 100) / precoAntigoCentavos);
  return pct > 0 ? pct : undefined;
}

/**
 * Converte preço vindo das lojas para centavos.
 * Número = reais (149.9 → 14990). Texto aceita "R$ 1.234,56", "1234,56", "1234.56", "1.234".
 * Retorna undefined se não der para ler um valor positivo.
 */
export function precoParaCentavos(valor: unknown): number | undefined {
  let reais: number;
  if (typeof valor === 'number') {
    reais = valor;
  } else if (typeof valor === 'string') {
    let s = valor.replace(/[^\d.,]/g, '');
    if (!s) return undefined;
    const ultimaVirgula = s.lastIndexOf(',');
    const ultimoPonto = s.lastIndexOf('.');
    if (ultimaVirgula > ultimoPonto) {
      // padrão brasileiro: ponto é milhar, vírgula é decimal
      s = s.replace(/\./g, '').replace(',', '.');
    } else if (ultimoPonto > -1 && ultimaVirgula > -1) {
      // padrão americano: vírgula é milhar
      s = s.replace(/,/g, '');
    } else if (ultimoPonto > -1 && /^\d{1,3}(\.\d{3})+$/.test(s)) {
      // só pontos agrupando de 3 em 3 ("1.234") → milhar
      s = s.replace(/\./g, '');
    }
    reais = Number(s);
  } else {
    return undefined;
  }
  if (!Number.isFinite(reais) || reais <= 0) return undefined;
  return Math.round(reais * 100);
}

/** Minúsculas, sem acento, só letras/números separados por um espaço. Base da regra de palavra inteira. */
export function normalizarTexto(txt: string): string {
  return txt
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Corta na última palavra inteira (porta de montar-mensagem.code.js). */
export function truncar(txt: string, max: number): string {
  const t = txt.trim().replace(/\s+/g, ' ');
  if (t.length <= max) return t;
  const cortado = t.slice(0, max);
  const ultimoEspaco = cortado.lastIndexOf(' ');
  return (ultimoEspaco > max * 0.6 ? cortado.slice(0, ultimoEspaco) : cortado).trim() + '...';
}

/** Escapa só o que quebra o parse_mode HTML do Telegram. */
export function escaparHtml(txt: string): string {
  return txt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const CUPOM_VAZIO = /^(null|undefined|sem cupom|n\/a|-)$/i;

/** Cupom que é frase ("Cupom disponível na página…"), não código: código nunca tem espaço. */
export function ehFraseDeCupom(cupom: string): boolean {
  return /\s/.test(cupom.trim());
}

/** Cupom utilizável, ou undefined. Lojas mandam "null", "-", "sem cupom"... Código vai em maiúsculas; frase fica como veio. */
export function limparCupom(cupom: string | null | undefined): string | undefined {
  const c = (cupom ?? '').trim();
  if (!c || CUPOM_VAZIO.test(c)) return undefined;
  return ehFraseDeCupom(c) ? c : c.toUpperCase();
}

/**
 * Forma singular de uma palavra JÁ normalizada (sem acento, minúscula), pelas regras simples do plural em português:
 * fones → fone, carregadores → carregador, luzes → luz, botoes/paes/maos → botao/pao/mao, aneis → anel, jornais → jornal,
 * lencois → lencol, azuis → azul, itens → item. Palavras com até 3 letras ficam como estão ("gas", "tv", "usb").
 * Só serve para COMPARAR duas palavras (as duas passam pela mesma regra); não é para mostrar.
 */
export function singular(p: string): string {
  if (p.length <= 3 || !p.endsWith('s') || /\d/.test(p)) return p;
  for (const [fim, troca] of [
    ['oes', 'ao'],
    ['aes', 'ao'],
    ['aos', 'ao'],
    ['eis', 'el'],
    ['ais', 'al'],
    ['ois', 'ol'],
    ['uis', 'ul'],
    ['res', 'r'],
    ['zes', 'z'],
    ['ns', 'm'],
  ] as const) {
    if (p.endsWith(fim) && p.length > fim.length) return p.slice(0, -fim.length) + troca;
  }
  return p.slice(0, -1);
}
