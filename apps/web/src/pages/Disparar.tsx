import { formatarPreco, LOJAS_DISPARO_MANUAL, marketplaceInfo, type LinhaFila } from '@intelligentflow/core';
import { Link2, ListPlus, Loader2, Search, Send } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ChipLoja } from '@/components/ChipLoja';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { PreviaEnvio } from '@/components/PreviaEnvio';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/lib/supabase';
import { useConsulta } from '@/lib/useConsulta';
import { chamarWorker } from '@/lib/worker';
import { Mensagem } from './marketplaces/Mensagem';
import type { Aviso } from './marketplaces/tipos';
import { carregarGruposResumo } from './produtos/dados';

/** Produto achado pela URL (resposta de POST /manual/lookup). O preço e o link vêm da loja; o navegador não os edita. */
type ItemAchado = Pick<
  LinhaFila,
  'marketplace' | 'external_id' | 'title' | 'url' | 'affiliate_url' | 'image_url' | 'price_cents' | 'original_price_cents' | 'discount_pct' | 'discount_source' | 'coupon' | 'installments' | 'unit_price' | 'rating' | 'reviews' | 'sales'
>;

interface Resultado {
  id: string;
  status: string;
  error: string | null;
}

const ROTULO_STATUS: Record<string, { texto: string; variante: 'secondary' | 'success' | 'destructive' | 'warning' }> = {
  pendente: { texto: 'Na fila', variante: 'secondary' },
  enviando: { texto: 'Enviando…', variante: 'warning' },
  enviado: { texto: 'Enviado', variante: 'success' },
  falhou: { texto: 'Falhou', variante: 'destructive' },
  pulado: { texto: 'Pulado', variante: 'secondary' },
};

/** Disparo manual (docs/01-ESPECIFICACAO-TELAS.md §9): URL → produto → grupos → prévia → fila ou envio agora. */
export function Disparar() {
  const { dados: grupos, erro: erroGrupos } = useConsulta(carregarGruposResumo, []);
  const [url, setUrl] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [item, setItem] = useState<ItemAchado | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [cupom, setCupom] = useState('');
  const [editarMensagem, setEditarMensagem] = useState(false);
  const [texto, setTexto] = useState('');
  /** Um id de item por grupo escolhido: a prévia usa a mesma semente de variante do item que será criado. */
  const [escolhidos, setEscolhidos] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState<'fila' | 'agora' | null>(null);
  const [criados, setCriados] = useState<{ id: string; group_id: string }[]>([]);
  const [resultados, setResultados] = useState<Record<string, Resultado>>({});
  const [acompanhar, setAcompanhar] = useState(false);

  const gruposDaLoja = useMemo(() => (grupos ?? []).filter((g) => item && g.marketplaces.includes(item.marketplace)), [grupos, item]);

  async function buscar(e: React.FormEvent) {
    e.preventDefault();
    setBuscando(true);
    setAviso(null);
    setItem(null);
    setCriados([]);
    setResultados({});
    setAcompanhar(false);
    setEscolhidos({});
    setCupom('');
    setTexto('');
    setEditarMensagem(false);
    const r = await chamarWorker<{ item: ItemAchado }>('/manual/lookup', { url: url.trim() });
    setBuscando(false);
    if (!r.ok) return setAviso({ tipo: 'erro', texto: r.erro });
    setItem(r.item);
    setCupom(r.item.coupon ?? '');
  }

  function alternarGrupo(id: string, marcado: boolean) {
    setEscolhidos((atual) => {
      const novo = { ...atual };
      if (marcado) novo[id] = crypto.randomUUID();
      else delete novo[id];
      return novo;
    });
  }

  /** O mesmo item que o servidor vai criar: preço e link da loja, mais o cupom e o texto editados aqui. */
  const linhaDe = (grupoId: string, id: string): LinhaFila =>
    ({
      ...item!,
      id,
      account_id: '',
      group_id: grupoId,
      coupon: cupom.trim() || null,
      custom_text: editarMensagem && texto.trim() ? texto.replace(/\r\n?/g, '\n') : null,
      source: 'disparo_manual',
      status: 'pendente',
      error: null,
      created_at: new Date().toISOString(),
      sent_at: null,
    }) as LinhaFila;

  async function disparar(agora: boolean) {
    if (!item) return;
    setEnviando(agora ? 'agora' : 'fila');
    setAviso(null);
    const ids = Object.entries(escolhidos);
    const r = await chamarWorker<{ itens: { id: string; group_id: string }[]; enviando: boolean }>('/manual/queue', {
      url: url.trim(),
      itens: ids.map(([group_id, item_id]) => ({ group_id, item_id })),
      coupon: cupom.trim() || null,
      texto: editarMensagem && texto.trim() ? texto : null,
      enviar_agora: agora,
    });
    setEnviando(null);
    if (!r.ok) return setAviso({ tipo: 'erro', texto: r.erro });
    setCriados(r.itens);
    setResultados(Object.fromEntries(r.itens.map((i) => [i.id, { id: i.id, status: agora ? 'enviando' : 'pendente', error: null }])));
    setAcompanhar(agora);
    setAviso({ tipo: 'ok', texto: agora ? 'Enviando… o resultado de cada grupo aparece abaixo.' : 'Colocado na fila. Veja e ajuste na tela Produção.' });
  }

  // Depois de "Disparar agora", acompanha o status dos itens criados até terminarem (no máximo ~5 min).
  useEffect(() => {
    if (!acompanhar || !criados.length) return;
    let voltas = 0;
    const t = setInterval(async () => {
      const { data } = await supabase.from('queue_items').select('id, status, error').in('id', criados.map((c) => c.id));
      if (!data) return;
      setResultados(Object.fromEntries((data as Resultado[]).map((d) => [d.id, d])));
      if (++voltas >= 100 || (data as Resultado[]).every((d) => d.status !== 'enviando' && d.status !== 'pendente')) setAcompanhar(false);
    }, 3000);
    return () => clearInterval(t);
  }, [acompanhar, criados]);

  const desconto = item?.discount_pct != null ? Math.round(Number(item.discount_pct)) : null;
  const escolhidosLista = Object.keys(escolhidos);

  return (
    <>
      <PageHeader ajuda="disparar" titulo="Disparo manual" subtitulo="Cole a URL de um produto e dispare para seus grupos agora." />
      <form onSubmit={buscar} className="mb-2 flex flex-col gap-2 sm:flex-row">
        <Input placeholder="https://..." value={url} onChange={(e) => setUrl(e.target.value)} disabled={buscando} aria-label="Endereço do produto" inputMode="url" />
        <Button type="submit" variant="brand" disabled={buscando || url.trim().length < 10}>
          {buscando ? <Loader2 className="animate-spin" /> : <Search />} Buscar
        </Button>
      </form>
      <p className="mb-6 text-xs text-muted-foreground">
        Suportado agora: {LOJAS_DISPARO_MANUAL.map((m) => marketplaceInfo(m).nome).join(' · ')}. Cole o endereço <strong>completo</strong> da página do produto (links curtos da Shopee e da AliExpress também funcionam, se a loja responder; senão cole o completo). Amazon, KaBuM e Mercado Livre chegam depois.
      </p>
      <div className="mb-4">
        <Mensagem aviso={aviso} />
        {erroGrupos && <p className="text-sm text-destructive">Não consegui carregar os grupos: {erroGrupos}</p>}
      </div>

      {!item && !buscando && <EmptyState icone={Link2} titulo="Cole a URL de um produto para começar" descricao="Suportado: AliExpress · Shopee" />}

      {item && (
        <div className="space-y-4">
          <Card>
            <CardContent className="flex gap-4 pt-6">
              {item.image_url ? (
                <img src={item.image_url} alt="" referrerPolicy="no-referrer" className="size-28 shrink-0 rounded-md border bg-muted object-cover" />
              ) : (
                <div className="flex size-28 shrink-0 items-center justify-center rounded-md border bg-muted text-xs text-muted-foreground">sem foto</div>
              )}
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-sm font-medium">{item.title}</p>
                <ChipLoja marketplace={item.marketplace} />
                <p className="text-sm">
                  {item.original_price_cents != null && (
                    <>
                      <s className="text-muted-foreground">{formatarPreco(item.original_price_cents)}</s> →{' '}
                    </>
                  )}
                  <span className="text-base font-semibold">{formatarPreco(item.price_cents)}</span>
                  {desconto != null && (
                    <span className="ml-2 text-xs text-success">
                      −{desconto}%{item.discount_source === 'informado_loja' && ' (informado pela loja)'}
                    </span>
                  )}
                </p>
                <div className="max-w-xs space-y-1.5">
                  <Label htmlFor="cupom">Cupom (opcional)</Label>
                  <Input id="cupom" value={cupom} onChange={(e) => setCupom(e.target.value)} maxLength={60} placeholder="ex: BR10" className="font-mono" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Para onde enviar</CardTitle>
              <CardDescription>Só aparecem os grupos que incluem {marketplaceInfo(item.marketplace).nome}. Os filtros do grupo (desconto, nota…) não se aplicam: você escolheu este produto.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {gruposDaLoja.length === 0 && <p className="text-sm text-muted-foreground">Nenhum grupo seu inclui {marketplaceInfo(item.marketplace).nome}. Edite um grupo em Grupos e marque essa loja.</p>}
              {gruposDaLoja.map((g) => (
                <label key={g.id} className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={g.id in escolhidos} onChange={(e) => alternarGrupo(g.id, e.target.checked)} disabled={!!enviando || criados.length > 0} />
                  {g.name}
                  {!g.active && <span className="text-xs text-muted-foreground">(pausado)</span>}
                </label>
              ))}
              <div className="pt-2">
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={editarMensagem} onChange={(e) => setEditarMensagem(e.target.checked)} disabled={!!enviando || criados.length > 0} />
                  Editar a mensagem deste disparo
                </label>
                {editarMensagem && (
                  <div className="mt-2 space-y-1.5">
                    <Textarea rows={6} spellCheck={false} className="font-mono text-sm" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Vazio = usa o modelo de cada grupo. Pode usar {titulo}, {preco}, {link}…" aria-label="Mensagem deste disparo" />
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {escolhidosLista.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Prévia</CardTitle>
                <CardDescription>Exatamente o que cada grupo vai receber.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-2">
                {escolhidosLista.map((gid) => {
                  const g = gruposDaLoja.find((x) => x.id === gid);
                  if (!g) return null;
                  const id = escolhidos[gid]!;
                  const r = resultados[id];
                  const st = r ? (ROTULO_STATUS[r.status] ?? ROTULO_STATUS.pendente!) : null;
                  return (
                    <div key={gid} className="space-y-2" data-testid="previa-grupo">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium">{g.name}</p>
                        {st && <Badge variant={st.variante}>{st.texto}</Badge>}
                      </div>
                      <PreviaEnvio item={linhaDe(gid, id)} grupo={g} />
                      {r?.error && <p className="text-xs text-destructive">{r.error}</p>}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void disparar(false)} disabled={!escolhidosLista.length || !!enviando || criados.length > 0}>
              {enviando === 'fila' ? <Loader2 className="animate-spin" /> : <ListPlus />} Colocar na fila
            </Button>
            <Button variant="brand" onClick={() => void disparar(true)} disabled={!escolhidosLista.length || !!enviando || criados.length > 0}>
              {enviando === 'agora' ? <Loader2 className="animate-spin" /> : <Send />} Disparar agora
            </Button>
            {criados.length > 0 && (
              <Button asChild variant="ghost">
                <Link to="/historico">Ver no Histórico →</Link>
              </Button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
