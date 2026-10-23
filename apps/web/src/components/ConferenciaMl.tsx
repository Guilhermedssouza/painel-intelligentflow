import { ExternalLink } from 'lucide-react';
import type { Marketplace } from '@intelligentflow/core';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

/**
 * Conferência do preço do Mercado Livre: o preço vem do hub de afiliados e nem sempre bate com o da página. Só aparece
 * nos itens do ML (as outras lojas devolvem preço confiável). O link abre a página do produto no navegador do dono.
 *
 * Item de CATÁLOGO (`catalogo`): o link de afiliado abre o catálogo com o vencedor da compra, que pode ser outro vendedor
 * com outro preço. Mostra o selo e "Abrir anúncio" com o MESMO link que o cliente recebe (`linkAfiliado`); esse item só
 * sai depois de aprovado, mesmo no modo automático.
 */
export function ConferenciaMl({ marketplace, url, catalogo = false, linkAfiliado }: { marketplace: Marketplace; url: string; catalogo?: boolean; linkAfiliado?: string | null }) {
  if (marketplace !== 'mercadolivre') return null;
  const aberto = catalogo ? (linkAfiliado || url) : url;
  return (
    <div className="space-y-1" data-testid="conferencia-ml">
      {catalogo && (
        <Badge variant="warning" data-testid="selo-catalogo">
          Catálogo: confira o preço
        </Badge>
      )}
      <p className="text-xs text-muted-foreground">
        {catalogo ? 'O link abre o catálogo com o vencedor da compra, que pode ser outro vendedor e outro preço. Confira antes de aprovar.' : 'Preço vindo do Mercado Livre: confira no site antes de aprovar.'}
      </p>
      <Button asChild size="sm" variant="outline">
        <a href={aberto} target="_blank" rel="noopener noreferrer">
          <ExternalLink /> {catalogo ? 'Abrir anúncio' : 'Abrir no ML'}
        </a>
      </Button>
    </div>
  );
}
