import { explicarRodada, validarTetos, type DadosConfigTetos, type LinhaGrupo } from '@intelligentflow/core';
import { AlertTriangle, Loader2, Pause, Pencil, Play, Plus, Shuffle, Trash2, Workflow } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Carregando } from '@/components/Carregando';
import { ChipLoja } from '@/components/ChipLoja';
import { Confirmar } from '@/components/Confirmar';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { formatarDataHora } from '@/lib/datas';
import { supabase } from '@/lib/supabase';
import { chamarWorker } from '@/lib/worker';
import { FormAutomacao } from './automacoes/FormAutomacao';
import { ROTULO_STATUS_RODADA, rotuloIntervalo, type AutomacaoPainel, type PainelAutomacoes } from './automacoes/tipos';

const CAMPOS_TETOS: { chave: keyof DadosConfigTetos; rotulo: string }[] = [
  { chave: 'cap_day_tg', rotulo: 'Telegram por dia (por destino)' },
  { chave: 'cap_hour_tg', rotulo: 'Telegram por hora (por destino)' },
  { chave: 'cap_day_wa', rotulo: 'WhatsApp por dia (por destino)' },
  { chave: 'cap_hour_wa', rotulo: 'WhatsApp por hora (por destino)' },
  { chave: 'cap_hour_wa_instance', rotulo: 'WhatsApp por hora (número, todos os grupos)' },
];

function Tetos({ painel, aoSalvar }: { painel: PainelAutomacoes; aoSalvar: () => void }) {
  const [valores, setValores] = useState<Record<string, string>>(() => Object.fromEntries(CAMPOS_TETOS.map((c) => [c.chave, String(painel.configuracoes[c.chave])])));
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const salvar = async () => {
    const v = validarTetos(Object.fromEntries(Object.entries(valores).map(([k, x]) => [k, Number(x)])));
    if (!v.ok) return setMsg({ ok: false, texto: v.erros.join(' ') });
    setSalvando(true);
    const r = await chamarWorker('/automations/caps', v.dados);
    setSalvando(false);
    setMsg(r.ok ? { ok: true, texto: 'Tetos salvos.' } : { ok: false, texto: r.erro });
    if (r.ok) aoSalvar();
  };
  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle>Tetos por destino (anti-ban)</CardTitle>
        <CardDescription>Somam todas as automações e o envio manual que apontam para o mesmo canal ou grupo. Bateu o teto, o resto da rodada fica para a próxima.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {CAMPOS_TETOS.map((c) => (
            <div key={c.chave} className="space-y-1.5">
              <Label htmlFor={`teto-${c.chave}`} className="text-xs">
                {c.rotulo}
              </Label>
              <Input id={`teto-${c.chave}`} inputMode="numeric" value={valores[c.chave]} onChange={(e) => setValores((v) => ({ ...v, [c.chave]: e.target.value }))} />
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" size="sm" onClick={salvar} disabled={salvando}>
            {salvando && <Loader2 className="animate-spin" />} Salvar tetos
          </Button>
          {msg && <span className={`text-sm ${msg.ok ? 'text-success' : 'text-destructive'}`}>{msg.texto}</span>}
        </div>
        {painel.destinos.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-1 pr-3 font-normal">Destino</th>
                  <th className="py-1 pr-3 font-normal">Canal</th>
                  <th className="py-1 pr-3 font-normal">Hoje / teto</th>
                  <th className="py-1 font-normal">Última hora / teto</th>
                </tr>
              </thead>
              <tbody>
                {painel.destinos.map((d) => (
                  <tr key={d.id} className="border-t" data-testid="uso-destino">
                    <td className="py-1.5 pr-3">{d.name}</td>
                    <td className="py-1.5 pr-3">{d.channel === 'telegram' ? 'Telegram' : 'WhatsApp'}</td>
                    <td className={`py-1.5 pr-3 tabular-nums ${d.hoje >= d.teto_dia ? 'font-medium text-warning' : ''}`}>
                      {d.hoje} / {d.teto_dia} hoje
                    </td>
                    <td className="py-1.5 tabular-nums">
                      {d.ultima_hora} / {d.teto_hora}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function CartaoAutomacao({
  a,
  ocupado,
  aoAlternar,
  aoRodar,
  aoEditar,
  aoExcluir,
}: {
  a: AutomacaoPainel;
  ocupado: boolean;
  aoAlternar: (v: boolean) => void;
  aoRodar: () => void;
  aoEditar: () => void;
  aoExcluir: () => void;
}) {
  const r = a.ultima_rodada;
  const explicacao = r ? explicarRodada(r) : null;
  const titulo = a.kind === 'mix' ? 'Mix de lojas' : (a.grupos[0]?.name ?? 'Grupo removido');
  return (
    <Card data-testid="cartao-automacao">
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="flex min-w-0 items-center gap-2 break-words">
            {a.kind === 'mix' && <Shuffle className="size-4 shrink-0 text-brand-cyan" />}
            {titulo}
          </CardTitle>
          <div className="flex shrink-0 items-center gap-2">
            {a.em_andamento && <Badge variant="brand">Rodando</Badge>}
            <Badge variant={a.dispatch_enabled ? 'success' : 'secondary'}>{a.dispatch_enabled ? 'Ativa' : 'Desligada'}</Badge>
            <Switch checked={a.dispatch_enabled} onChange={aoAlternar} disabled={ocupado} aria-label={a.dispatch_enabled ? `Desligar ${titulo}` : `Ligar ${titulo}`} />
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {a.lojas.map((m) => (
            <ChipLoja key={m} marketplace={m} />
          ))}
          {a.grupos.some((g) => g.geral) && <Badge variant="secondary">Geral — a loja escolhe os produtos</Badge>}
        </div>
      </CardHeader>
      <CardContent className="space-y-1 text-sm text-muted-foreground">
        {a.kind === 'mix' && <p>Grupos: <span className="text-foreground">{a.grupos.map((g) => g.name).join(', ') || '—'}</span></p>}
        <p>
          {a.modo_agenda.modo === 'horas' ? 'Horários do grupo' : `A cada ${rotuloIntervalo(a.interval_min)}`} · janela{' '}
          <span className="text-foreground tabular-nums">
            {a.window_start.slice(0, 5)}–{a.window_end.slice(0, 5)}
          </span>
        </p>
        <p>
          Por rodada: <span className="text-foreground">Telegram {a.items_per_round_tg}</span> ·{' '}
          <span className="text-foreground">{a.send_whatsapp ? `WhatsApp ${a.items_per_round_wa}` : 'WhatsApp desligado'}</span>
        </p>
        <p>
          Entre posts: TG {a.gap_tg_min_s}–{a.gap_tg_max_s} s{a.send_whatsapp ? ` · WA ${a.gap_wa_min_s}–${a.gap_wa_max_s} s` : ''}
        </p>
        <p>
          Próxima rodada: <span className="text-foreground">{a.dispatch_enabled ? formatarDataHora(a.next_cycle_at) : '—'}</span>
        </p>
        {a.dispatch_enabled && <p className="text-xs">{a.previa}</p>}
        {a.modo_agenda.modo === 'intervalo' && a.modo_agenda.horasForaDaJanela && (
          <p className="text-xs text-warning">Nenhuma hora marcada no grupo cai na janela: vale o intervalo.</p>
        )}
        <p>
          Última rodada:{' '}
          {r ? (
            <span className="text-foreground">
              {formatarDataHora(r.started_at)} · {ROTULO_STATUS_RODADA[r.status]} · {r.sent_tg} TG / {r.sent_wa} WA enviados · {r.discarded} descartados
            </span>
          ) : (
            '—'
          )}
        </p>
        {explicacao && (
          <details open={explicacao.nadaSaiu} className={explicacao.nadaSaiu ? 'rounded-md bg-warning/10 px-3 py-2 text-xs text-warning' : 'text-xs'} data-testid="explicacao-rodada">
            <summary className="cursor-pointer font-medium">{explicacao.titulo}</summary>
            <div className="mt-1 space-y-1">
              <p>{explicacao.resumo}</p>
              {explicacao.descartes.length > 0 && <p>Descartados: {explicacao.descartes.join(' · ')}</p>}
              {explicacao.notas.length > 0 && (
                <ul className="list-disc pl-5">
                  {explicacao.notas.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              )}
            </div>
          </details>
        )}
        {a.paused_reason && !a.dispatch_enabled && (
          <p className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive" role="alert">
            {a.paused_reason}
          </p>
        )}
        {a.conflitos.map((c) => (
          <p key={c} className="rounded-md bg-warning/10 px-3 py-2 text-xs text-warning" role="alert">
            {c}
          </p>
        ))}
      </CardContent>
      <CardContent className="mt-auto flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={aoRodar} disabled={ocupado || a.em_andamento}>
          <Play /> Rodar agora
        </Button>
        <Button variant="outline" size="sm" onClick={aoEditar} disabled={ocupado}>
          <Pencil /> Editar
        </Button>
        <Button variant="ghost" size="sm" onClick={aoExcluir} disabled={ocupado} className="text-destructive">
          <Trash2 /> Excluir
        </Button>
      </CardContent>
    </Card>
  );
}

export function Automacoes() {
  const [painel, setPainel] = useState<PainelAutomacoes | null>(null);
  const [grupos, setGrupos] = useState<LinhaGrupo[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [form, setForm] = useState<{ aberto: boolean; automacao: AutomacaoPainel | null }>({ aberto: false, automacao: null });
  const [excluir, setExcluir] = useState<AutomacaoPainel | null>(null);

  const carregar = useCallback(async () => {
    const [r, g] = await Promise.all([chamarWorker<PainelAutomacoes>('/automations/painel'), supabase.from('dispatch_groups').select('*').order('created_at')]);
    if (!r.ok) return setErro(r.erro);
    setErro(null);
    setPainel(r);
    setGrupos((g.data ?? []) as LinhaGrupo[]);
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);
  // Enquanto alguma rodada roda, atualiza sozinho.
  useEffect(() => {
    if (!painel?.automacoes.some((a) => a.em_andamento)) return;
    const t = setInterval(() => void carregar(), 10_000);
    return () => clearInterval(t);
  }, [painel, carregar]);

  const acao = async (fn: () => Promise<{ ok: boolean; erro?: string }>, sucesso?: string) => {
    setOcupado(true);
    setAviso(null);
    const r = await fn();
    setOcupado(false);
    if (!r.ok) setAviso(r.erro ?? 'Falhou.');
    else if (sucesso) setAviso(sucesso);
    await carregar();
  };

  if (!painel && !erro) return <Carregando />;
  const pausadas = !!painel?.configuracoes.paused_all;
  const comAutomacao = new Set((painel?.automacoes ?? []).filter((a) => a.kind === 'grupo' && a.group_id).map((a) => a.group_id!));

  return (
    <>
      <PageHeader ajuda="automacoes"
        titulo="Automações"
        subtitulo="Rodadas automáticas: a cada intervalo, dentro da janela, o robô busca ofertas frescas e posta alguns itens por canal."
        acoes={
          painel && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant={pausadas ? 'brand' : 'destructive'}
                disabled={ocupado}
                onClick={() => acao(() => chamarWorker('/automations/pause-all', { pausar: !pausadas }), pausadas ? 'Automações retomadas.' : 'Todas as automações foram pausadas.')}
              >
                {pausadas ? <Play /> : <Pause />} {pausadas ? 'Retomar automações' : 'Pausar todas as automações'}
              </Button>
              <Button variant="outline" onClick={() => setForm({ aberto: true, automacao: null })} disabled={ocupado}>
                <Plus /> Nova automação
              </Button>
            </div>
          )
        }
      />
      {erro && (
        <p className="mb-4 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
          {erro}
        </p>
      )}
      {aviso && (
        <p className="mb-4 rounded-md bg-muted px-3 py-2 text-sm" role="status">
          {aviso}
        </p>
      )}
      {painel && (
        <>
          {pausadas && (
            <p className="mb-4 flex items-center gap-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
              <AlertTriangle className="size-4 shrink-0" /> Todas as automações estão pausadas desde {formatarDataHora(painel.configuracoes.paused_all_at)}. Nada sai até você retomar.
            </p>
          )}
          <p className="mb-4 flex items-center gap-2 rounded-md bg-warning/10 px-3 py-2 text-sm text-warning" role="note">
            <AlertTriangle className="size-4 shrink-0" /> {painel.aviso_whatsapp}
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatCard rotulo="Frescos p/ enviar" valor={painel.cards.frescos} />
            <StatCard rotulo="Buscados hoje" valor={painel.cards.buscados_hoje} />
            <StatCard rotulo="Último disparo" valor={formatarDataHora(painel.cards.ultimo_disparo)} />
          </div>

          {painel.automacoes.length === 0 ? (
            <Card className="mt-6">
              <CardContent>
                <EmptyState
                  icone={Workflow}
                  titulo={grupos.length ? 'Nenhuma automação ainda' : 'Nenhum grupo de disparo ainda'}
                  descricao={grupos.length ? 'Crie uma automação para um grupo (ou um Mix de lojas).' : 'A automação usa as lojas, filtros e destinos de um grupo de disparo.'}
                  acao={
                    grupos.length ? (
                      <Button variant="brand" onClick={() => setForm({ aberto: true, automacao: null })}>
                        <Plus /> Nova automação
                      </Button>
                    ) : (
                      <Button variant="outline" asChild>
                        <Link to="/grupos">Criar grupo</Link>
                      </Button>
                    )
                  }
                  className="py-8"
                />
              </CardContent>
            </Card>
          ) : (
            <div className="mt-6 grid gap-3 lg:grid-cols-2">
              {painel.automacoes.map((a) => (
                <CartaoAutomacao
                  key={a.id}
                  a={a}
                  ocupado={ocupado}
                  aoAlternar={(v) => acao(() => chamarWorker(`/automations/${a.id}/active`, { ativo: v }))}
                  aoRodar={() => acao(() => chamarWorker(`/automations/${a.id}/run`), 'Rodada iniciada. Ela respeita os tetos; acompanhe aqui e no Histórico.')}
                  aoEditar={() => setForm({ aberto: true, automacao: a })}
                  aoExcluir={() => setExcluir(a)}
                />
              ))}
            </div>
          )}

          <Tetos key={JSON.stringify(painel.configuracoes)} painel={painel} aoSalvar={carregar} />
        </>
      )}

      {form.aberto && (
        <FormAutomacao
          aberto
          automacao={form.automacao}
          grupos={grupos}
          gruposComAutomacao={comAutomacao}
          aoFechar={() => setForm({ aberto: false, automacao: null })}
          aoSalvar={() => {
            setForm({ aberto: false, automacao: null });
            void carregar();
          }}
        />
      )}
      <Confirmar
        aberto={!!excluir}
        titulo="Excluir automação?"
        texto="A rodada em andamento para. O grupo, a fila e o Histórico continuam."
        ocupado={ocupado}
        aoCancelar={() => setExcluir(null)}
        aoConfirmar={() => {
          const a = excluir!;
          setExcluir(null);
          void acao(() => chamarWorker(`/automations/${a.id}`, undefined, 'DELETE'));
        }}
      />
    </>
  );
}
