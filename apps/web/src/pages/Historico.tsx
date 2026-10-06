import { History } from 'lucide-react';
import { EmBreve } from '@/components/EmBreve';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';

export function Historico() {
  return (
    <>
      <PageHeader titulo="Histórico" subtitulo="Todas as ofertas enviadas." />
      <EmBreve fase={3} />
      <EmptyState icone={History} titulo="Nenhum disparo ainda — configure um grupo e faça um disparo manual." />
    </>
  );
}
