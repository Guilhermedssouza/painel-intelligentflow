import type { LinhaFila, LinhaGrupo } from '@intelligentflow/core';

export type ItemFila = LinhaFila;
export type GrupoResumo = Pick<LinhaGrupo, 'id' | 'name' | 'marketplaces' | 'template' | 'extra_texts' | 'max_offers_day' | 'image_mode' | 'active' | 'require_approval' | 'ml_require_approval'>;

export interface DescarteBusca {
  chave: string;
  rotulo: string;
  total: number;
}

export interface RespostaBusca {
  resumo: { vieram: number; entraram: number; descartados: number; excedentes: number };
  descartes: DescarteBusca[];
  lojas: { marketplace: string; nome: string; vieram: number; entraram: number; erro: string | null; avisos: string[]; descartes: DescarteBusca[] }[];
  sem_acesso: string[];
}
