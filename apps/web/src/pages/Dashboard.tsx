import { contarItensEnviados } from '@intelligentflow/core';
import { AlertTriangle, BarChart3, CalendarDays, CheckCircle2, Clock, Package, PieChart, Send } from 'lucide-react';
import { Link } from 'react-router';
import { nomeDoUsuario, useAuth } from '@/auth/AuthProvider';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { contar } from '@/lib/consultas';
import { inicioDoDiaBrasilia, saudacao } from '@/lib/datas';
import { formatarTelefone } from '@/lib/telefone';
import { supabase } from '@/lib/supabase';
import { useConsulta } from '@/lib/useConsulta';

/** "Enviados hoje" = itens enviados (um item com 2 destinos conta 1), não dispatches (correção f da Fase 4). */
async function itensEnviadosDesde(desde: string): Promise<number> {
  const { data, error } = await supabase
    .from('dispatches')
    .select('queue_item_id, marketplace, external_id')
    .eq('status', 'enviado')
    .gte('created_at', desde)
    .limit(5000);
  if (error) throw error;
  return contarItensEnviados(data ?? []);
}

async function carregarNumeros() {
  const hoje = inicioDoDiaBrasilia();
  const semana = inicioDoDiaBrasilia(6);
  const [total, pendentes, enviadosHoje, estaSemana, falhasHoje, gruposAtivos, marketplaces, whatsapp, telegram] =
    await Promise.all([
      contar('queue_items'),
      contar('queue_items', (q) => q.eq('status', 'pendente')),
      itensEnviadosDesde(hoje),
      contar('dispatches', (q) => q.eq('status', 'enviado').gte('created_at', semana)),
      contar('dispatches', (q) => q.eq('status', 'falhou').gte('created_at', hoje)),
      contar('dispatch_groups', (q) => q.eq('active', true)),
      contar('marketplace_status', (q) => q.eq('status', 'conectado')),
      supabase.from('channel_whatsapp').select('status, phone').maybeSingle(),
      supabase.from('channel_telegram').select('status, bot_username').maybeSingle(),
    ]);
  return {
    total,
    pendentes,
    enviadosHoje,
    estaSemana,
    falhasHoje,
    gruposAtivos,
    marketplaces,
    whatsapp: whatsapp.data,
    telegram: telegram.data,
  };
}

function Bolinha({ ligado }: { ligado: boolean }) {
  return <span className={`inline-block size-2 rounded-full ${ligado ? 'bg-success' : 'bg-destructive'}`} />;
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
              <p className="py-8 text-center text-sm text-muted-foreground">O gráfico diário chega na Fase 4.</p>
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
            <EmptyState icone={PieChart} titulo="Nenhum produto coletado ainda" className="py-8" />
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
