import { MARKETPLACES } from '@intelligentflow/core';
import { Shuffle, Workflow } from 'lucide-react';
import { EmBreve } from '@/components/EmBreve';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function Automacoes() {
  return (
    <>
      <PageHeader
        titulo="Automações"
        subtitulo="Configure busca e disparo automático por marketplace. Um marketplace pode alimentar vários grupos."
      />
      <EmBreve fase={4} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard rotulo="Frescos p/ enviar" valor={0} />
        <StatCard rotulo="Buscados hoje" valor={0} />
        <StatCard rotulo="Último disparo" valor="—" />
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shuffle className="size-5 text-brand-cyan" /> Mix de marketplaces (recomendado)
          </CardTitle>
          <CardDescription>
            Estratégia de rotação aleatória. Em vez de enviar de todas as lojas ao mesmo tempo, o sistema sorteia uma loja por ciclo.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <EmptyState
            icone={Workflow}
            titulo="Nenhum grupo compatível"
            acao={
              <Button variant="outline" disabled>
                Criar grupo
              </Button>
            }
            className="py-8"
          />
        </CardContent>
      </Card>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {MARKETPLACES.map((m) => (
          <Card key={m.id} className="gap-2 py-4">
            <div className="flex items-center justify-between gap-2 px-4">
              <span className="font-medium">{m.nome}</span>
              <Badge variant="secondary">Não conectado</Badge>
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
