import { ExternalLink } from 'lucide-react';
import type { Marketplace } from '@intelligentflow/core';
import { Button } from '@/components/ui/button';

/**
 * Conferência do preço do Mercado Livre: o preço vem do hub de afiliados e nem sempre bate com o da página. Só aparece
 * nos itens do ML (as outras lojas devolvem preço confiável). O link abre a página do produto no navegador do dono.
 */
export function ConferenciaMl({ marketplace, url }: { marketplace: Marketplace; url: string }) {
  if (marketplace !== 'mercadolivre') return null;
  return (
    <div className="space-y-1" data-testid="conferencia-ml">
      <p className="text-xs text-muted-foreground">Preço vindo do Mercado Livre: confira no site antes de aprovar.</p>
      <Button asChild size="sm" variant="outline">
        <a href={url} target="_blank" rel="noopener noreferrer">
          <ExternalLink /> Abrir no ML
        </a>
      </Button>
    </div>
  );
}
