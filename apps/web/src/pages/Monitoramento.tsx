import { PERIODOS_MONITORAMENTO, type ResumoMonitoramento, type Retencao } from '@intelligentflow/core';
import { LogIn, LogOut, Percent, TrendingUp, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Bloqueado } from '@/components/Bloqueado';
import { Carregando } from '@/components/Carregando';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useConsulta } from '@/lib/useConsulta';
import { cn } from '@/lib/utils';
import { chamarWorker, workerNaoConfigurado } from '@/lib/worker';

interface Grupo {
  id: string;
  name: string | null;
  participants: number | null;
  active: boolean;
}

interface Resposta {
  grupos: Grupo[];
  destination_id: string | null;
  resumo: (ResumoMonitoramento & { eventosTruncados: boolean }) | null;
}

const pct = (v: number | null) => (v === null ? '—' : `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
const ret = (r: Retencao | null) => (r ? pct(r.taxa) : '—');

/** Barras por dia; com 30 dias mostra o rótulo de 5 em 5 para caber no celular. */
function Barras({ pontos, cor, unidade }: { pontos: { dia: string; rotulo: string; valor: number | null }[]; cor: string; unidade: string }) {
  const max = Math.max(1, ...pontos.map((p) => p.valor ?? 0));
  const passo = pontos.length > 10 ? 5 : 1;
  return (
    <div className="flex h-40 items-end gap-0.5 sm:gap-1" role="img" aria-label={`${unidade} por dia: ${pontos.map((p) => `${p.rotulo} ${p.valor ?? 'sem dado'}`).join(', ')}`}>
      {pontos.map((p, i) => (
        <div key={p.dia} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${p.rotulo}: ${p.valor ?? 'sem dado'}`}>
          {pontos.length <= 10 && <span className="text-xs font-medium tabular-nums">{p.valor ?? '—'}</span>}
          <div className={cn('w-full rounded-t', cor)} style={{ height: `${((p.valor ?? 0) / max) * 100}%`, minHeight: (p.valor ?? 0) > 0 ? 3 : 2, opacity: (p.valor ?? 0) > 0 ? 1 : 0.25 }} />
          <span className={cn('text-[10px] text-muted-foreground', (pontos.length - 1 - i) % passo !== 0 && 'invisible')}>{p.rotulo}</span>
        </div>
      ))}
    </div>
  );
}

function Conteudo() {
  const [dias, setDias] = useState<number>(7);
  const [grupoId, setGrupoId] = useState<string | null>(null);
  const { dados, carregando, erro } = useConsulta(async () => {
    const r = await chamarWorker<Resposta>('/monitoramento/resumo', { destination_id: grupoId ?? undefined, dias });
    if (!r.ok) throw new Error(r.erro);
    return r;
  }, [grupoId, dias]);

  if (workerNaoConfigurado) return <p className="text-sm text-destructive">O endereço do worker (VITE_WORKER_URL) não está configurado no painel.</p>;
  if (carregando && !dados) return <Carregando />;
  if (erro) return <p className="text-sm text-destructive">Não foi possível carregar: {erro}</p>;
  if (!dados || dados.grupos.length === 0 || !dados.resumo) {
    return (
      <EmptyState
        icone={TrendingUp}
        titulo="Nenhum grupo de WhatsApp ainda. Adicione um grupo em Grupos (por link de convite) para acompanhar entradas e saídas."
      />
    );
  }

  const r = dados.resumo;
  const semMovimento = r.entradas === 0 && r.saidas === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1 space-y-1.5 sm:max-w-sm">
          <Label htmlFor="mon-grupo">Grupo</Label>
          <Select id="mon-grupo" value={dados.destination_id ?? ''} onChange={(e) => setGrupoId(e.target.value)}>
            {dados.grupos.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name ?? 'Grupo sem nome'}
                {g.active ? '' : ' (inativo)'}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex gap-1" role="group" aria-label="Período">
          {PERIODOS_MONITORAMENTO.map((d) => (
            <Button key={d} size="sm" variant={dias === d ? 'brand' : 'outline'} aria-pressed={dias === d} onClick={() => setDias(d)}>
              {d} dias
            </Button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard rotulo="Participantes" valor={r.participantes ?? '—'} icone={Users} />
        <StatCard rotulo={`Entradas (${r.dias} dias)`} valor={r.entradas} icone={LogIn} />
        <StatCard rotulo={`Saídas (${r.dias} dias)`} valor={r.saidas} icone={LogOut} />
        <StatCard rotulo="Saldo" valor={r.saldo > 0 ? `+${r.saldo}` : r.saldo} icone={TrendingUp} />
        <StatCard rotulo="Evasão no período" valor={pct(r.evasao)} icone={Percent} />
        <StatCard rotulo="Retenção D7 / D30" valor={`${ret(r.retencaoD7)} / ${ret(r.retencaoD30)}`} icone={Percent} />
      </div>

      <Card className="space-y-6 p-4">
        <div>
          <h3 className="mb-2 text-sm font-medium">Participantes por dia</h3>
          <Barras pontos={r.serie.map((p) => ({ dia: p.dia, rotulo: p.rotulo, valor: p.participantes }))} cor="bg-primary" unidade="Participantes" />
        </div>
        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <h3 className="mb-2 text-sm font-medium">Entradas por dia</h3>
            <Barras pontos={r.serie.map((p) => ({ dia: p.dia, rotulo: p.rotulo, valor: p.entradas }))} cor="bg-success" unidade="Entradas" />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-medium">Saídas por dia</h3>
            <Barras pontos={r.serie.map((p) => ({ dia: p.dia, rotulo: p.rotulo, valor: p.saidas }))} cor="bg-destructive" unidade="Saídas" />
          </div>
        </div>
        {semMovimento && <p className="text-sm text-muted-foreground">Nenhuma entrada ou saída registrada neste período.</p>}
        {r.eventosTruncados && <p className="text-xs text-warning">Muitos eventos: o cálculo usou só os 20 mil mais recentes.</p>}
      </Card>

      <div className="space-y-1 text-xs text-muted-foreground">
        <p>
          A contagem começa quando o monitoramento foi ligado: entradas e saídas anteriores não aparecem. O número do bot precisa estar no grupo
          (não precisa ser admin). Participantes é atualizado de hora em hora.
        </p>
        <p>
          <strong>Evasão</strong>: saídas do período divididas pelos participantes no começo do período. <strong>Retenção D7/D30</strong>: das pessoas que entraram há
          pelo menos 7 (ou 30) dias, quantas não saíram nesses 7 (ou 30) dias
          {r.retencaoD7 ? ` (base D7: ${r.retencaoD7.base})` : ''}
          {r.retencaoD30 ? ` (base D30: ${r.retencaoD30.base})` : ''}. É aproximada: o WhatsApp às vezes identifica a mesma pessoa de jeitos
          diferentes.
        </p>
        <p>
          Guardamos só um código de cada participante, nunca o número. Grupos são os mesmos de <Link to="/grupos" className="underline">Grupos</Link>.
        </p>
      </div>
    </div>
  );
}

export function Monitoramento() {
  return (
    <>
      <PageHeader ajuda="monitoramento" titulo="Monitoramento" subtitulo="Acompanhe entradas, saídas, evasão, retenção e crescimento dos grupos." />
      <Bloqueado recurso="monitoramento">
        <Conteudo />
      </Bloqueado>
    </>
  );
}
