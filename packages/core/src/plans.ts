import type { PlanFeature } from './types';

/** Plano mínimo que libera cada recurso (para o texto do cadeado). Limites reais vêm da tabela `plans`. */
export const PLANO_MINIMO: Record<PlanFeature, string> = {
  transmissao: 'Profissional',
  monitoramento: 'Profissional',
  ia: 'Profissional',
  links: 'Premium',
  paginas_ponte: 'Premium',
  meta_ads: 'Premium',
  campanhas: 'Premium',
  business: 'Premium',
};

export function temRecurso(features: readonly string[] | null | undefined, recurso: PlanFeature): boolean {
  return !!features && features.includes(recurso);
}
