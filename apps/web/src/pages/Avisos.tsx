import { BellRing } from 'lucide-react';
import { EmBreve } from '@/components/EmBreve';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { Badge } from '@/components/ui/badge';

export function Avisos() {
  return (
    <>
      <PageHeader
        titulo="Avisos"
        subtitulo="Alertas automáticos sobre o status das automações e integrações."
        acoes={<Badge variant="destructive">0 críticos</Badge>}
      />
      <EmBreve fase={4} />
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard rotulo="Marketplaces" valor={0} />
        <StatCard rotulo="Grupos ativos" valor={0} />
        <StatCard rotulo="Regras ativas" valor={0} />
      </div>
      <EmptyState icone={BellRing} titulo="Nenhum aviso no momento" />
    </>
  );
}
