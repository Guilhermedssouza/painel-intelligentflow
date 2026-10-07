import { FILTROS_RAPIDOS, marketplaceInfo, type IdFiltroRapido, type Marketplace } from '@intelligentflow/core';
import { Loader2, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { chamarWorker, workerNaoConfigurado } from '@/lib/worker';
import { Mensagem } from '../marketplaces/Mensagem';
import type { Aviso } from '../marketplaces/tipos';
import type { GrupoResumo, RespostaBusca } from './tipos';

/** Busca manual sob demanda (docs/01-ESPECIFICACAO-TELAS.md §5): POST /search no worker. */
export function BuscaManual({ grupos, aoTerminar }: { grupos: GrupoResumo[]; aoTerminar: () => void }) {
  const [grupoId, setGrupoId] = useState('');
  const [loja, setLoja] = useState<'todos' | Marketplace>('todos');
  const [quantidade, setQuantidade] = useState(10);
  const [filtro, setFiltro] = useState<IdFiltroRapido>('sem');
  const [buscando, setBuscando] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [resposta, setResposta] = useState<RespostaBusca | null>(null);

  const grupo = grupos.find((g) => g.id === grupoId);
  useEffect(() => setLoja('todos'), [grupoId]);

  async function buscar() {
    if (!grupo) return;
    setBuscando(true);
    setAviso(null);
    setResposta(null);
    const r = await chamarWorker<RespostaBusca>('/search', { group_id: grupo.id, marketplace: loja, quantidade, filtro_rapido: filtro });
    setBuscando(false);
    if (!r.ok) return setAviso({ tipo: 'erro', texto: r.erro });
    setResposta(r);
    aoTerminar();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Busca manual</CardTitle>
        <CardDescription>A busca usa as categorias, palavras-chave e filtros do grupo.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_7rem_auto] sm:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="busca-grupo">Grupo de destino*</Label>
            <Select id="busca-grupo" value={grupoId} onChange={(e) => setGrupoId(e.target.value)}>
              <option value="">Escolha um grupo</option>
              {grupos.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                  {g.active ? '' : ' (pausado)'}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="busca-loja">Marketplace</Label>
            <Select id="busca-loja" value={loja} onChange={(e) => setLoja(e.target.value as 'todos' | Marketplace)} disabled={!grupo}>
              <option value="todos">Todos</option>
              {grupo?.marketplaces.map((m) => (
                <option key={m} value={m}>
                  {marketplaceInfo(m).nome}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="busca-qtd">Qtd.</Label>
            <Select id="busca-qtd" value={quantidade} onChange={(e) => setQuantidade(Number(e.target.value))}>
              {[10, 20, 50].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </div>
          <Button variant="brand" onClick={buscar} disabled={!grupo || buscando || workerNaoConfigurado}>
            {buscando ? <Loader2 className="animate-spin" /> : <Search />} Buscar
          </Button>
        </div>

        <div className="flex flex-wrap gap-2" role="group" aria-label="Filtros rápidos">
          {FILTROS_RAPIDOS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filtro === f.id}
              onClick={() => setFiltro(f.id)}
              className={cn('rounded-full border px-3 py-1 text-xs transition-colors', filtro === f.id ? 'border-primary bg-primary/10 font-medium text-primary' : 'hover:bg-secondary')}
            >
              {f.rotulo}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Os filtros rápidos apertam as regras do grupo (nunca afrouxam). "Sem filtro" = só as regras do grupo.</p>

        {grupos.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Você ainda não tem grupo.{' '}
            <Link to="/grupos" className="text-primary underline">
              Crie o primeiro em Grupos
            </Link>
            .
          </p>
        )}
        <Mensagem aviso={aviso} />
        {buscando && <p className="text-sm text-muted-foreground">Buscando e filtrando… isso pode levar alguns segundos.</p>}
        {resposta && <ResumoBusca r={resposta} />}
      </CardContent>
    </Card>
  );
}

function ResumoBusca({ r }: { r: RespostaBusca }) {
  return (
    <div className="space-y-3 rounded-lg border bg-muted/40 p-3" data-testid="resumo-busca">
      <div className="grid grid-cols-3 gap-3 text-center">
        {[
          ['Vieram da loja', r.resumo.vieram],
          ['Entraram na fila', r.resumo.entraram],
          ['Descartados', r.resumo.descartados],
        ].map(([rotulo, n]) => (
          <div key={rotulo as string}>
            <p className="text-2xl font-bold tabular-nums">{n}</p>
            <p className="text-xs text-muted-foreground">{rotulo}</p>
          </div>
        ))}
      </div>
      {r.resumo.excedentes > 0 && <p className="text-xs text-muted-foreground">{r.resumo.excedentes} oferta(s) aprovada(s) ficaram de fora porque passaram da quantidade pedida.</p>}
      {r.descartes.length > 0 ? (
        <div>
          <p className="mb-1 text-sm font-medium">Descartados por motivo</p>
          <ul className="space-y-0.5 text-sm">
            {r.descartes.map((d) => (
              <li key={d.chave} className="flex justify-between gap-3">
                <span>{d.rotulo}</span>
                <span className="font-medium tabular-nums">{d.total}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Nenhum descarte.</p>
      )}
      {r.lojas.map((l) => (
        <div key={l.marketplace} className="text-xs text-muted-foreground">
          <p>
            <strong className="text-foreground">{l.nome}:</strong> {l.vieram} vieram, {l.entraram} entraram.
          </p>
          {l.erro && <p className="text-destructive">{l.erro}</p>}
          {l.avisos.map((a) => (
            <p key={a} className="text-warning">
              {a}
            </p>
          ))}
        </div>
      ))}
      {r.sem_acesso.length > 0 && <p className="text-xs text-warning">Não busquei em: {r.sem_acesso.join(', ')} (loja desconectada ou sem acesso).</p>}
    </div>
  );
}
