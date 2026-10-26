import { BriefcaseBusiness } from 'lucide-react';
import { Bloqueado } from '@/components/Bloqueado';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';

export function VisaoBusiness() {
  return (
    <>
      <PageHeader ajuda="visaoBusiness"
        titulo="Visão Business"
        subtitulo="Organize links, campanhas, Meta Ads e monitoramento para descobrir o custo por entrada real."
      />
      <Bloqueado recurso="business">
        <EmptyState
          icone={BriefcaseBusiness}
          titulo="Sem dados no período"
          descricao="Conecte o Meta Ads, crie links inteligentes e ative o monitoramento para ver gasto, cliques, entradas e custo por entrada."
        />
      </Bloqueado>
    </>
  );
}
