// Garantia de 7 dias (item 4c, G e J). Puro; "hoje" é sempre o dia de Brasília.
import { diaBrasiliaDe, diasEntre, ehDia, somarDias } from './campanhas';

/** Dias corridos de reembolso por arrependimento, a partir da compra. O dia da compra é o dia 0: o dia 7 ainda vale, o 8 não. */
export const DIAS_REEMBOLSO = 7;
/** A data da venda pode ser cadastrada depois da venda, mas não de uma época absurda. */
export const MAX_PASSADO_VENDA_DIAS = 1095;

export type OrigemPrazo = 'venda' | 'geracao';

export interface PrazoReembolso {
  /** Dia da compra usado na conta ('AAAA-MM-DD') ou null se nada utilizável. */
  base: string | null;
  /** `venda` = `sold_on`; `geracao` = licença antiga sem data de venda (usa o dia em que foi gerada, em Brasília). */
  origem: OrigemPrazo | null;
  /** Último dia em que o reembolso por arrependimento vale (inclusive). */
  ate: string | null;
  dentro: boolean;
  /** Dias depois do último dia do prazo (positivo = passou; 0 ou negativo = ainda dentro). null sem base. */
  diasDeAtraso: number | null;
}

/**
 * Prazo de reembolso de uma licença. Base: `sold_on`; se nulo (licença antiga), o dia de geração em Brasília.
 * Dado quebrado (sem data utilizável) falha fechando: fora do prazo, para o dono ter de confirmar com a palavra.
 */
export function prazoReembolso(l: { sold_on?: string | null; created_at?: string | null }, agoraMs: number): PrazoReembolso {
  const fora: PrazoReembolso = { base: null, origem: null, ate: null, dentro: false, diasDeAtraso: null };
  let base: string | null = null;
  let origem: OrigemPrazo | null = null;
  if (l.sold_on != null) {
    if (!ehDia(l.sold_on)) return fora;
    base = l.sold_on;
    origem = 'venda';
  } else if (l.created_at) {
    const ms = Date.parse(l.created_at);
    if (!Number.isFinite(ms)) return fora;
    base = diaBrasiliaDe(ms);
    origem = 'geracao';
  } else {
    return fora;
  }
  const ate = somarDias(base, DIAS_REEMBOLSO);
  const diasDeAtraso = diasEntre(ate, diaBrasiliaDe(agoraMs));
  return { base, origem, ate, dentro: diasDeAtraso <= 0, diasDeAtraso };
}

/** Data da venda no corpo de "gerar licença": ausente = hoje; futura, malformada ou muito antiga = erro. */
export function validarDataDaVenda(valor: unknown, agoraMs: number): { ok: true; valor: string } | { ok: false; erro: string } {
  const hoje = diaBrasiliaDe(agoraMs);
  if (valor === undefined || valor === null || valor === '') return { ok: true, valor: hoje };
  if (!ehDia(valor)) return { ok: false, erro: 'Informe a data da venda no formato AAAA-MM-DD.' };
  if (valor > hoje) return { ok: false, erro: 'A data da venda não pode ser no futuro.' };
  if (valor < somarDias(hoje, -MAX_PASSADO_VENDA_DIAS)) return { ok: false, erro: 'A data da venda está longe demais no passado.' };
  return { ok: true, valor };
}
