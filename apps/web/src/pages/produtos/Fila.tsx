import { formatarPreco, marketplaceInfo } from '@intelligentflow/core';
import { Check, Loader2, PackageSearch, Pencil, Send, Trash2, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ChipLoja } from '@/components/ChipLoja';
import { ConferenciaMl } from '@/components/ConferenciaMl';
import { Confirmar } from '@/components/Confirmar';
import { EmptyState } from '@/components/EmptyState';
import { StatCard } from '@/components/StatCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatarDataHora } from '@/lib/datas';
import { cn } from '@/lib/utils';
import { chamarWorker } from '@/lib/worker';
import { Mensagem } from '../marketplaces/Mensagem';
import type { Aviso } from '../marketplaces/tipos';
import { carregarFila, LIMITE_LISTA, type Aba, type DadosFila } from './dados';
import { EditarTexto } from './EditarTexto';
import type { GrupoResumo, ItemFila } from './tipos';

const ABAS: { id: Aba; rotulo: string }[] = [
  { id: 'todos', rotulo: 'Todos' },
  { id: 'pendentes', rotulo: 'Pendentes' },
  { id: 'enviados', rotulo: 'Enviados' },
  { id: 'falhas', rotulo: 'Falhas' },
];

const STATUS: Record<string, { texto: string; variante: 'secondary' | 'success' | 'destructive' | 'warning' | 'brand' }> = {
  pendente: { texto: 'Pendente', variante: 'secondary' },
  aprovado: { texto: 'Aprovado', variante: 'secondary' },
  enviando: { texto: 'Enviando…', variante: 'warning' },
  enviado: { texto: 'Enviado', variante: 'success' },
  falhou: { texto: 'Falhou', variante: 'destructive' },
  pulado: { texto: 'Pulado', variante: 'secondary' },
};

/** Fila de disparo (docs/01-ESPECIFICACAO-TELAS.md §5). Leitura direto do Supabase; ações pelo worker. */
export function Fila({ grupos, versao, aoMudar }: { grupos: GrupoResumo[]; versao: number; aoMudar: () => void }) {
  const [aba, setAba] = useState<Aba>('todos');
  const [dados, setDados] = useState<DadosFila | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [editando, setEditando] = useState<ItemFila | null>(null);
  const [confirmando, setConfirmando] = useState<'enviados' | 'todos' | null>(null);
  const [aguardando, setAguardando] = useState(false);

  const recarregar = useCallback(async () => {
    try {
      setDados(await carregarFila(aba));
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    }
  }, [aba]);

  useEffect(() => {
    void recarregar();
  }, [recarregar, versao]);

  // Enquanto algum item está "enviando", a tela atualiza sozinha a cada 3 s.
  const enviando = !!dados?.enviando || aguardando;
  useEffect(() => {
    if (!enviando) return;
    const t = setInterval(() => void recarregar(), 3000);
    return () => clearInterval(t);
  }, [enviando, recarregar]);
  useEffect(() => {
    if (aguardando && dados && !dados.enviando) setAguardando(false);
  }, [aguardando, dados]);

  async function enviar(item: ItemFila) {
    setOcupado(item.id);
    setAviso(null);
    const r = await chamarWorker<{ aviso?: string }>(`/queue/${item.id}/send`, {});
    setOcupado(null);
    if (!r.ok) setAviso({ tipo: 'erro', texto: r.erro });
    else {
      setAguardando(true);
      setAviso({ tipo: 'ok', texto: r.aviso ? `Enviando… ${r.aviso}` : 'Enviando… o status atualiza sozinho.' });
    }
    await recarregar();
    aoMudar();
  }

  async function aprovar(item: ItemFila, aprovar: boolean) {
    setOcupado(item.id);
    setAviso(null);
    const r = await chamarWorker(`/queue/${item.id}/aprovar`, { aprovar });
    setOcupado(null);
    if (!r.ok) setAviso({ tipo: 'erro', texto: r.erro });
    await recarregar();
    aoMudar();
  }

  async function remover(item: ItemFila) {
    setOcupado(item.id);
    const r = await chamarWorker(`/queue/${item.id}`, undefined, 'DELETE');
    setOcupado(null);
    if (!r.ok) setAviso({ tipo: 'erro', texto: r.erro });
    await recarregar();
  }

  async function limpar(escopo: 'enviados' | 'todos') {
    setOcupado('limpar');
    const r = await chamarWorker<{ removidos: number }>('/queue/limpar', { escopo });
    setOcupado(null);
    setConfirmando(null);
    setAviso(r.ok ? { tipo: 'ok', texto: `${r.removidos} item(ns) removido(s) da fila.` } : { tipo: 'erro', texto: r.erro });
    await recarregar();
    aoMudar();
  }

  const nomeDoGrupo = (id: string) => grupos.find((g) => g.id === id)?.name ?? 'Grupo removido';
  const c = dados?.contagens;

  return (
    <>
      <div className="mt-6 mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Fila de disparo</h2>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setConfirmando('enviados')} disabled={!c?.enviados || !!ocupado}>
            Limpar enviados
          </Button>
          <Button variant="outline" size="sm" onClick={() => setConfirmando('todos')} disabled={!c?.todos || !!ocupado}>
            Excluir todos
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <StatCard rotulo="Total na fila" valor={c?.todos ?? 0} />
        <StatCard rotulo="Pendentes" valor={c?.pendentes ?? 0} />
        <StatCard rotulo="Enviados hoje" valor={dados?.enviadosHoje ?? 0} />
      </div>
      <div role="tablist" aria-label="Filtro da fila" className="my-4 flex flex-wrap gap-1 rounded-lg bg-muted p-1 text-sm">
        {ABAS.map((a) => (
          <button
            key={a.id}
            type="button"
            role="tab"
            aria-selected={aba === a.id}
            onClick={() => setAba(a.id)}
            className={cn('rounded-md px-3 py-1.5', aba === a.id ? 'bg-card font-medium shadow-sm' : 'text-muted-foreground')}
          >
            {a.rotulo} ({c?.[a.id] ?? 0})
          </button>
        ))}
      </div>
      <div className="mb-3">
        <Mensagem aviso={aviso} />
        {erro && <p className="text-sm text-destructive">Não consegui carregar a fila: {erro}</p>}
      </div>

      {dados && dados.itens.length === 0 && (
        <EmptyState
          icone={PackageSearch}
          titulo="Nenhum produto encontrado"
          acao={
            <Button asChild variant="outline">
              <Link to="/automacoes">Configurar automações</Link>
            </Button>
          }
        />
      )}

      <ul className="space-y-3">
        {dados?.itens.map((i) => {
          const st = STATUS[i.status] ?? STATUS.pendente!;
          const emEnvio = i.status === 'enviando';
          const pode = !emEnvio && i.status !== 'enviado';
          const desconto = i.discount_pct != null ? Math.round(Number(i.discount_pct)) : null;
          return (
            <li key={i.id} className="flex gap-3 rounded-xl border bg-card p-3" data-testid="item-fila" data-status={i.status}>
              {i.image_url ? (
                <img src={i.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-20 shrink-0 rounded-md border bg-muted object-cover" />
              ) : (
                <div className="flex size-20 shrink-0 items-center justify-center rounded-md border bg-muted text-xs text-muted-foreground">sem foto</div>
              )}
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="line-clamp-2 text-sm font-medium">{i.title}</p>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <ChipLoja marketplace={i.marketplace} />
                  <Badge variant={st.variante}>
                    {emEnvio && <Loader2 className="animate-spin" />} {st.texto}
                  </Badge>
                  <span className="text-muted-foreground">{nomeDoGrupo(i.group_id)}</span>
                  <span className="text-muted-foreground">{formatarDataHora(i.sent_at ?? i.created_at)}</span>
                  {i.custom_text && <Badge variant="outline">texto editado</Badge>}
                </div>
                <p className="text-sm">
                  {i.original_price_cents != null && (
                    <>
                      <s className="text-muted-foreground">{formatarPreco(i.original_price_cents)}</s> →{' '}
                    </>
                  )}
                  <span className="font-semibold">{formatarPreco(i.price_cents)}</span>
                  {desconto != null && (
                    <span className="ml-2 text-xs text-success">
                      −{desconto}%{i.discount_source === 'informado_loja' && ' (informado pela loja)'}
                    </span>
                  )}
                  {i.coupon && <span className="ml-2 font-mono text-xs text-muted-foreground">cupom {i.coupon}</span>}
                </p>
                <ConferenciaMl marketplace={i.marketplace} url={i.url} catalogo={i.ml_catalog === true} linkAfiliado={i.affiliate_url} />
                {i.status === 'falhou' && i.error && <p className="text-xs text-destructive">{i.error}</p>}
                {i.status === 'enviado' && i.error && <p className="text-xs text-warning">{i.error}</p>}
                <div className="flex flex-wrap gap-2 pt-1">
                  {(i.status === 'pendente' || i.status === 'aprovado') &&
                    (i.status === 'aprovado' ? (
                      <Button size="sm" variant="outline" onClick={() => void aprovar(i, false)} disabled={!!ocupado}>
                        <Undo2 /> Desaprovar
                      </Button>
                    ) : (
                      <Button size="sm" variant="brand" onClick={() => void aprovar(i, true)} disabled={!!ocupado}>
                        <Check /> Aprovar
                      </Button>
                    ))}
                  <Button size="sm" variant="brand" onClick={() => void enviar(i)} disabled={!pode || !!ocupado || enviando}>
                    {ocupado === i.id ? <Loader2 className="animate-spin" /> : <Send />} Enviar agora
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setEditando(i)} disabled={!pode || !!ocupado}>
                    <Pencil /> Editar texto
                  </Button>
                  <Button size="sm" variant="ghost" className="text-destructive" onClick={() => void remover(i)} disabled={emEnvio || !!ocupado} aria-label={`Remover ${marketplaceInfo(i.marketplace).nome}: ${i.title}`}>
                    <Trash2 /> Remover
                  </Button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {dados && dados.itens.length >= LIMITE_LISTA && <p className="mt-3 text-center text-xs text-muted-foreground">Mostrando os {LIMITE_LISTA} mais recentes.</p>}

      {editando && (
        <EditarTexto
          item={editando}
          grupo={grupos.find((g) => g.id === editando.group_id)}
          aoFechar={() => setEditando(null)}
          aoSalvar={() => {
            setEditando(null);
            void recarregar();
          }}
        />
      )}
      <Confirmar
        aberto={confirmando !== null}
        titulo={confirmando === 'todos' ? 'Excluir todos os itens da fila?' : 'Limpar os itens enviados?'}
        texto={
          confirmando === 'todos'
            ? 'Todos os itens da fila serão apagados (pendentes, enviados e com falha), menos o que estiver sendo enviado agora. O histórico de envios é mantido.'
            : 'Os itens já enviados saem da fila. O histórico de envios é mantido, e esses produtos continuam sem repetir no período do grupo.'
        }
        rotuloConfirmar={confirmando === 'todos' ? 'Excluir todos' : 'Limpar enviados'}
        ocupado={ocupado === 'limpar'}
        aoCancelar={() => setConfirmando(null)}
        aoConfirmar={() => confirmando && void limpar(confirmando)}
      />
    </>
  );
}
