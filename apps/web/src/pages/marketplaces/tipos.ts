import type { Marketplace, MarketplaceStatus } from '@intelligentflow/core';

/** Linha da view marketplace_status (nunca traz o segredo, só "configured"). */
export interface StatusLoja {
  marketplace: Marketplace;
  public_fields: Record<string, string> | null;
  status: MarketplaceStatus;
  last_test_at: string | null;
  last_test_ok: boolean | null;
  last_error: string | null;
  updated_at: string | null;
  configured: boolean;
}

export type Aviso = { tipo: 'ok' | 'erro'; texto: string } | null;
