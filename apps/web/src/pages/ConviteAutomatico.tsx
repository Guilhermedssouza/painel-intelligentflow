import { UserPlus } from 'lucide-react';
import { EmBreve } from '@/components/EmBreve';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';

export function ConviteAutomatico() {
  return (
    <>
      <PageHeader
        titulo="Convite Automático"
        subtitulo="Agende mensagens de convite para incentivar a divulgação dos seus grupos."
        acoes={
          <Button variant="brand" disabled>
            Salvar configurações
          </Button>
        }
      />
      <EmBreve fase={5} />
      <EmptyState icone={UserPlus} titulo="WhatsApp não conectado ou sem grupos disponíveis." />
    </>
  );
}
