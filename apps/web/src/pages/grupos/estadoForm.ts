// Estado do formulário de grupo: campos de texto (o usuário digita) ↔ corpo do worker (POST /groups).

import {
  grupoNovo,
  precoParaCentavos,
  type CategoriaMl,
  type DadosGrupo,
  type LinhaGrupo,
  type Marketplace,
  type ModoImagem,
  type ModoGrupo,
  type TipoPromocaoMl,
} from '@intelligentflow/core';

export interface EstadoForm {
  name: string;
  marketplaces: Marketplace[];
  mode: ModoGrupo;
  filters_enabled: boolean;
  min_discount_pct: string;
  max_discount_pct: string;
  max_informed_discount_pct: string;
  min_sales: string;
  min_price: string;
  max_price: string;
  min_rating: string;
  min_reviews: string;
  accept_without_discount: boolean;
  ml_categories: CategoriaMl[];
  ml_promotion_type: TipoPromocaoMl;
  ml_require_approval: boolean;
  /** Exigir aprovação antes de enviar (todas as lojas): nada sai sem aprovar na Produção. */
  require_approval: boolean;
  amazon_category: string;
  keywords_required: string;
  keywords_blocked: string;
  max_offers_day: string;
  dedupe_days: string;
  peak_hours: number[];
  extra_texts: Partial<Record<Marketplace, string>>;
  template: string;
  template_preset: string;
  image_mode: ModoImagem;
  ai_copy: boolean;
  destination_ids: string[];
  active: boolean;
}

const txt = (v: number | string | null | undefined) => (v === null || v === undefined ? '' : String(v).replace('.', ','));
const reais = (c: number | null | undefined) => (c === null || c === undefined ? '' : (c / 100).toFixed(2).replace('.', ','));

export function estadoInicial(grupo?: LinhaGrupo, destinos: string[] = []): EstadoForm {
  const g: DadosGrupo = grupo ?? grupoNovo();
  return {
    name: g.name,
    marketplaces: [...g.marketplaces],
    mode: g.mode,
    filters_enabled: g.filters_enabled,
    min_discount_pct: txt(g.min_discount_pct),
    max_discount_pct: txt(g.max_discount_pct),
    max_informed_discount_pct: txt(g.max_informed_discount_pct ?? 70),
    min_sales: txt(g.min_sales),
    min_price: reais(g.min_price_cents),
    max_price: reais(g.max_price_cents),
    min_rating: txt(g.min_rating),
    min_reviews: txt(g.min_reviews),
    accept_without_discount: g.accept_without_discount,
    ml_categories: g.ml_categories ?? [],
    ml_promotion_type: g.ml_promotion_type ?? 'todas',
    ml_require_approval: g.ml_require_approval ?? true,
    require_approval: g.require_approval ?? false,
    amazon_category: g.amazon_category ?? 'all',
    keywords_required: (g.keywords_required ?? []).join(', '),
    keywords_blocked: (g.keywords_blocked ?? []).join(', '),
    max_offers_day: txt(g.max_offers_day),
    dedupe_days: txt(g.dedupe_days),
    peak_hours: [...(g.peak_hours ?? [])],
    extra_texts: { ...(g.extra_texts ?? {}) },
    template: g.template,
    template_preset: g.template_preset ?? 'personalizado',
    image_mode: g.image_mode === 'nenhuma' ? 'nenhuma' : 'foto',
    ai_copy: false,
    destination_ids: destinos,
    active: g.active,
  };
}

const numero = (t: string): number | null | string => {
  const s = t.trim().replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : t; // texto inválido segue como está: o validador mostra o erro
};

/** Preço digitado em reais ("49,90") → centavos; vazio → null; ilegível → texto (o validador recusa). */
const centavos = (t: string): number | null | string => {
  if (t.trim() === '') return null;
  return precoParaCentavos(t) ?? t;
};

/** Estado do formulário → corpo de POST /groups (o worker valida de novo). */
export function paraCorpo(e: EstadoForm): Record<string, unknown> {
  return {
    name: e.name,
    marketplaces: e.marketplaces,
    mode: e.mode,
    filters_enabled: e.filters_enabled,
    min_discount_pct: numero(e.min_discount_pct),
    max_discount_pct: numero(e.max_discount_pct),
    max_informed_discount_pct: numero(e.max_informed_discount_pct),
    min_sales: numero(e.min_sales),
    min_price_cents: centavos(e.min_price),
    max_price_cents: centavos(e.max_price),
    min_rating: numero(e.min_rating),
    min_reviews: numero(e.min_reviews),
    accept_without_discount: e.accept_without_discount,
    ml_categories: e.ml_categories.filter((c) => c.id.trim()),
    ml_promotion_type: e.ml_promotion_type,
    ml_require_approval: e.ml_require_approval,
    amazon_category: e.amazon_category,
    keywords_required: e.keywords_required,
    keywords_blocked: e.keywords_blocked,
    max_offers_day: numero(e.max_offers_day) ?? 10,
    dedupe_days: numero(e.dedupe_days) ?? 7,
    peak_hours: e.peak_hours,
    extra_texts: e.extra_texts,
    template: e.template,
    template_preset: e.template_preset,
    image_mode: e.image_mode,
    ai_copy: false,
    require_approval: e.require_approval,
    active: e.active,
    destination_ids: e.destination_ids,
  };
}
