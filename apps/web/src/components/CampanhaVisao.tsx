import { formatarCentavos, funilCampanha, type Achado, type PontoCampanha, type StatusCampanha, type Tom } from '@intelligentflow/core';
import { CalendarClock, CheckCircle2, CircleDollarSign, Eye, Info, MousePointerClick, PlayCircle, TriangleAlert, UserPlus, XCircle, type LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

type Totais = { gasto_centavos: number; visitas: number | null; botao: number | null; entradas: number; custo_por_entrada_centavos: number | null };

const brDiaCurto = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const numero = (n: number | null) => (n === null ? '—' : n.toLocaleString('pt-BR'));
const taxa = (t: number) => `${t.toString().replace('.', ',')}%`;

export function StatusBadge({ status }: { status: StatusCampanha }) {
  if (status === 'rodando')
    return (
      <Badge variant="success" data-testid="status-campanha">
        <PlayCircle className="size-3" /> Rodando
      </Badge>
    );
  if (status === 'agendada')
    return (
      <Badge variant="secondary" className="gap-1" data-testid="status-campanha">
        <CalendarClock className="size-3" /> Agendada
      </Badge>
    );
  return (
    <Badge variant="outline" className="gap-1" data-testid="status-campanha">
      <CheckCircle2 className="size-3" /> Encerrada
    </Badge>
  );
}

function Cartao({ icone: Icone, rotulo, valor, nota, destaque }: { icone: LucideIcon; rotulo: string; valor: string; nota?: string; destaque?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${destaque ? 'border-primary/40 bg-accent' : 'bg-secondary/60'}`}>
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icone className="size-3.5" /> {rotulo}
      </div>
      <div className="mt-1 text-2xl font-bold tabular-nums leading-none">{valor}</div>
      {nota && <div className="mt-1 text-xs text-muted-foreground">{nota}</div>}
    </div>
  );
}

/** Cinco números, nesta ordem: o caminho do dinheiro até a pessoa. */
export function CartoesResumo({ r }: { r: Totais }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="cartoes-resumo">
      <Cartao icone={CircleDollarSign} rotulo="Gasto" valor={r.gasto_centavos > 0 ? formatarCentavos(r.gasto_centavos) : '—'} nota={r.gasto_centavos > 0 ? undefined : 'ainda não lançado'} />
      <Cartao icone={Eye} rotulo="Visitas" valor={numero(r.visitas)} nota={r.visitas === null ? 'link excluído' : 'abriram o link'} />
      <Cartao icone={UserPlus} rotulo="Entradas" valor={numero(r.entradas)} nota="no grupo" />
      <Cartao
        icone={CircleDollarSign}
        destaque
        rotulo="Custo por entrada"
        valor={r.custo_por_entrada_centavos === null ? '—' : formatarCentavos(r.custo_por_entrada_centavos)}
        nota={r.custo_por_entrada_centavos === null ? (r.gasto_centavos > 0 ? 'sem entradas' : 'falta o gasto') : 'estimado'}
      />
    </div>
  );
}

/** Funil em barras: cada etapa mostra quanto da anterior chegou até ali. */
export function Funil({ r }: { r: Pick<Totais, 'visitas' | 'botao' | 'entradas'> }) {
  const etapas = funilCampanha(r);
  if (etapas.length === 0) return null;
  // Sem visitas, escalar pelo maior número faria 'entraram' parecer a etapa principal: as barras ficam vazias e o número fala.
  const semVisitas = etapas[0]!.valor === 0;
  const maximo = Math.max(1, ...etapas.map((e) => e.valor));
  const icones: Record<string, LucideIcon> = { visitas: Eye, botao: MousePointerClick, entradas: UserPlus };
  return (
    <ol className="space-y-2" data-testid="funil" aria-label="Funil: visitas, cliques no botão, entradas">
      {etapas.map((e) => {
        const Icone = icones[e.id]!;
        return (
          <li key={e.id} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[10rem_1fr_auto]">
            <span className="flex items-center gap-1.5 text-sm">
              <Icone className="size-4 shrink-0 text-muted-foreground" /> {e.rotulo}
            </span>
            <span className="min-w-20 text-right text-sm tabular-nums sm:order-3">
              <strong>{numero(e.valor)}</strong>
              {e.taxaDaAnterior !== null && <span className="ml-1 text-xs text-muted-foreground">({taxa(e.taxaDaAnterior)})</span>}
            </span>
            <div className="col-span-2 h-6 overflow-hidden rounded-md bg-secondary sm:order-2 sm:col-span-1">
              <div className="h-full rounded-md bg-gradient-to-r from-brand-blue to-brand-cyan" style={{ width: semVisitas ? '0%' : `${Math.max(e.valor > 0 ? 2 : 0, (e.valor / maximo) * 100)}%` }} />
            </div>
          </li>
        );
      })}
      <li className="text-xs text-muted-foreground">A porcentagem é sobre a etapa de cima: de quem visitou, quantos clicaram; de quem clicou, quantos entraram.</li>
    </ol>
  );
}

const TOM: Record<Tom, { classe: string; icone: LucideIcon }> = {
  ok: { classe: 'border-success/40 bg-success/10', icone: CheckCircle2 },
  info: { classe: 'border-primary/40 bg-accent', icone: Info },
  atencao: { classe: 'border-warning/50 bg-warning/10', icone: TriangleAlert },
  problema: { classe: 'border-destructive/50 bg-destructive/10', icone: XCircle },
};

/** "O que olhar primeiro": cada achado é uma frase curta e uma explicação de uma linha. */
export function Diagnostico({ achados }: { achados: Achado[] }) {
  if (achados.length === 0) return null;
  return (
    <ul className="space-y-2" data-testid="diagnostico">
      {achados.map((a) => {
        const { classe, icone: Icone } = TOM[a.tom];
        return (
          <li key={a.titulo} className={`flex items-start gap-3 rounded-xl border p-3 ${classe}`}>
            <Icone className="mt-0.5 size-5 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold">{a.titulo}</p>
              <p className="text-sm text-muted-foreground">{a.texto}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Barras lado a lado por dia: visitas, cliques no botão e entradas. Cada dia tem o número escrito, sem depender de cor. */
export function GraficoDiario({ serie }: { serie: PontoCampanha[] }) {
  if (serie.length === 0) return <p className="text-sm text-muted-foreground">A campanha ainda não começou.</p>;
  const maximo = Math.max(1, ...serie.map((p) => Math.max(p.visitas, p.botao, p.entradas)));
  const series = [
    { chave: 'visitas', nome: 'Visitas', classe: 'bg-brand-blue' },
    { chave: 'botao', nome: 'Cliques no botão', classe: 'bg-brand-cyan' },
    { chave: 'entradas', nome: 'Entradas', classe: 'bg-success' },
  ] as const;
  return (
    <div data-testid="grafico-diario">
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {series.map((s) => (
          <span key={s.chave} className="flex items-center gap-1.5">
            <span className={`size-2.5 rounded-sm ${s.classe}`} /> {s.nome}
          </span>
        ))}
      </div>
      <div className="flex h-48 items-end gap-3 overflow-x-auto pb-1" role="img" aria-label={`Por dia: ${serie.map((p) => `${brDiaCurto(p.dia)}: ${p.visitas} visitas, ${p.botao} cliques, ${p.entradas} entradas`).join('; ')}`}>
        {serie.map((p) => (
          <div key={p.dia} className="flex h-full min-w-16 flex-1 flex-col justify-end gap-1">
            <div className="flex flex-1 items-end justify-center gap-1">
              {series.map((s) => (
                <div key={s.chave} className="flex h-full w-1/3 max-w-6 flex-col items-center justify-end">
                  <span className="text-[10px] tabular-nums">{p[s.chave]}</span>
                  <div className={`w-full rounded-t ${s.classe}`} style={{ height: `${(p[s.chave] / maximo) * 100}%`, minHeight: p[s.chave] > 0 ? 3 : 1, opacity: p[s.chave] > 0 ? 1 : 0.3 }} />
                </div>
              ))}
            </div>
            <span className="text-center text-[11px] text-muted-foreground">{brDiaCurto(p.dia)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
