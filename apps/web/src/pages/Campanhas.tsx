import { Target } from 'lucide-react';
import { Bloqueado } from '@/components/Bloqueado';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';

export function Campanhas() {
  return (
    <>
      <PageHeader ajuda="campanhas"
        titulo="Campanhas"
        subtitulo="Vincule campanha, link e grupo para acompanhar o custo por entrada real."
      />
      <Bloqueado recurso="campanhas">
        <EmptyState icone={Target} titulo="Nenhuma campanha criada ainda" />
      </Bloqueado>
    </>
  );
}
