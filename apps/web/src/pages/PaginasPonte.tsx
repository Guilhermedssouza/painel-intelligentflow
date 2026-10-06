import { PanelsTopLeft } from 'lucide-react';
import { Bloqueado } from '@/components/Bloqueado';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';

export function PaginasPonte() {
  return (
    <>
      <PageHeader titulo="Páginas Ponte" subtitulo="Personalize a página exibida antes do grupo." />
      <Bloqueado recurso="paginas_ponte">
        <EmptyState icone={PanelsTopLeft} titulo="Nenhuma página ponte criada ainda" />
      </Bloqueado>
    </>
  );
}
