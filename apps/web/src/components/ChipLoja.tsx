import { marketplaceInfo, type Marketplace } from '@intelligentflow/core';
import { cn } from '@/lib/utils';

/** Cor de cada loja vem do token CSS --loja-<id> (src/index.css). */
export const corDaLoja = (m: Marketplace) => `var(--loja-${m})`;

export function ChipLoja({ marketplace, className }: { marketplace: Marketplace; className?: string }) {
  return (
    <span
      className={cn('inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap text-white', className)}
      style={{ backgroundColor: corDaLoja(marketplace) }}
    >
      {marketplaceInfo(marketplace).nome}
    </span>
  );
}
