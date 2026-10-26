import { ordenarFilaDeEnvio, soSaiAprovado, type AcaoOrdemFila } from '@intelligentflow/core';
import { ArrowDown, ArrowUp, Check, ChevronsUp, ClipboardCheck, Loader2, Pencil, SkipForward, Trash2, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ChipLoja } from '@/components/ChipLoja';
import { ConferenciaMl } from '@/components/ConferenciaMl';
import { Confirmar } from '@/components/Confirmar';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { PreviaEnvio } from '@/components/PreviaEnvio';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { supabase } from '@/lib/supabase';
import { chamarWorker } from '@/lib/worker';
import { Mensagem } from './marketplaces/Mensagem';
import type { Aviso } from './marketplaces/tipos';
import { carregarGruposResumo } from './produtos/dados';
import { EditarTexto } from './produtos/EditarTexto';
import type { GrupoResumo, ItemFila } from './produtos/tipos';

/** Quantos itens pendentes cada coluna mostra (os próximos a sair). */
const POR_GRUPO = 5;

async function carregarProducao(): Promise<{ grupos: GrupoResumo[]; itens: ItemFila[] }> {
  const [grupos, lista] = await Promise.all([
    carregarGruposResumo(),
    supabase.from('queue_items').select('*').in('status', ['pendente', 'aprovado', 'pulado']).order('created_at', { ascending: true }).limit(500),
  ]);
  if (lista.error) throw new Error(lista.error.message);
  return { grupos, itens: (lista.data ?? []) as ItemFila[] };
}

/** Produção (docs/01-ESPECIFICACAO-TELAS.md §6): uma coluna por grupo com os próximos envios COMO VÃO SAIR. */
export function Producao() {
  const [dados, setDados] = useState<{ grupos: GrupoResumo[]; itens: ItemFila[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [editando, setEditando] = useState<ItemFila | null>(null);
  const [removendo, setRemovendo] = useState<ItemFila | null>(null);

  const recarregar = useCallback(async () => {
    try {
      setDados(await carregarProducao());
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    void recarregar();
  }, [recarregar]);

  async function pular(item: ItemFila, pular: boolean) {
    setOcupado(item.id);
    setAviso(null);
    const r = await chamarWorker(`/queue/${item.id}/pular`, { pular });
    setOcupado(null);
    if (!r.ok) setAviso({ tipo: 'erro', texto: r.erro });
    await recarregar();
  }

  async function aprovar(item: ItemFila, aprovar: boolean) {
    setOcupado(item.id);
    setAviso(null);
    const r = await chamarWorker(`/queue/${item.id}/aprovar`, { aprovar });
    setOcupado(null);
    if (!r.ok) setAviso({ tipo: 'erro', texto: r.erro });
    await recarregar();
  }

  async function ordenar(item: ItemFila, acao: AcaoOrdemFila) {
    setOcupado(item.id);
    setAviso(null);
    const r = await chamarWorker(`/queue/${item.id}/ordem`, { acao });
    setOcupado(null);
    if (!r.ok) setAviso({ tipo: 'erro', texto: r.erro });
    await recarregar();
  }

  async function remover(item: ItemFila) {
    setOcupado(item.id);
    const r = await chamarWorker(`/queue/${item.id}`, undefined, 'DELETE');
    setOcupado(null);
    setRemovendo(null);
    if (!r.ok) setAviso({ tipo: 'erro', texto: r.erro });
    await recarregar();
  }

  const colunas = (dados?.grupos ?? [])
    .map((g) => {
      const meus = (dados?.itens ?? []).filter((i) => i.group_id === g.id);
      return { grupo: g, // Mesma ordem que a rodada usa (ordem manual → aprovados → idade): o #1 daqui é o primeiro a sair.
        proximos: ordenarFilaDeEnvio(meus.filter((i) => i.status !== 'pulado')), pulados: meus.filter((i) => i.status === 'pulado') };
    })
    .filter((c) => c.proximos.length || c.pulados.length);

  return (
    <>
      <PageHeader ajuda="producao" titulo="Produção" subtitulo="Revise o que será enviado em cada grupo." />
      <div className="mb-3">
        <Mensagem aviso={aviso} />
        {erro && <p className="text-sm text-destructive">Não consegui carregar a produção: {erro}</p>}
      </div>

      {dados && colunas.length === 0 && (
        <EmptyState
          icone={ClipboardCheck}
          titulo="Nada para revisar agora"
          descricao="Quando houver ofertas na fila, cada grupo aparece aqui em uma coluna com os próximos envios já montados, para editar, pular ou remover."
          acao={
            <Button asChild variant="outline">
              <Link to="/produtos">Buscar produtos</Link>
            </Button>
          }
        />
      )}

      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {colunas.map(({ grupo, proximos, pulados }) => (
          <Card key={grupo.id} data-testid="coluna-grupo">
            <CardHeader className="flex-row items-center justify-between gap-2">
              <CardTitle className="truncate">{grupo.name}</CardTitle>
              <span className="shrink-0 text-xs text-muted-foreground">
                {grupo.require_approval && (
                  <Badge variant="warning" className="mr-2" data-testid="selo-exige-aprovacao">
                    Exige aprovação
                  </Badge>
                )}
                {proximos.length} na fila{!grupo.active && ' · grupo pausado'}
              </span>
            </CardHeader>
            <CardContent className="space-y-4">
              {proximos.slice(0, POR_GRUPO).map((i, posicao) => {
                // Pendente que só sai aprovado: a rodada pula. O "#" só promete ordem para quem pode sair.
                const preso = i.status === 'pendente' && soSaiAprovado(grupo, i);
                const vez = preso ? null : proximos.slice(0, posicao + 1).filter((x) => !(x.status === 'pendente' && soSaiAprovado(grupo, x))).length;
                return (
                <article key={i.id} className="space-y-2 rounded-xl border p-3" data-testid="item-producao" data-posicao={posicao + 1}>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-medium text-muted-foreground">{vez ? `#${vez}` : '—'}</span>
                    {preso && (
                      <Badge variant="warning" data-testid="selo-so-aprovado">
                        Só sai depois de aprovado
                      </Badge>
                    )}
                    <ChipLoja marketplace={i.marketplace} />
                    <Badge variant={i.status === 'aprovado' ? 'success' : 'secondary'} data-testid="selo-status">
                      {i.status === 'aprovado' ? 'Aprovado' : 'Pendente'}
                    </Badge>
                    {i.custom_text && <Badge variant="outline">texto editado</Badge>}
                    {i.position != null && <Badge variant="outline">ordem manual</Badge>}
                  </div>
                  <PreviaEnvio item={i} grupo={grupo} />
                  <ConferenciaMl marketplace={i.marketplace} url={i.url} catalogo={i.ml_catalog === true} linkAfiliado={i.affiliate_url} />
                  <div className="flex flex-wrap gap-2">
                    {i.status === 'aprovado' ? (
                      <Button size="sm" variant="outline" onClick={() => void aprovar(i, false)} disabled={!!ocupado}>
                        <Undo2 /> Desaprovar
                      </Button>
                    ) : (
                      <Button size="sm" variant="brand" className={grupo.require_approval ? 'ring-2 ring-primary/40' : undefined} onClick={() => void aprovar(i, true)} disabled={!!ocupado}>
                        <Check /> Aprovar
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => void ordenar(i, 'primeiro')} disabled={!!ocupado || posicao === 0} title="Vai para o topo: é o primeiro a sair">
                      <ChevronsUp /> Enviar primeiro
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => void ordenar(i, 'subir')} disabled={!!ocupado || posicao === 0} aria-label={`Subir: ${i.title}`}>
                      <ArrowUp />
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => void ordenar(i, 'descer')} disabled={!!ocupado || posicao === proximos.length - 1} aria-label={`Descer: ${i.title}`}>
                      <ArrowDown />
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setEditando(i)} disabled={!!ocupado}>
                      <Pencil /> Editar texto
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => void pular(i, true)} disabled={!!ocupado}>
                      {ocupado === i.id ? <Loader2 className="animate-spin" /> : <SkipForward />} Pular
                    </Button>
                    <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setRemovendo(i)} disabled={!!ocupado} aria-label={`Remover: ${i.title}`}>
                      <Trash2 /> Remover
                    </Button>
                  </div>
                </article>
                );
              })}
              {proximos.length > POR_GRUPO && <p className="text-center text-xs text-muted-foreground">+ {proximos.length - POR_GRUPO} na fila depois destes.</p>}
              {proximos.length === 0 && <p className="text-sm text-muted-foreground">Nada pendente neste grupo.</p>}
              {pulados.length > 0 && (
                <details className="rounded-lg border bg-muted/30 p-2 text-sm">
                  <summary className="cursor-pointer select-none">Pulados ({pulados.length})</summary>
                  <ul className="mt-2 space-y-2">
                    {pulados.map((i) => (
                      <li key={i.id} className="flex items-center justify-between gap-2" data-testid="item-pulado">
                        <span className="line-clamp-2 min-w-0 flex-1">{i.title}</span>
                        <Button size="sm" variant="ghost" onClick={() => void pular(i, false)} disabled={!!ocupado}>
                          <Undo2 /> Voltar à fila
                        </Button>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      {editando && (
        <EditarTexto
          item={editando}
          grupo={dados?.grupos.find((g) => g.id === editando.group_id)}
          aoFechar={() => setEditando(null)}
          aoSalvar={() => {
            setEditando(null);
            void recarregar();
          }}
        />
      )}
      <Confirmar
        aberto={!!removendo}
        titulo="Remover este item da fila?"
        texto="O item sai da fila e não será enviado. O histórico de envios é mantido."
        rotuloConfirmar="Remover"
        ocupado={!!removendo && ocupado === removendo.id}
        aoCancelar={() => setRemovendo(null)}
        aoConfirmar={() => removendo && void remover(removendo)}
      />
    </>
  );
}
