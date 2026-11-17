import { LOJAS_DISPONIVEIS, marketplaceInfo, montarSuporte, PLANO_MINIMO, type PlanFeature } from '@intelligentflow/core';
import { Check, Minus } from 'lucide-react';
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
  max_groups: number | null;
  max_marketplaces: number | null;
  max_dispatches_day: number | null;
  min_interval_min: number;
  features: string[];
}

const VENDIDOS = ['basico', 'profissional', 'premium'];

/** Um item por recurso, no texto que o menu usa. O que o plano não tem aparece riscado, com o plano que libera. */
const RECURSOS: { id: PlanFeature; rotulo: string }[] = [
  { id: 'transmissao', rotulo: 'Transmissão' },
  { id: 'monitoramento', rotulo: 'Monitoramento' },
  { id: 'links', rotulo: 'Links Inteligentes' },
  { id: 'paginas_ponte', rotulo: 'Páginas Ponte' },
  { id: 'campanhas', rotulo: 'Campanhas' },
];

async function carregarPlanos(): Promise<Plano[]> {
  // Só limites e recursos vêm da tabela plans. Preço NÃO é lido nem mostrado: está adiado até medir o uso do servidor.
  const { data, error } = await supabase
    .from('plans')
    .select('id, name, max_groups, max_marketplaces, max_dispatches_day, min_interval_min, features')
    .in('id', VENDIDOS)
    .eq('active', true);
  if (error) throw new Error(error.message);
  return (data as Plano[]).sort((a, b) => VENDIDOS.indexOf(a.id) - VENDIDOS.indexOf(b.id));
}

function Item({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className={cn('flex items-start gap-2', !ok && 'text-muted-foreground')}>
      {ok ? <Check className="mt-0.5 size-4 shrink-0 text-success" /> : <Minus className="mt-0.5 size-4 shrink-0" />}
      <span>{children}</span>
    </li>
  );
}

const intervalo = (min: number) => (min >= 60 && min % 60 === 0 ? `${min / 60} h` : `${min} min`);
const nomesDasLojas = LOJAS_DISPONIVEIS.map((l) => marketplaceInfo(l).nomeCurto).join(', ');

export function Planos() {
  const { conta } = useAuth();
  const { dados: planos, carregando, erro } = useConsulta(carregarPlanos, []);
  const contratar = montarSuporte(import.meta.env.VITE_SUPORTE_WHATSAPP, 'Olá, quero contratar um plano do IntelligentFlow.').link;

  return (
    <>
      <PageHeader titulo="Planos" subtitulo="Garantia de 7 dias: se não gostar, devolvemos o valor pago." />
      {conta?.plan_id === 'owner' && (
        <p className="mb-4 text-sm text-muted-foreground">Sua conta está no plano Dono, com todos os recursos liberados.</p>
      )}
      <p className="mb-4 text-sm text-muted-foreground">
        Os valores dos planos serão informados por WhatsApp na contratação.
      </p>
      {carregando && <Carregando />}
      {erro && <p className="text-sm text-destructive">Não foi possível carregar os planos: {erro}</p>}
      <div className="grid gap-4 md:grid-cols-3">
        {planos?.map((p) => {
          const atual = conta?.plan_id === p.id;
          return (
            <Card key={p.id} className={cn(p.id === 'profissional' && 'border-primary')}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>{p.name}</CardTitle>
                  {atual && <Badge variant="brand">Plano atual</Badge>}
                </div>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-4">
                <ul className="space-y-2 text-sm">
                  <Item ok>{p.max_groups ?? 'Ilimitados'} grupos de disparo</Item>
                  <Item ok>
                    {p.max_marketplaces === null
                      ? `Todas as lojas disponíveis (hoje ${LOJAS_DISPONIVEIS.length})`
                      : `Até ${p.max_marketplaces} ${p.max_marketplaces === 1 ? 'loja' : 'lojas'}`}
                  </Item>
                  <Item ok>{p.max_dispatches_day === null ? 'Disparos sem limite diário' : `Até ${p.max_dispatches_day} disparos por dia`}</Item>
                  <Item ok>Rodadas a cada {intervalo(p.min_interval_min)} no mínimo</Item>
                  {RECURSOS.map((r) => {
                    const tem = p.features.includes(r.id);
                    return (
                      <Item key={r.id} ok={tem}>
                        {r.rotulo}
                        {!tem && <span className="text-xs"> (a partir do {PLANO_MINIMO[r.id]})</span>}
                      </Item>
                    );
                  })}
                </ul>
                {atual ? (
                  <Button variant="outline" className="mt-auto" disabled>
                    Plano atual
                  </Button>
                ) : (
                  <Button asChild variant={p.id === 'profissional' ? 'brand' : 'outline'} className="mt-auto">
                    <a href={contratar} target="_blank" rel="noreferrer">
                      Contratar pelo WhatsApp
                    </a>
                  </Button>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
      <p className="mt-4 text-xs text-muted-foreground">
        Lojas disponíveis hoje: {nomesDasLojas}. Outras entram aos poucos, sem custo extra. O Mercado Livre usa a sessão do seu
        navegador, que expira e precisa ser renovada de tempos em tempos.
      </p>
    </>
  );
}
