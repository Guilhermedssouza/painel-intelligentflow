import { SELO_GRUPO_GERAL, ehGrupoGeral, type LinhaGrupo } from '@intelligentflow/core';
import { Copy, Pencil, Trash2 } from 'lucide-react';
import { ChipLoja } from '@/components/ChipLoja';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import type { DadosGrupos } from './dados';

/** Card de um grupo na lista: lojas, modo, destinos WA/TG, enviados hoje / máx. por dia, ativo e ações. */
export function CartaoGrupo({
  grupo,
  dados,
  ocupado,
  aoEditar,
  aoDuplicar,
  aoExcluir,
  aoAlternarAtivo,
}: {
  grupo: LinhaGrupo;
  dados: DadosGrupos;
  ocupado: boolean;
  aoEditar: () => void;
  aoDuplicar: () => void;
  aoExcluir: () => void;
  aoAlternarAtivo: (v: boolean) => void;
}) {
  const ligados = (dados.ligacoes[grupo.id] ?? []).map((id) => dados.destinos.find((d) => d.id === id)).filter((d) => !!d);
  const wa = ligados.filter((d) => d!.channel === 'whatsapp').length;
  const tg = ligados.filter((d) => d!.channel === 'telegram').length;
  const hoje = dados.enviadosHoje[grupo.id] ?? 0;

  return (
    <Card data-testid="cartao-grupo">
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="min-w-0 break-words">{grupo.name}</CardTitle>
          <div className="flex shrink-0 items-center gap-2">
            <Badge variant={grupo.active ? 'success' : 'secondary'}>{grupo.active ? 'Ativo' : 'Pausado'}</Badge>
            <Switch checked={grupo.active} onChange={aoAlternarAtivo} disabled={ocupado} aria-label={grupo.active ? `Pausar ${grupo.name}` : `Ativar ${grupo.name}`} />
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {grupo.marketplaces.map((m) => (
            <ChipLoja key={m} marketplace={m} />
          ))}
          {ehGrupoGeral(grupo) && (
            <Badge variant="secondary" title="Sem keywords obrigatórias">
              {SELO_GRUPO_GERAL}
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-1 text-sm text-muted-foreground">
        <p>
          Modo: <span className="text-foreground">{grupo.mode === 'automatico' ? 'Automático' : 'Manual'}</span>
        </p>
        <p>
          Destinos: <span className="text-foreground">{wa} WhatsApp · {tg} Telegram</span>
        </p>
        <p>
          Enviados hoje: <span className="text-foreground tabular-nums">{hoje} / {grupo.max_offers_day}</span>
        </p>
      </CardContent>
      <CardContent className="mt-auto flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={aoEditar} disabled={ocupado}>
          <Pencil /> Editar
        </Button>
        <Button variant="outline" size="sm" onClick={aoDuplicar} disabled={ocupado}>
          <Copy /> Duplicar
        </Button>
        <Button variant="ghost" size="sm" onClick={aoExcluir} disabled={ocupado} className="text-destructive">
          <Trash2 /> Excluir
        </Button>
      </CardContent>
    </Card>
  );
}
