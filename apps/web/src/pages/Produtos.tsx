import { PackageSearch, Search } from 'lucide-react';
import { Link } from 'react-router';
import { EmBreve } from '@/components/EmBreve';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const FILTROS_RAPIDOS = ['Sem filtro', '💰 Até R$50', '💰 Até R$100', '🔥 +30% OFF', '🔥 +50% OFF'];
const ABAS = ['Todos (0)', 'Pendentes (0)', 'Enviados (0)', 'Falhas (0)'];

export function Produtos() {
  return (
    <>
      <PageHeader titulo="Buscar Produtos" subtitulo="Busque ofertas sob demanda e acompanhe a fila de disparo." />
      <EmBreve fase={3} />

      <Card>
        <CardHeader>
          <CardTitle>Busca manual</CardTitle>
          <CardDescription>A busca usa as categorias, palavras-chave e filtros do grupo.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto]">
            <div className="rounded-md border px-3 py-2 text-sm text-muted-foreground">Grupo de destino*</div>
            <div className="rounded-md border px-3 py-2 text-sm text-muted-foreground">Marketplace: Todos</div>
            <div className="rounded-md border px-3 py-2 text-sm text-muted-foreground">Qtd.: 10</div>
            <Button variant="brand" disabled>
              <Search /> Buscar
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            {FILTROS_RAPIDOS.map((f) => (
              <span key={f} className="rounded-full border px-3 py-1 text-xs text-muted-foreground">
                {f}
              </span>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="mt-6 mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Fila de disparo</h2>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled>
            Limpar enviados
          </Button>
          <Button variant="outline" size="sm" disabled>
            Excluir todos
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <StatCard rotulo="Total na fila" valor={0} />
        <StatCard rotulo="Pendentes" valor={0} />
        <StatCard rotulo="Enviados hoje" valor={0} />
      </div>
      <div className="my-4 flex flex-wrap gap-1 rounded-lg bg-muted p-1 text-sm">
        {ABAS.map((a, i) => (
          <span key={a} className={i === 0 ? 'rounded-md bg-card px-3 py-1.5 font-medium shadow-sm' : 'px-3 py-1.5 text-muted-foreground'}>
            {a}
          </span>
        ))}
      </div>
      <EmptyState
        icone={PackageSearch}
        titulo="Nenhum produto encontrado"
        acao={
          <Button asChild variant="outline">
            <Link to="/automacoes">Configurar automações</Link>
          </Button>
        }
      />
    </>
  );
}
