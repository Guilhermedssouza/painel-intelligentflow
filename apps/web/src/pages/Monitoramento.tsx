import { TrendingUp } from 'lucide-react';
import { Bloqueado } from '@/components/Bloqueado';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';

export function Monitoramento() {
  return (
    <>
      <PageHeader
        titulo="Monitoramento"
        subtitulo="Acompanhe entradas, saídas, evasão, retenção e crescimento dos grupos."
      />
      <Bloqueado recurso="monitoramento">
        <EmptyState icone={TrendingUp} titulo="Nenhum grupo monitorado ainda" />
      </Bloqueado>
    </>
  );
}
