import { Link } from 'react-router';
import { EmptyState } from '@/components/EmptyState';
import { Button } from '@/components/ui/button';

export function NaoEncontrada() {
  return (
    <EmptyState
      titulo="Página não encontrada"
      descricao="O endereço não existe ou mudou de lugar."
      acao={
        <Button asChild variant="outline">
          <Link to="/">Ir para o Dashboard</Link>
        </Button>
      }
    />
  );
}
