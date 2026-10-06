import { PLANO_MINIMO, temRecurso, type PlanFeature } from '@intelligentflow/core';
import { Lock } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/button';

/** Envolve telas de plano superior: sem o recurso, mostra o aviso de plano por cima do conteúdo. */
export function Bloqueado({ recurso, children }: { recurso: PlanFeature; children: ReactNode }) {
  const { conta } = useAuth();
  if (temRecurso(conta?.plano?.features, recurso)) return <>{children}</>;
  return (
    <>
      <div className="mb-6 flex flex-col gap-3 rounded-xl border border-primary/40 bg-accent p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <Lock className="mt-0.5 size-5 shrink-0 text-accent-foreground" />
          <div>
            <p className="font-medium">Disponível a partir do plano {PLANO_MINIMO[recurso]}</p>
            <p className="text-sm text-muted-foreground">Faça upgrade para liberar este recurso.</p>
          </div>
        </div>
        <Button asChild variant="brand" size="sm">
          <Link to="/planos">Ver planos</Link>
        </Button>
      </div>
      <div className="pointer-events-none opacity-60 select-none" aria-disabled>
        {children}
      </div>
    </>
  );
}
