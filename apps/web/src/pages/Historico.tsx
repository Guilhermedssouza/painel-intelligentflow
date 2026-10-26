import { MARKETPLACES, ORIGENS_ITEM, ROTULO_ORIGEM } from '@intelligentflow/core';
import { ChevronLeft, ChevronRight, ExternalLink, History, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ChipLoja } from '@/components/ChipLoja';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { formatarDataHora, inicioDoDiaBrasilia } from '@/lib/datas';
import { chamarWorker } from '@/lib/worker';
import { carregarGruposResumo } from './produtos/dados';
import type { GrupoResumo } from './produtos/tipos';

interface Linha {
  id: string;
  created_at: string;
  title: string | null;
  marketplace: string | null;
  channel: 'whatsapp' | 'telegram';
  status: 'enviado' | 'falhou';
  error: string | null;
  affiliate_url: string | null;
  source: string | null;
  grupo: string | null;
  destino: string | null;
}

interface Pagina {
  total: number;
  paginas: number;
  linhas: Linha[];
}

const PERIODOS = [
  { id: 'hoje', rotulo: 'Hoje', dias: 0 },
  { id: '7d', rotulo: 'Últimos 7 dias', dias: 6 },
  { id: '30d', rotulo: 'Últimos 30 dias', dias: 29 },
  { id: 'tudo', rotulo: 'Todo o período', dias: null },
] as const;

/** Histórico (docs/01-ESPECIFICACAO-TELAS.md §17): um disparo por linha (um por destino), paginado no servidor. */
export function Historico() {
  const [periodo, setPeriodo] = useState<(typeof PERIODOS)[number]['id']>('7d');
  const [loja, setLoja] = useState('');
  const [grupo, setGrupo] = useState('');
  const [status, setStatus] = useState('');
  const [origem, setOrigem] = useState('');
  const [pagina, setPagina] = useState(1);
  const [grupos, setGrupos] = useState<GrupoResumo[]>([]);
  const [dados, setDados] = useState<Pagina | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    carregarGruposResumo().then(setGrupos).catch(() => undefined);
  }, []);

  // Mudou um filtro: volta para a página 1.
  useEffect(() => setPagina(1), [periodo, loja, grupo, status, origem]);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    const dias = PERIODOS.find((p) => p.id === periodo)!.dias;
    void chamarWorker<Pagina>('/history', {
      de: dias === null ? undefined : inicioDoDiaBrasilia(dias),
      marketplace: loja || undefined,
      group_id: grupo || undefined,
      status: status || undefined,
      origem: origem || undefined,
      pagina,
      por_pagina: 25,
    }).then((r) => {
      if (!vivo) return;
      setCarregando(false);
      if (!r.ok) return setErro(r.erro);
      setErro(null);
      setDados(r);
    });
    return () => {
      vivo = false;
    };
  }, [periodo, loja, grupo, status, origem, pagina]);

  return (
    <>
      <PageHeader ajuda="historico" titulo="Histórico" subtitulo="Todas as ofertas enviadas." />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="space-y-1.5">
          <Label htmlFor="h-periodo">Período</Label>
          <Select id="h-periodo" value={periodo} onChange={(e) => setPeriodo(e.target.value as typeof periodo)}>
            {PERIODOS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.rotulo}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="h-loja">Loja</Label>
          <Select id="h-loja" value={loja} onChange={(e) => setLoja(e.target.value)}>
            <option value="">Todas</option>
            {MARKETPLACES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nome}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="h-grupo">Grupo de disparo</Label>
          <Select id="h-grupo" value={grupo} onChange={(e) => setGrupo(e.target.value)}>
            <option value="">Todos</option>
            {grupos.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="h-status">Status</Label>
          <Select id="h-status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Todos</option>
            <option value="enviado">Enviado</option>
            <option value="falhou">Falhou</option>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="h-origem">Origem</Label>
          <Select id="h-origem" value={origem} onChange={(e) => setOrigem(e.target.value)}>
            <option value="">Todas</option>
            {ORIGENS_ITEM.map((o) => (
              <option key={o} value={o}>
                {ROTULO_ORIGEM[o]}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {erro && <p className="mb-3 text-sm text-destructive">Não consegui carregar o histórico: {erro}</p>}
      {!dados && carregando && <p className="text-sm text-muted-foreground">Carregando…</p>}

      {dados && dados.total === 0 && (
        <EmptyState
          icone={History}
          titulo="Nenhum disparo ainda — configure um grupo e faça um disparo manual."
          descricao={loja || grupo || status || origem || periodo !== 'tudo' ? 'Se você já enviou algo, tente ampliar o período ou limpar os filtros.' : undefined}
          acao={
            <Button asChild variant="outline">
              <Link to="/grupos">Ir para Grupos</Link>
            </Button>
          }
        />
      )}

      {dados && dados.total > 0 && (
        <>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full min-w-[56rem] text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="px-3 py-2 font-medium">Data/hora</th>
                  <th className="px-3 py-2 font-medium">Produto</th>
                  <th className="px-3 py-2 font-medium">Loja</th>
                  <th className="px-3 py-2 font-medium">Grupo</th>
                  <th className="px-3 py-2 font-medium">Destino</th>
                  <th className="px-3 py-2 font-medium">Origem</th>
                  <th className="px-3 py-2 font-medium">Canal</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Link</th>
                </tr>
              </thead>
              <tbody className={carregando ? 'opacity-60' : ''}>
                {dados.linhas.map((l) => (
                  <tr key={l.id} className="border-b align-top last:border-0">
                    <td className="px-3 py-2 whitespace-nowrap tabular-nums">{formatarDataHora(l.created_at)}</td>
                    <td className="max-w-64 px-3 py-2">
                      <span className="line-clamp-2">{l.title ?? '—'}</span>
                    </td>
                    <td className="px-3 py-2">{l.marketplace ? <ChipLoja marketplace={l.marketplace as never} /> : '—'}</td>
                    <td className="px-3 py-2">{l.grupo ?? <span className="text-muted-foreground">grupo removido</span>}</td>
                    <td className="px-3 py-2">{l.destino ?? <span className="text-muted-foreground">—</span>}</td>
                    <td className="px-3 py-2" data-testid="origem">
                      {l.source && l.source in ROTULO_ORIGEM ? <Badge variant="outline">{ROTULO_ORIGEM[l.source as keyof typeof ROTULO_ORIGEM]}</Badge> : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-3 py-2">{l.channel === 'telegram' ? 'Telegram' : 'WhatsApp'}</td>
                    <td className="max-w-56 px-3 py-2">
                      <Badge variant={l.status === 'enviado' ? 'success' : 'destructive'}>{l.status === 'enviado' ? 'Enviado' : 'Falhou'}</Badge>
                      {l.error && <p className={`mt-1 text-xs ${l.status === 'falhou' ? 'text-destructive' : 'text-warning'}`}>{l.error}</p>}
                    </td>
                    <td className="px-3 py-2">
                      {l.affiliate_url ? (
                        <a href={l.affiliate_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                          abrir <ExternalLink className="size-3" />
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
            <p className="text-muted-foreground">
              {dados.total} disparo(s) · página {pagina} de {dados.paginas}
            </p>
            <div className="flex items-center gap-2">
              {carregando && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
              <Button variant="outline" size="sm" onClick={() => setPagina((p) => Math.max(1, p - 1))} disabled={pagina <= 1 || carregando}>
                <ChevronLeft /> Anterior
              </Button>
              <Button variant="outline" size="sm" onClick={() => setPagina((p) => Math.min(dados.paginas, p + 1))} disabled={pagina >= dados.paginas || carregando}>
                Próxima <ChevronRight />
              </Button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
