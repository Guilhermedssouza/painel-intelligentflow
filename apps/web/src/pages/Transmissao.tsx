import { INTERVALO_MIN_WHATSAPP, INTERVALO_TRANSMISSAO, LIMITE_TEXTO_TRANSMISSAO, validarTransmissao, type ResultadoDestinoTransmissao, type StatusTransmissao } from '@intelligentflow/core';
import { Radio } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { Bloqueado } from '@/components/Bloqueado';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { formatarDataHora } from '@/lib/datas';
import { supabase } from '@/lib/supabase';
import { useConsulta } from '@/lib/useConsulta';
import { chamarWorker } from '@/lib/worker';

interface DestinoTx {
  id: string;
  name: string | null;
  external_id: string;
  channel: 'telegram' | 'whatsapp';
}

interface LinhaTransmissao {
  id: string;
  text: string;
  destination_ids: string[] | null;
  scheduled_at: string | null;
  interval_seconds: number;
  status: StatusTransmissao;
  results: ResultadoDestinoTransmissao[] | null;
  sent_at: string | null;
  created_at: string;
}

const STATUS: Record<StatusTransmissao, { rotulo: string; variante: 'secondary' | 'warning' | 'success' | 'destructive' | 'outline' }> = {
  rascunho: { rotulo: 'Rascunho', variante: 'outline' },
  agendada: { rotulo: 'Agendada', variante: 'secondary' },
  enviando: { rotulo: 'Enviando', variante: 'warning' },
  concluida: { rotulo: 'Concluída', variante: 'success' },
  falhou: { rotulo: 'Falhou', variante: 'destructive' },
  cancelada: { rotulo: 'Cancelada', variante: 'outline' },
};

async function carregar(): Promise<{ destinos: DestinoTx[]; wa: string | null; transmissoes: LinhaTransmissao[] }> {
  const [d, w, t] = await Promise.all([
    supabase.from('destinations').select('id, name, external_id, channel').in('channel', ['telegram', 'whatsapp']).eq('active', true).order('name'),
    supabase.from('channel_whatsapp').select('status').maybeSingle(),
    supabase
      .from('broadcasts')
      .select('id, text, destination_ids, scheduled_at, interval_seconds, status, results, sent_at, created_at')
      .order('created_at', { ascending: false })
      .limit(50),
  ]);
  if (d.error) throw new Error(d.error.message);
  if (t.error) throw new Error(t.error.message);
  const todos = (d.data ?? []) as DestinoTx[];
  // Mesma ordem do worker: Telegram primeiro, depois WhatsApp.
  const destinos = [...todos.filter((x) => x.channel === 'telegram'), ...todos.filter((x) => x.channel === 'whatsapp')];
  return { destinos, wa: (w.data?.status as string | undefined) ?? null, transmissoes: (t.data ?? []) as LinhaTransmissao[] };
}

/** "2026-10-26T18:30" (datetime-local, horário do navegador) → ISO. Vazio = enviar agora. */
const paraIso = (local: string): string | null => (local ? new Date(local).toISOString() : null);

export function Transmissao() {
  const auth = useAuth();
  const [versao, setVersao] = useState(0);
  const { dados, erro } = useConsulta(carregar, [auth.conta?.id, versao]);
  const [texto, setTexto] = useState('');
  const [todos, setTodos] = useState(true);
  const [escolhidos, setEscolhidos] = useState<Set<string>>(new Set());
  const [agendar, setAgendar] = useState(false);
  const [quando, setQuando] = useState('');
  const [intervalo, setIntervalo] = useState(String(INTERVALO_TRANSMISSAO.padrao));
  const [erros, setErros] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const destinos = dados?.destinos ?? [];
  const nomeDestino = (id: string) => destinos.find((d) => d.id === id)?.name ?? 'destino removido';
  const idsTg = new Set(destinos.filter((d) => d.channel === 'telegram').map((d) => d.id));
  const idsWa = new Set(destinos.filter((d) => d.channel === 'whatsapp').map((d) => d.id));
  const comWhatsapp = todos ? idsWa.size > 0 : [...escolhidos].some((id) => idsWa.has(id));
  const waDesconectado = comWhatsapp && dados?.wa !== 'conectado';

  // Com grupo de WhatsApp na transmissão, o intervalo padrão sobe para o mínimo seguro (o dono ainda pode aumentar).
  useEffect(() => {
    if (comWhatsapp && Number(intervalo) < INTERVALO_MIN_WHATSAPP) setIntervalo(String(INTERVALO_MIN_WHATSAPP));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comWhatsapp]);

  async function enviar() {
    setMsg(null);
    const corpo = {
      text: texto,
      destination_ids: todos ? [] : [...escolhidos],
      scheduled_at: agendar ? paraIso(quando) : null,
      interval_seconds: Number(intervalo),
    };
    // Valida aqui só para avisar rápido; o worker valida de novo (é ele que vale).
    const v = validarTransmissao(corpo, { destinosTelegramAtivos: idsTg, destinosWhatsappAtivos: idsWa, agoraMs: Date.now() });
    const extras = !todos && escolhidos.size === 0 ? ['Escolha pelo menos um destino (ou marque "Todos").'] : [];
    if (!v.ok || extras.length) return setErros([...(v.ok ? [] : v.erros), ...extras]);
    setErros([]);
    setOcupado(true);
    const r = await chamarWorker<{ transmissao: { id: string; status: string } }>('/transmissoes', corpo);
    setOcupado(false);
    if (!r.ok) return setErros([r.erro]);
    setMsg(r.transmissao.status === 'agendada' ? 'Transmissão agendada.' : 'Enviando… a lista abaixo mostra o resultado de cada destino.');
    setTexto('');
    setVersao((n) => n + 1);
    // "Enviando": atualiza a lista de novo depois de um tempo, para mostrar o resultado.
    if (r.transmissao.status !== 'agendada') window.setTimeout(() => setVersao((n) => n + 1), 5_000);
  }

  async function acao(t: LinhaTransmissao, tipo: 'cancelar' | 'excluir') {
    setMsg(null);
    const r = tipo === 'cancelar' ? await chamarWorker(`/transmissoes/${t.id}/cancelar`) : await chamarWorker(`/transmissoes/${t.id}`, undefined, 'DELETE');
    if (!r.ok) return setErros([r.erro]);
    setVersao((n) => n + 1);
  }

  return (
    <>
      <PageHeader ajuda="transmissao"
        titulo="Transmissão"
        subtitulo="Programe avisos rápidos, recados e cupons relâmpago para todos os seus grupos de uma vez."
        acoes={
          <Button variant="outline" size="sm" onClick={() => setVersao((n) => n + 1)}>
            Atualizar
          </Button>
        }
      />
      <Bloqueado recurso="transmissao">
        <Card className="mb-6 space-y-4 p-4">
          <div className="space-y-1.5">
            <Label htmlFor="tx-texto">Mensagem</Label>
            <Textarea id="tx-texto" rows={5} value={texto} maxLength={LIMITE_TEXTO_TRANSMISSAO} onChange={(e) => setTexto(e.target.value)} placeholder="Ex.: ⚡ Cupom relâmpago: 20% OFF até as 22h! Link na mensagem fixada." />
            <p className="text-xs text-muted-foreground">
              {texto.length} / {LIMITE_TEXTO_TRANSMISSAO} caracteres · no Telegram sai como texto simples; no WhatsApp, *negrito* e _itálico_ funcionam e o
              primeiro link ganha prévia.
            </p>
          </div>

          <div className="space-y-2">
            <Label>Destinos</Label>
            {destinos.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum destino ativo. Conecte o Telegram ou o WhatsApp em Canais e adicione um canal ou grupo.</p>
            ) : (
              <>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={todos} onChange={(e) => setTodos(e.target.checked)} /> Todos os destinos ativos ({destinos.length})
                </label>
                {!todos && (
                  <div className="grid gap-1.5 pl-6 sm:grid-cols-2">
                    {destinos.map((d) => (
                      <label key={d.id} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={escolhidos.has(d.id)}
                          onChange={(e) =>
                            setEscolhidos((s) => {
                              const n = new Set(s);
                              if (e.target.checked) n.add(d.id);
                              else n.delete(d.id);
                              return n;
                            })
                          }
                        />
                        {d.name ?? d.external_id}
                        <Badge variant="outline" className="text-[10px]">
                          {d.channel === 'whatsapp' ? 'WhatsApp' : 'Telegram'}
                        </Badge>
                      </label>
                    ))}
                  </div>
                )}
              </>
            )}
            {waDesconectado && <p className="text-xs text-warning">O WhatsApp está desconectado: os grupos do WhatsApp vão falhar até você conectar em Canais.</p>}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-sm font-medium">
                <Checkbox checked={agendar} onChange={(e) => setAgendar(e.target.checked)} /> Agendar
              </label>
              {agendar && <Input type="datetime-local" value={quando} onChange={(e) => setQuando(e.target.value)} aria-label="Data e hora do envio" />}
              <p className="text-xs text-muted-foreground">{agendar ? 'Horário do seu computador. Sai no minuto agendado (até 1 min de atraso).' : 'Sem agendar, envia agora.'}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tx-intervalo">Intervalo entre destinos (segundos)</Label>
              <Input
                id="tx-intervalo"
                type="number"
                min={comWhatsapp ? INTERVALO_MIN_WHATSAPP : INTERVALO_TRANSMISSAO.min}
                max={INTERVALO_TRANSMISSAO.max}
                value={intervalo}
                onChange={(e) => setIntervalo(e.target.value)}
              />
              {comWhatsapp && <p className="text-xs text-muted-foreground">Com grupo de WhatsApp: mínimo {INTERVALO_MIN_WHATSAPP} s, para proteger o número.</p>}
            </div>
          </div>

          {erros.length > 0 && (
            <ul className="space-y-1 text-sm text-destructive">
              {erros.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          {msg && <p className="text-sm text-success">{msg}</p>}
          <Button onClick={() => void enviar()} disabled={ocupado || destinos.length === 0}>
            {agendar ? 'Agendar transmissão' : 'Enviar agora'}
          </Button>
        </Card>

        {erro && <p className="mb-4 text-sm text-destructive">Não foi possível carregar as transmissões: {erro}</p>}

        {dados && dados.transmissoes.length === 0 ? (
          <EmptyState icone={Radio} titulo="Nenhuma transmissão criada ainda" />
        ) : (
          <ul className="space-y-3">
            {(dados?.transmissoes ?? []).map((t) => {
              const st = STATUS[t.status] ?? STATUS.rascunho;
              const resultados = Array.isArray(t.results) ? t.results : [];
              const ok = resultados.filter((r) => r.ok).length;
              return (
                <li key={t.id}>
                  <Card className="space-y-2 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={st.variante}>{st.rotulo}</Badge>
                      <span className="text-xs text-muted-foreground">
                        {t.status === 'agendada' && t.scheduled_at ? `para ${formatarDataHora(t.scheduled_at)}` : `criada ${formatarDataHora(t.created_at)}`}
                        {t.sent_at ? ` · terminou ${formatarDataHora(t.sent_at)}` : ''}
                        {' · '}
                        {t.destination_ids && t.destination_ids.length > 0 ? t.destination_ids.map(nomeDestino).join(', ') : 'todos os destinos'}
                      </span>
                      <div className="ml-auto flex gap-2">
                        {t.status === 'agendada' && (
                          <Button size="sm" variant="outline" onClick={() => void acao(t, 'cancelar')}>
                            Cancelar
                          </Button>
                        )}
                        {t.status !== 'enviando' && (
                          <Button size="sm" variant="ghost" onClick={() => void acao(t, 'excluir')}>
                            Excluir
                          </Button>
                        )}
                      </div>
                    </div>
                    {/* texto puro: o React escapa; nunca dangerouslySetInnerHTML */}
                    <p className="whitespace-pre-wrap text-sm">{t.text}</p>
                    {resultados.length > 0 && (
                      <div className="text-xs">
                        <p className="text-muted-foreground">
                          {ok} de {resultados.length} destino(s) receberam
                        </p>
                        <ul className="mt-1 space-y-0.5">
                          {resultados.map((r, i) => (
                            <li key={`${r.destination_id}-${i}`} className={r.ok ? 'text-success' : 'text-destructive'}>
                              {r.ok ? '✓' : '✗'} {r.nome || 'Transmissão'}
                              {r.erro ? `: ${r.erro}` : ''}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </Bloqueado>
    </>
  );
}
