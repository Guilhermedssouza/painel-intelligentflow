import { hrefInterno, ordenarAvisos } from '@intelligentflow/core';
import { BellRing } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { type Aviso, avisosAbertos, dispensarAviso } from '@/lib/avisos';
import { contar } from '@/lib/consultas';
import { formatarDataHora } from '@/lib/datas';
import { useConsulta } from '@/lib/useConsulta';

const NIVEL = {
  critico: { rotulo: 'Crítico', variante: 'destructive' },
  atencao: { rotulo: 'Atenção', variante: 'warning' },
  info: { rotulo: 'Informação', variante: 'secondary' },
} as const;

async function carregar() {
  const [avisos, marketplaces, grupos, regras] = await Promise.all([
    avisosAbertos(),
    contar('marketplace_status', (q) => q.eq('status', 'conectado')),
    contar('dispatch_groups', (q) => q.eq('active', true)),
    contar('automations', (q) => q.eq('dispatch_enabled', true)),
  ]);
  return { avisos, marketplaces, grupos, regras };
}

export function Avisos() {
  const auth = useAuth();
  const { dados, erro } = useConsulta(carregar, [auth.conta?.id]);
  const [dispensados, setDispensados] = useState<Set<string>>(new Set());
  const [falha, setFalha] = useState<string | null>(null);

  const avisos = ordenarAvisos((dados?.avisos ?? []).filter((a) => !dispensados.has(a.id)));
  const criticos = avisos.filter((a) => a.level === 'critico').length;
  const n = (v: number | undefined) => (v === undefined ? '—' : v);

  async function dispensar(a: Aviso) {
    setFalha(null);
    try {
      await dispensarAviso(a.id);
      setDispensados((s) => new Set(s).add(a.id));
    } catch (e) {
      setFalha(`Não foi possível dispensar o aviso: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return (
    <>
      <PageHeader ajuda="avisos"
        titulo="Avisos"
        subtitulo="Alertas automáticos sobre o status das automações e integrações."
        acoes={<Badge variant={criticos > 0 ? 'destructive' : 'secondary'}>{criticos === 1 ? '1 crítico' : `${criticos} críticos`}</Badge>}
      />
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard rotulo="Marketplaces" valor={n(dados?.marketplaces)} />
        <StatCard rotulo="Grupos ativos" valor={n(dados?.grupos)} />
        <StatCard rotulo="Regras ativas" valor={n(dados?.regras)} />
      </div>

      {erro && <p className="mb-4 text-sm text-destructive">Não foi possível carregar os avisos: {erro}</p>}
      {falha && <p className="mb-4 text-sm text-destructive">{falha}</p>}

      {dados && avisos.length === 0 ? (
        <EmptyState icone={BellRing} titulo="Nenhum aviso no momento" />
      ) : (
        <ul className="space-y-3">
          {avisos.map((a) => {
            const nivel = NIVEL[a.level] ?? NIVEL.info;
            const href = hrefInterno(a.action_href);
            return (
              <li key={a.id}>
                <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                  <Badge variant={nivel.variante} className="self-start">
                    {nivel.rotulo}
                  </Badge>
                  <div className="min-w-0 flex-1">
                    {/* texto puro: o React escapa; nunca dangerouslySetInnerHTML */}
                    <p className="text-sm">{a.message}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{formatarDataHora(a.created_at)}</p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {href && a.action_label && (
                      <Button asChild size="sm">
                        <Link to={href}>{a.action_label}</Link>
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => void dispensar(a)}>
                      Dispensar
                    </Button>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
