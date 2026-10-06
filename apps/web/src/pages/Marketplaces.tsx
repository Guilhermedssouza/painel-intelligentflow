import { MARKETPLACES, type MarketplaceStatus } from '@intelligentflow/core';
import { ShieldCheck } from 'lucide-react';
import { EmBreve } from '@/components/EmBreve';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { supabase } from '@/lib/supabase';
import { useConsulta } from '@/lib/useConsulta';

const ROTULO_STATUS: Record<MarketplaceStatus, { texto: string; variante: 'secondary' | 'success' | 'destructive' | 'warning' }> = {
  nao_configurado: { texto: 'NÃO CONFIGURADO', variante: 'secondary' },
  conectado: { texto: 'CONECTADO', variante: 'success' },
  erro: { texto: 'ERRO', variante: 'destructive' },
  manutencao: { texto: 'EM MANUTENÇÃO', variante: 'warning' },
};

async function carregarStatus(): Promise<Record<string, MarketplaceStatus>> {
  // A view marketplace_status nunca expõe os campos cifrados.
  const { data, error } = await supabase.from('marketplace_status').select('marketplace, status');
  if (error) throw new Error(error.message);
  return Object.fromEntries((data ?? []).map((l) => [l.marketplace, l.status as MarketplaceStatus]));
}

export function Marketplaces() {
  const { dados } = useConsulta(carregarStatus, []);
  const conectados = Object.values(dados ?? {}).filter((s) => s === 'conectado').length;

  return (
    <>
      <PageHeader
        titulo="Marketplaces"
        subtitulo={
          <>
            Configure suas credenciais de afiliado.{' '}
            <span className="font-medium text-foreground">
              {conectados} de {MARKETPLACES.length} conectados
            </span>
          </>
        }
      />
      <EmBreve fase={3} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {MARKETPLACES.map((m) => {
          const status = ROTULO_STATUS[dados?.[m.id] ?? 'nao_configurado'];
          return (
            <Card key={m.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle>{m.nome}</CardTitle>
                  <div className="flex flex-wrap justify-end gap-1">
                    {m.experimental && <Badge variant="warning">Experimental</Badge>}
                    <Badge variant={status.variante}>{status.texto}</Badge>
                  </div>
                </div>
                <CardDescription>{m.credencial}</CardDescription>
              </CardHeader>
              <CardContent className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <ShieldCheck className="size-3.5" /> Criptografado com AES-256-GCM
              </CardContent>
              <CardFooter className="mt-auto">
                <Button variant="outline" className="w-full" disabled title="Disponível na Fase 3">
                  Configurar marketplace
                </Button>
              </CardFooter>
            </Card>
          );
        })}
      </div>
    </>
  );
}
