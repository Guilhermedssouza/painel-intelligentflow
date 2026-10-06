import { Check, Minus } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { Carregando } from '@/components/Carregando';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { supabase } from '@/lib/supabase';
import { useConsulta } from '@/lib/useConsulta';
import { cn } from '@/lib/utils';

interface Plano {
  id: string;
  name: string;
  price_month_cents: number | null;
  price_year_cents: number | null;
  max_groups: number | null;
  max_marketplaces: number | null;
  max_dispatches_day: number | null;
  min_interval_min: number;
  ai_offers_month: number;
  features: string[];
}

const VENDIDOS = ['basico', 'profissional', 'premium'];

const brl = (centavos: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(centavos / 100);

async function carregarPlanos(): Promise<Plano[]> {
  // Preços e limites vêm da tabela plans; nada fixo no código.
  const { data, error } = await supabase.from('plans').select('*').in('id', VENDIDOS).eq('active', true);
  if (error) throw new Error(error.message);
  return (data as Plano[]).sort((a, b) => VENDIDOS.indexOf(a.id) - VENDIDOS.indexOf(b.id));
}

function Item({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className={cn('flex items-start gap-2', !ok && 'text-muted-foreground')}>
      {ok ? <Check className="mt-0.5 size-4 shrink-0 text-success" /> : <Minus className="mt-0.5 size-4 shrink-0" />}
      {children}
    </li>
  );
}

export function Planos() {
  const { conta } = useAuth();
  const [anual, setAnual] = useState(false);
  const { dados: planos, carregando, erro } = useConsulta(carregarPlanos, []);

  return (
    <>
      <PageHeader
        titulo="Planos"
        subtitulo="Teste grátis por 7 dias. Cancele quando quiser."
        acoes={
          <div className="flex gap-1 rounded-lg bg-muted p-1 text-sm">
            <button
              className={cn('rounded-md px-3 py-1.5', !anual && 'bg-card font-medium shadow-sm')}
              onClick={() => setAnual(false)}
            >
              Mensal
            </button>
            <button
              className={cn('rounded-md px-3 py-1.5', anual && 'bg-card font-medium shadow-sm')}
              onClick={() => setAnual(true)}
            >
              Anual <span className="text-success">-20%</span>
            </button>
          </div>
        }
      />
      {conta?.plan_id === 'owner' && (
        <p className="mb-4 text-sm text-muted-foreground">Sua conta está no plano Dono, com todos os recursos liberados.</p>
      )}
      {carregando && <Carregando />}
      {erro && <p className="text-sm text-destructive">Não foi possível carregar os planos: {erro}</p>}
      <div className="grid gap-4 md:grid-cols-3">
        {planos?.map((p) => {
          const mensal = p.price_month_cents ?? 0;
          const anualMes = p.price_year_cents != null ? p.price_year_cents / 12 : mensal * 0.8;
          const atual = conta?.plan_id === p.id;
          const f = (x: string) => p.features.includes(x);
          return (
            <Card key={p.id} className={cn(p.id === 'profissional' && 'border-primary')}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>{p.name}</CardTitle>
                  {atual && <Badge variant="brand">Plano atual</Badge>}
                </div>
                <p className="text-3xl font-bold">
                  {brl(anual ? anualMes : mensal)}
                  <span className="text-sm font-normal text-muted-foreground">/mês</span>
                </p>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-4">
                <ul className="space-y-2 text-sm">
                  <Item ok>{p.max_groups ?? 'Ilimitados'} grupos de disparo</Item>
                  <Item ok>{p.max_marketplaces ?? 'Todos os'} marketplaces</Item>
                  <Item ok>{p.max_dispatches_day ?? 'Ilimitados'} disparos/dia</Item>
                  <Item ok>Intervalo mínimo de {p.min_interval_min >= 60 ? `${p.min_interval_min / 60}h` : `${p.min_interval_min} min`}</Item>
                  <Item ok={f('transmissao')}>Transmissão e Monitoramento</Item>
                  <Item ok={f('ia')}>{f('ia') ? `IA de copies (${p.ai_offers_month.toLocaleString('pt-BR')}/mês)` : 'IA de copies'}</Item>
                  <Item ok={f('links')}>Links, Páginas Ponte, Meta Ads, Campanhas e Business</Item>
                </ul>
                <Button variant={p.id === 'profissional' ? 'brand' : 'outline'} className="mt-auto" disabled>
                  {atual ? 'Plano atual' : 'Assinar (em breve)'}
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </>
  );
}
