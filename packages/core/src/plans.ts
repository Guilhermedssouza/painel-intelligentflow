import type { PlanFeature } from './types';

/** Plano mínimo que libera cada recurso (para o texto do cadeado). Limites reais vêm da tabela `plans`. */
export const PLANO_MINIMO: Record<PlanFeature, string> = {
  transmissao: 'Profissional',
  monitoramento: 'Profissional',
  links: 'Profissional',
  paginas_ponte: 'Premium',
  campanhas: 'Premium',
};

export function temRecurso(features: readonly string[] | null | undefined, recurso: PlanFeature): boolean {
  return !!features && features.includes(recurso);
}
