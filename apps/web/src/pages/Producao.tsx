import { ClipboardCheck } from 'lucide-react';
import { EmBreve } from '@/components/EmBreve';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';

export function Producao() {
  return (
    <>
      <PageHeader titulo="Produção" subtitulo="Revise o que será enviado em cada grupo." />
      <EmBreve fase={5} />
      <EmptyState
        icone={ClipboardCheck}
        titulo="Nada para revisar agora"
        descricao="Quando houver ofertas na fila, cada grupo aparece aqui em uma coluna com os próximos envios já montados, para aprovar, pular, editar ou reordenar."
      />
    </>
  );
}
