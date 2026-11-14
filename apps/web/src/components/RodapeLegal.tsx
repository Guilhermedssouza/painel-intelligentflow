import { DOCUMENTOS_LEGAIS } from '@intelligentflow/core';
import { Link } from 'react-router';
import { cn } from '@/lib/utils';

/** Links para Termos, Privacidade e Contato. Usado nas páginas públicas, no login/cadastro e na barra lateral. */
export function RodapeLegal({ className, aoNavegar }: { className?: string; aoNavegar?: () => void }) {
  return (
    <nav aria-label="Documentos legais" className={cn('flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground', className)}>
      {DOCUMENTOS_LEGAIS.map((d) => (
        <Link key={d.slug} to={d.rota} onClick={aoNavegar} className="hover:text-foreground hover:underline">
          {d.rotulo}
        </Link>
      ))}
    </nav>
  );
}
