import { Link2, Search } from 'lucide-react';
import { EmBreve } from '@/components/EmBreve';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function Disparar() {
  return (
    <>
      <PageHeader titulo="Disparo manual" subtitulo="Cole a URL de um produto e dispare para seus grupos agora." />
      <EmBreve fase={5} />
      <div className="mb-6 flex flex-col gap-2 sm:flex-row">
        <Input placeholder="https://..." disabled />
        <Button variant="brand" disabled>
          <Search /> Buscar
        </Button>
      </div>
      <EmptyState
        icone={Link2}
        titulo="Cole a URL de um produto para começar"
        descricao="Suportado: Amazon · Shopee · AliExpress · KaBuM"
      />
    </>
  );
}
