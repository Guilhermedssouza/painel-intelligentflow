import { BookOpen, Plus, Users } from 'lucide-react';
import { EmBreve } from '@/components/EmBreve';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';

export function Grupos() {
  return (
    <>
      <PageHeader
        titulo="Grupos de Disparo"
        subtitulo="Configure regras de disparo, limites diários, automações e comissões."
        acoes={
          <>
            <Button variant="outline" disabled>
              <BookOpen /> Guia de Filtros
            </Button>
            <Button variant="brand" disabled>
              <Plus /> Novo grupo
            </Button>
          </>
        }
      />
      <EmBreve fase={3} />
      <EmptyState
        icone={Users}
        titulo="Nenhum grupo criado ainda"
        acao={
          <Button variant="brand" disabled>
            Criar o primeiro grupo
          </Button>
        }
      />
    </>
  );
}
