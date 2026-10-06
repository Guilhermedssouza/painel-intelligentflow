import { cn } from '@/lib/utils';

/** Wordmark em texto, sem ícone. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('text-lg font-extrabold tracking-tight', className)}>
      Intelligent<span className="text-brand-gradient">Flow</span>
    </span>
  );
}
