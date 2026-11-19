// Limites do plano aplicados no SERVIDOR (Fase 10, parte de código — 30/10/2026). Antes só a tela esmaecia os recursos e
// nada limitava grupos, lojas, intervalo ou disparos. Valores vêm da tabela `plans`; null = ilimitado.

import { PLANO_MINIMO } from './plans';
import type { PlanFeature } from './types';

export interface LimitesPlano {
  nome: string;
  max_groups: number | null;
  max_marketplaces: number | null;
  max_dispatches_day: number | null;
  min_interval_min: number;
  features: readonly string[];
}

/** Plano usado quando a conta não tem plano válido (dado quebrado): o mais restrito, nunca o ilimitado. */
export const PLANO_RESTRITO: LimitesPlano = {
  // Aparece em mensagens ao cliente quando o plano da conta não é encontrado: não pode prometer um teste que não existe.
  nome: 'Restrito',
  max_groups: 1,
  max_marketplaces: 1,
  max_dispatches_day: 50,
  min_interval_min: 60,
  features: [],
};

export type ResultadoLimite = { ok: true } | { ok: false; erro: string };

const ok: ResultadoLimite = { ok: true };
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export function podeCriarGrupo(p: LimitesPlano, gruposAtuais: number): ResultadoLimite {
  if (p.max_groups === null || gruposAtuais < p.max_groups) return ok;
  return { ok: false, erro: `Seu plano ${p.nome} permite ${plural(p.max_groups, 'grupo de disparo', 'grupos de disparo')}. Exclua um grupo ou mude de plano.` };
}

/** Reconectar ou testar uma loja que já está na conta sempre pode; o limite vale para loja NOVA. */
export function podeConectarLoja(p: LimitesPlano, lojasDaConta: readonly string[], loja: string): ResultadoLimite {
  if (p.max_marketplaces === null || lojasDaConta.includes(loja)) return ok;
  if (new Set(lojasDaConta).size < p.max_marketplaces) return ok;
  return { ok: false, erro: `Seu plano ${p.nome} permite ${plural(p.max_marketplaces, 'marketplace', 'marketplaces')}. Remova um em Marketplaces ou mude de plano.` };
}

export function podeUsarIntervalo(p: LimitesPlano, intervaloMin: number): ResultadoLimite {
  if (intervaloMin >= p.min_interval_min) return ok;
  const min = p.min_interval_min >= 60 && p.min_interval_min % 60 === 0 ? `${p.min_interval_min / 60} h` : `${p.min_interval_min} min`;
  return { ok: false, erro: `Seu plano ${p.nome} permite rodadas a cada ${min} no mínimo.` };
}

/** Quantos posts (um por destino) a conta ainda pode mandar hoje. Infinity = ilimitado. */
export function disparosRestantesHoje(p: LimitesPlano, enviadosHoje: number): number {
  if (p.max_dispatches_day === null) return Infinity;
  return Math.max(0, p.max_dispatches_day - enviadosHoje);
}

export function mensagemLimiteDiario(p: LimitesPlano): string {
  return `Limite de ${p.max_dispatches_day} disparos por dia do plano ${p.nome} atingido; o resto sai amanhã.`;
}

export function podeUsarRecurso(p: LimitesPlano, recurso: PlanFeature): ResultadoLimite {
  if (p.features.includes(recurso)) return ok;
  return { ok: false, erro: `Disponível a partir do plano ${PLANO_MINIMO[recurso]}.` };
}

/**
 * Que recurso de plano a rota do painel exige. Só CRIAR/EDITAR/USAR é bloqueado: listar, ver e excluir continuam,
 * para quem baixou de plano poder limpar o que tinha. Links e páginas já criados continuam funcionando para o público.
 */
export function recursoDaRota(metodo: string, caminho: string): PlanFeature | null {
  const m = metodo.toUpperCase();
  if (m !== 'POST') return null;
  if (caminho === '/transmissoes') return 'transmissao';
  if (caminho === '/monitoramento/resumo') return 'monitoramento';
  if (caminho === '/links' || /^\/links\/[^/]+$/.test(caminho)) return 'links';
  if (caminho === '/paginas-ponte' || caminho === '/imagens-ponte' || /^\/paginas-ponte\/[^/]+$/.test(caminho)) return 'paginas_ponte';
  if (caminho === '/campanhas' || /^\/campanhas\/[^/]+$/.test(caminho) || /^\/campanhas\/[^/]+\/gastos$/.test(caminho)) return 'campanhas';
  return null;
}
