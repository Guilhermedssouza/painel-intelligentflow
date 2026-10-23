import { contarItensEnviados, datasDosItensEnviados, hrefInterno, MARKETPLACES, serieSeteDias, type Marketplace } from '@intelligentflow/core';
import { AlertTriangle, BarChart3, CalendarDays, CheckCircle2, CircleDashed, Clock, Package, PieChart, Send } from 'lucide-react';
import { Link } from 'react-router';
import { nomeDoUsuario, useAuth } from '@/auth/AuthProvider';
import { ChipLoja } from '@/components/ChipLoja';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { avisosAbertos } from '@/lib/avisos';
import { contar } from '@/lib/consultas';
import { inicioDoDiaBrasilia, saudacao } from '@/lib/datas';
import { formatarTelefone } from '@/lib/telefone';
import { supabase } from '@/lib/supabase';
import { useConsulta } from '@/lib/useConsulta';

type LinhaEnvio = { queue_item_id: string | null; marketplace: string | null; external_id: string | null; created_at: string };

/** Lê em páginas de 1000 (limite do PostgREST do Supabase); até 10 páginas = 10 mil linhas, de sobra para 7 dias. */
async function enviosDesde(status: 'enviado' | 'falhou', desde: string): Promise<LinhaEnvio[]> {
  const todas: LinhaEnvio[] = [];
  for (let pagina = 0; pagina < 10; pagina++) {
    const { data, error } = await supabase
      .from('dispatches')
      .select('queue_item_id, marketplace, external_id, created_at')
      .eq('status', status)
      .gte('created_at', desde)
      .order('created_at', { ascending: false })
      .range(pagina * 1000, pagina * 1000 + 999);
    if (error) throw error;
    todas.push(...(data ?? []));
    if ((data?.length ?? 0) < 1000) break;
  }
  return todas;
}

/** Produtos da fila (pendente + aprovado) por loja; só as lojas que têm algum. */
async function produtosPorLoja(): Promise<{ id: Marketplace; total: number }[]> {
  const r = await Promise.all(
    MARKETPLACES.map(async (m) => ({ id: m.id, total: await contar('queue_items', (q) => q.eq('marketplace', m.id).in('status', ['pendente', 'aprovado'])) })),
  );
  return r.filter((x) => x.total > 0).sort((a, b) => b.total - a.total);
}

async function carregarNumeros() {
  const hoje = inicioDoDiaBrasilia();
  const semana = inicioDoDiaBrasilia(6);
  const [total, pendentes, enviosSemana, falhasHoje, gruposAtivos, marketplaces, whatsapp, telegram, porLoja, avisos] = await Promise.all([
    contar('queue_items'),
    contar('queue_items', (q) => q.eq('status', 'pendente')),
    enviosDesde('enviado', semana),
    enviosDesde('falhou', hoje),
    contar('dispatch_groups', (q) => q.eq('active', true)),
    contar('marketplace_status', (q) => q.eq('status', 'conectado')),
    supabase.from('channel_whatsapp').select('status, phone').maybeSingle(),
    supabase.from('channel_telegram').select('status, bot_username').maybeSingle(),
    produtosPorLoja(),
    avisosAbertos(),
  ]);
  // Tudo por ITEM (um item com 2 destinos conta 1): "Enviados hoje", "Esta semana", "Falhas" e o gráfico somam igual.
  const datas = datasDosItensEnviados(enviosSemana);
  return {
    total,
    pendentes,
    enviadosHoje: contarItensEnviados(enviosSemana.filter((e) => Date.parse(e.created_at) >= Date.parse(hoje))),
    estaSemana: datas.length,
    serie: serieSeteDias(datas, Date.now()),
    falhasHoje: contarItensEnviados(falhasHoje),
    gruposAtivos,
    marketplaces,
    porLoja,
    criticos: avisos.filter((a) => a.level === 'critico'),
    whatsapp: whatsapp.data,
    telegram: telegram.data,
  };
}

function Bolinha({ ligado }: { ligado: boolean }) {
  return <span className={`inline-block size-2 rounded-full ${ligado ? 'bg-success' : 'bg-destructive'}`} />;
}

function GraficoSeteDias({ serie }: { serie: { dia: string; rotulo: string; total: number }[] }) {
  const maximo = Math.max(1, ...serie.map((p) => p.total));
  return (
    <div className="flex h-44 items-end gap-2" role="img" aria-label={`Disparos por dia: ${serie.map((p) => `${p.rotulo} ${p.total}`).join(', ')}`}>
      {serie.map((p) => (
        <div key={p.dia} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
          <span className="text-xs font-medium tabular-nums">{p.total}</span>
          <div className="w-full rounded-t bg-primary" style={{ height: `${(p.total / maximo) * 100}%`, minHeight: p.total > 0 ? 4 : 2, opacity: p.total > 0 ? 1 : 0.25 }} />
          <span className="text-[11px] text-muted-foreground">{p.rotulo}</span>
        </div>
      ))}
    </div>
  );
}

/** "Pendências para começar" e os avisos críticos abertos (até 3). Some quando não há nada. */
function Atencao({ pendencias, criticos }: { pendencias: { texto: string; href: string }[]; criticos: { id: string; message: string }[] }) {
  if (!pendencias.length && !criticos.length) return null;
  return (
    <div className="mb-6 grid gap-4 lg:grid-cols-2">
      {pendencias.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Pendências para começar</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {pendencias.map((p) => (
                <li key={p.href} className="flex items-center gap-2 text-sm">
                  <CircleDashed className="size-4 shrink-0 text-warning" />
                  <Link to={hrefInterno(p.href) ?? '/'} className="text-primary hover:underline">
                    {p.texto}
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
      {criticos.length > 0 && (
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Avisos críticos</CardTitle>
            <Link to="/avisos" className="text-sm text-primary hover:underline">
              Ver todos os avisos
            </Link>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {criticos.slice(0, 3).map((a) => (
                <li key={a.id} className="flex items-start gap-2 text-sm">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
                  <span>{a.message}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export function Dashboard() {
  const auth = useAuth();
  const { dados } = useConsulta(carregarNumeros, [auth.conta?.id]);
  const n = (v: number | undefined) => (v === undefined ? '—' : v);
  const waConectado = dados?.whatsapp?.status === 'conectado';
  const tgConectado = dados?.telegram?.status === 'conectado';
  const limiteMkt = auth.conta?.plano?.max_marketplaces;

  return (
    <>
      <PageHeader titulo={`${saudacao()}, ${nomeDoUsuario(auth)}`} subtitulo="Resumo dos seus disparos de hoje." />

      <Atencao
        pendencias={
          dados
            ? [
                { ok: dados.marketplaces > 0, texto: 'Conectar uma loja (marketplace)', href: '/marketplaces' },
                { ok: waConectado, texto: 'Conectar o WhatsApp', href: '/canais' },
                { ok: dados.gruposAtivos > 0, texto: 'Criar um grupo de disparo ativo', href: '/grupos' },
              ].filter((p) => !p.ok)
            : []
        }
        criticos={dados?.criticos ?? []}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard rotulo="Total produtos" valor={n(dados?.total)} icone={Package} />
        <StatCard rotulo="Enviados hoje" valor={n(dados?.enviadosHoje)} icone={CheckCircle2} />
        <StatCard rotulo="Pendentes" valor={n(dados?.pendentes)} icone={Clock} />
        <StatCard rotulo="Esta semana" valor={n(dados?.estaSemana)} icone={CalendarDays} />
        <StatCard rotulo="Falhas" valor={n(dados?.falhasHoje)} icone={AlertTriangle} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Disparos por dia — últimos 7 dias</CardTitle>
            <Badge variant="secondary">{n(dados?.estaSemana)} total</Badge>
          </CardHeader>
          <CardContent>
            {dados && dados.estaSemana > 0 ? (
              <GraficoSeteDias serie={dados.serie} />
            ) : (
              <EmptyState icone={BarChart3} titulo="Nenhum disparo nos últimos 7 dias" className="py-8" />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Instância WhatsApp</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Bolinha ligado={waConectado} />
              {waConectado ? 'CONECTADO' : 'DESCONECTADO'}
              {waConectado && dados?.whatsapp?.phone && <span className="font-mono font-normal">{formatarTelefone(dados.whatsapp.phone)}</span>}
            </div>
            <p className="font-mono text-xs text-muted-foreground">{auth.conta?.whatsapp_instance ?? '—'}</p>
            <Link to="/canais" className="text-sm text-primary hover:underline">
              Configure na aba Canais
            </Link>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-muted p-3">
                <p className="text-xs text-muted-foreground">Grupos ativos</p>
                <p className="text-lg font-bold">{n(dados?.gruposAtivos)}</p>
              </div>
              <div className="rounded-lg bg-muted p-3">
                <p className="text-xs text-muted-foreground">Marketplaces config.</p>
                <p className="text-lg font-bold">
                  {n(dados?.marketplaces)} / {limiteMkt ?? '∞'}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Produtos por marketplace</CardTitle>
          </CardHeader>
          <CardContent>
            {dados && dados.porLoja.length > 0 ? (
              <ul className="space-y-2">
                {dados.porLoja.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-3 text-sm">
                    <ChipLoja marketplace={l.id} />
                    <span className="font-semibold tabular-nums">{l.total}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icone={PieChart} titulo="Nenhum produto na fila" className="py-8" />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Telegram</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Bolinha ligado={tgConectado} />
              {tgConectado ? `CONECTADO @${dados?.telegram?.bot_username ?? ''}` : 'BOT NÃO CONECTADO'}
            </div>
            <Link to="/canais" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
              <Send className="size-3.5" /> Configure na aba Canais
            </Link>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
