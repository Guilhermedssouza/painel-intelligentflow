import { Link2 } from 'lucide-react';
import { Bloqueado } from '@/components/Bloqueado';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';

export function LinksInteligentes() {
  return (
    <>
      <PageHeader titulo="Links Inteligentes" subtitulo="Crie campanhas, links rastreáveis e acompanhe seus acessos." />
      <Bloqueado recurso="links">
        <EmptyState icone={Link2} titulo="Nenhum link criado ainda" />
      </Bloqueado>
    </>
  );
}
