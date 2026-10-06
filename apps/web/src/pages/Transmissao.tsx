import { Radio } from 'lucide-react';
import { Bloqueado } from '@/components/Bloqueado';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';

export function Transmissao() {
  return (
    <>
      <PageHeader
        titulo="Transmissão"
        subtitulo="Programe avisos rápidos, recados e cupons relâmpago para todos os seus grupos de uma vez."
      />
      <Bloqueado recurso="transmissao">
        <EmptyState icone={Radio} titulo="Nenhuma transmissão criada ainda" />
      </Bloqueado>
    </>
  );
}
