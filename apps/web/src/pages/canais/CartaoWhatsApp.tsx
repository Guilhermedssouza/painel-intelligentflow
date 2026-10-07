import { AlertTriangle, CheckCircle2, Link2, Loader2, MessageCircle, QrCode, RefreshCw, RotateCcw, Smartphone, Unplug, XCircle } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';
import { formatarTelefone } from '@/lib/telefone';
import { chamarWorker, workerNaoConfigurado } from '@/lib/worker';

type StatusWa = 'conectado' | 'conectando' | 'desconectado';

interface EstadoWa {
  status: StatusWa;
  instancia?: string;
  telefone?: string | null;
  nome?: string | null;
  foto?: string | null;
  qr: { base64: string | null; codigo: string | null } | null;
  aviso?: string;
}

interface GrupoWa {
  id: string;
  name: string | null;
  external_id: string;
  participants: number | null;
  active: boolean;
}

interface Convite {
  link: string;
  nome: string;
  participantes: number | null;
}

type Aviso = { tipo: 'ok' | 'erro'; texto: string } | null;

/** De quanto em quanto tempo o painel pergunta o estado enquanto espera conectar. */
const INTERVALO_MS = 3000;

function Mensagem({ aviso }: { aviso: Aviso }) {
  if (!aviso) return null;
  const Icone = aviso.tipo === 'ok' ? CheckCircle2 : XCircle;
  return (
    <p className={`flex items-start gap-1.5 text-sm ${aviso.tipo === 'ok' ? 'text-success' : 'text-destructive'}`} role="status">
      <Icone className="mt-0.5 size-4 shrink-0" />
      {aviso.texto}
    </p>
  );
}

const ROTULO: Record<StatusWa, { texto: string; variante: 'success' | 'warning' | 'secondary' }> = {
  conectado: { texto: 'CONECTADO', variante: 'success' },
  conectando: { texto: 'CONECTANDO', variante: 'warning' },
  desconectado: { texto: 'DESCONECTADO', variante: 'secondary' },
};

const numeroValido = (s: string) => /^55[1-9]\d\d{8,9}$/.test(s.replace(/\D/g, ''));

export function CartaoWhatsApp() {
  const { conta } = useAuth();
  const [estado, setEstado] = useState<EstadoWa | null>(null);
  const [grupos, setGrupos] = useState<GrupoWa[]>([]);
  const [aba, setAba] = useState<'qr' | 'codigo'>('qr');
  const [numero, setNumero] = useState('');
  const [acompanhando, setAcompanhando] = useState(false);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [avisoGrupo, setAvisoGrupo] = useState<Record<string, Aviso>>({});
  const [link, setLink] = useState('');
  const [convite, setConvite] = useState<Convite | null>(null);
  const [avisoConvite, setAvisoConvite] = useState<Aviso>(null);
  const montado = useRef(true);

  const carregarGrupos = useCallback(async () => {
    // RLS: só os grupos da conta do usuário.
    const { data } = await supabase
      .from('destinations')
      .select('id, name, external_id, participants, active')
      .eq('channel', 'whatsapp')
      .order('active', { ascending: false })
      .order('name');
    if (montado.current) setGrupos((data as GrupoWa[] | null) ?? []);
  }, []);

  const consultarEstado = useCallback(async () => {
    const r = await chamarWorker<Omit<EstadoWa, never>>('/wa/estado');
    if (!montado.current) return null;
    if (!r.ok) {
      setAviso({ tipo: 'erro', texto: r.erro });
      setAcompanhando(false);
      return null;
    }
    setEstado(r);
    return r;
  }, []);

  useEffect(() => {
    montado.current = true;
    void consultarEstado().then((r) => {
      if (r?.status === 'conectando') setAcompanhando(true);
    });
    void carregarGrupos();
    return () => {
      montado.current = false; // sair da tela para a renovação do QR
    };
  }, [consultarEstado, carregarGrupos, conta?.id]);

  // Renova o QR / código sozinho até conectar; para quando conecta ou ao sair da tela.
  useEffect(() => {
    if (!acompanhando) return;
    const id = window.setInterval(async () => {
      const r = await consultarEstado();
      if (r?.status === 'conectado') {
        setAcompanhando(false);
        setAviso({ tipo: 'ok', texto: 'WhatsApp conectado. Agora clique em Atualizar grupos.' });
      } else if (r?.status === 'desconectado') {
        // A Evolution desiste depois de muitos QRs sem leitura (QRCODE_LIMIT).
        setAcompanhando(false);
        setAviso({ tipo: 'erro', texto: 'O QR Code / código expirou sem leitura. Gere outro.' });
      }
    }, INTERVALO_MS);
    return () => window.clearInterval(id);
  }, [acompanhando, consultarEstado]);

  const status: StatusWa = estado?.status ?? 'desconectado';
  const conectado = status === 'conectado';

  async function conectar(e?: FormEvent) {
    e?.preventDefault();
    if (aba === 'codigo' && !numeroValido(numero)) {
      return setAviso({ tipo: 'erro', texto: 'Use o número com DDI 55 + DDD, só dígitos (ex.: 5511987654321).' });
    }
    setOcupado('conectar');
    setAviso(null);
    const r = await chamarWorker<EstadoWa>('/wa/conectar', aba === 'codigo' ? { modo: 'codigo', numero } : { modo: 'qr' });
    setOcupado(null);
    if (!r.ok) return setAviso({ tipo: 'erro', texto: r.erro });
    setEstado((atual) => ({ ...(atual ?? { status: 'desconectado', qr: null }), ...r }));
    setAcompanhando(r.status !== 'conectado');
    if (r.status === 'conectado') await consultarEstado();
  }

  async function desconectar() {
    if (!window.confirm('Desconectar o WhatsApp? O sistema para de enviar pelo WhatsApp até você ler um QR novo. Os grupos ficam salvos.')) return;
    setOcupado('desconectar');
    setAviso(null);
    setAcompanhando(false);
    const r = await chamarWorker('/wa/desconectar');
    setOcupado(null);
    setAviso(r.ok ? { tipo: 'ok', texto: 'WhatsApp desconectado.' } : { tipo: 'erro', texto: r.erro });
    await consultarEstado();
  }

  async function recriar() {
    if (
      !window.confirm(
        'Recriar a instância? Isso desconecta o número, apaga a instância na Evolution API e cria outra. Você vai precisar ler o QR de novo. Os grupos ficam salvos.',
      )
    )
      return;
    setOcupado('recriar');
    setAviso(null);
    const r = await chamarWorker<EstadoWa>('/wa/recriar');
    setOcupado(null);
    if (!r.ok) return setAviso({ tipo: 'erro', texto: r.erro });
    setAba('qr');
    setEstado((atual) => ({ ...(atual ?? { status: 'desconectado', qr: null }), ...r }));
    setAcompanhando(true);
  }

  async function atualizarGrupos() {
    setOcupado('grupos');
    setAviso(null);
    const r = await chamarWorker<{ total: number; novos: number; inativados: number }>('/wa/grupos/atualizar');
    setOcupado(null);
    if (!r.ok) return setAviso({ tipo: 'erro', texto: r.erro });
    setAviso({
      tipo: 'ok',
      texto: `${r.total} grupo(s) encontrados: ${r.novos} novo(s)${r.inativados ? `, ${r.inativados} marcado(s) como inativo(s)` : ''}.`,
    });
    await carregarGrupos();
  }

  async function consultarConvite(e: FormEvent) {
    e.preventDefault();
    setOcupado('convite');
    setAvisoConvite(null);
    setConvite(null);
    const r = await chamarWorker<{ nome: string; participantes: number | null }>('/wa/convite/consultar', { link });
    setOcupado(null);
    if (!r.ok) return setAvisoConvite({ tipo: 'erro', texto: r.erro });
    setConvite({ link, nome: r.nome, participantes: r.participantes });
  }

  async function entrarNoGrupo() {
    if (!convite) return;
    setOcupado('entrar');
    setAvisoConvite(null);
    const r = await chamarWorker<{ destino: GrupoWa }>('/wa/convite/entrar', { link: convite.link });
    setOcupado(null);
    if (!r.ok) return setAvisoConvite({ tipo: 'erro', texto: r.erro });
    setConvite(null);
    setLink('');
    setAvisoConvite({ tipo: 'ok', texto: `Entrou em "${r.destino.name ?? r.destino.external_id}".` });
    await carregarGrupos();
  }

  async function testar(id: string) {
    setOcupado(`teste:${id}`);
    setAvisoGrupo((a) => ({ ...a, [id]: null }));
    const r = await chamarWorker(`/wa/destinos/${id}/teste`);
    setOcupado(null);
    setAvisoGrupo((a) => ({ ...a, [id]: r.ok ? { tipo: 'ok', texto: 'Mensagem de teste enviada. Confira no WhatsApp.' } : { tipo: 'erro', texto: r.erro } }));
  }

  const qr = estado?.qr ?? null;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <MessageCircle className="size-5 text-success" /> WhatsApp
          </CardTitle>
          {estado ? <Badge variant={ROTULO[status].variante}>{ROTULO[status].texto}</Badge> : <Badge variant="secondary">…</Badge>}
        </div>
        <CardDescription>
          {conectado ? (
            <span className="flex items-center gap-2">
              {estado?.foto && <img src={estado.foto} alt="" className="size-6 rounded-full" referrerPolicy="no-referrer" />}
              <span>
                {estado?.nome ? `${estado.nome} · ` : ''}
                <span className="font-mono">{formatarTelefone(estado?.telefone)}</span>
              </span>
            </span>
          ) : (
            'Conecte o número que vai disparar nos grupos.'
          )}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-5">
        <p className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground" role="note">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
          Use um chip dedicado. Esta integração não é a API oficial do WhatsApp; há risco de banimento.
        </p>

        {workerNaoConfigurado && (
          <p className="text-sm text-destructive">O painel está sem o endereço do worker (VITE_WORKER_URL). Configure no Netlify.</p>
        )}
        {estado?.aviso && <Mensagem aviso={{ tipo: 'erro', texto: estado.aviso }} />}

        {!conectado && (
          <div className="space-y-4">
            <div className="flex gap-1 rounded-lg bg-muted p-1 text-sm" role="tablist">
              {(
                [
                  ['qr', 'QR Code', QrCode],
                  ['codigo', 'Código por número', Smartphone],
                ] as const
              ).map(([id, rotulo, Icone]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={aba === id}
                  onClick={() => setAba(id)}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 ${aba === id ? 'bg-card font-medium shadow-sm' : 'text-muted-foreground'}`}
                >
                  <Icone className="size-4" /> {rotulo}
                </button>
              ))}
            </div>

            {aba === 'qr' ? (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  No celular: WhatsApp → <strong>Aparelhos conectados</strong> → <strong>Conectar aparelho</strong> e aponte a câmera para o QR. Ele renova sozinho até conectar.
                </p>
                {qr?.base64 ? (
                  <img src={qr.base64} alt="QR Code para conectar o WhatsApp" className="mx-auto size-64 rounded-lg bg-white p-2" />
                ) : acompanhando ? (
                  <div className="flex h-64 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
                    <Loader2 className="mr-2 size-4 animate-spin" /> Gerando QR Code…
                  </div>
                ) : null}
                <Button variant="brand" onClick={() => conectar()} disabled={!!ocupado || workerNaoConfigurado}>
                  {ocupado === 'conectar' ? <Loader2 className="animate-spin" /> : <QrCode />} {qr?.base64 ? 'Gerar outro QR Code' : 'Gerar QR Code'}
                </Button>
              </div>
            ) : (
              <form onSubmit={conectar} className="space-y-3">
                <Label htmlFor="numero-wa">Número do WhatsApp (com DDI 55)</Label>
                <Input
                  id="numero-wa"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="5511987654321"
                  className="font-mono"
                  value={numero}
                  onChange={(e) => setNumero(e.target.value)}
                  disabled={!!ocupado}
                />
                {numero && !numeroValido(numero) && <p className="text-xs text-destructive">Use 55 + DDD + número (12 ou 13 dígitos).</p>}
                <Button type="submit" variant="brand" disabled={!numeroValido(numero) || !!ocupado || workerNaoConfigurado}>
                  {ocupado === 'conectar' && <Loader2 className="animate-spin" />} Gerar código
                </Button>
                {qr?.codigo ? (
                  <div className="space-y-2 rounded-lg border p-3 text-center">
                    <p className="font-mono text-3xl font-bold tracking-[0.3em]">{qr.codigo}</p>
                    <p className="text-xs text-muted-foreground">
                      No celular: WhatsApp → Aparelhos conectados → Conectar aparelho → <strong>Conectar com número de telefone</strong> e digite o código.
                    </p>
                  </div>
                ) : (
                  acompanhando && (
                    <p className="flex items-center text-sm text-muted-foreground">
                      <Loader2 className="mr-2 size-4 animate-spin" /> Gerando código…
                    </p>
                  )
                )}
              </form>
            )}
          </div>
        )}

        <Mensagem aviso={aviso} />

        {conectado && (
          <div className="space-y-5">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium">Grupos ({grupos.filter((g) => g.active).length} ativos)</p>
                <Button size="sm" variant="outline" onClick={atualizarGrupos} disabled={!!ocupado}>
                  {ocupado === 'grupos' ? <Loader2 className="animate-spin" /> : <RefreshCw />} Atualizar grupos
                </Button>
              </div>
              {ocupado === 'grupos' && <p className="text-xs text-muted-foreground">Buscando os grupos do número. Com muitos grupos, pode levar alguns minutos.</p>}
              {grupos.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum grupo ainda. Clique em Atualizar grupos.</p>
              ) : (
                <ul className="max-h-96 divide-y overflow-y-auto rounded-lg border">
                  {grupos.map((g) => (
                    <li key={g.id} className="space-y-1.5 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{g.name ?? g.external_id}</p>
                          <p className="font-mono text-xs text-muted-foreground">
                            {g.participants !== null ? `${g.participants} participantes · ` : ''}
                            {g.external_id}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {!g.active && <Badge variant="destructive">Inativo</Badge>}
                          <Button size="sm" variant="outline" disabled={!g.active || !!ocupado} onClick={() => testar(g.id)}>
                            {ocupado === `teste:${g.id}` && <Loader2 className="animate-spin" />} Enviar mensagem de teste
                          </Button>
                        </div>
                      </div>
                      <Mensagem aviso={avisoGrupo[g.id] ?? null} />
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <form onSubmit={consultarConvite} className="space-y-2">
              <Label htmlFor="convite-wa">Adicionar por link de convite</Label>
              <div className="flex gap-2">
                <Input
                  id="convite-wa"
                  placeholder="https://chat.whatsapp.com/…"
                  className="font-mono"
                  value={link}
                  onChange={(e) => {
                    setLink(e.target.value);
                    setConvite(null);
                  }}
                  disabled={!!ocupado}
                />
                <Button type="submit" variant="outline" disabled={!link.trim() || !!ocupado}>
                  {ocupado === 'convite' ? <Loader2 className="animate-spin" /> : <Link2 />} Consultar
                </Button>
              </div>
              <p className="text-xs text-warning">Entrar em muitos grupos em sequência é sinal de banimento. O sistema permite 1 entrada a cada 60 segundos.</p>
              {convite && (
                <div className="space-y-2 rounded-lg border p-3">
                  <p className="text-sm">
                    Entrar em <strong>{convite.nome}</strong>
                    {convite.participantes !== null && ` (${convite.participantes} participantes)`}?
                  </p>
                  <div className="flex gap-2">
                    <Button type="button" size="sm" variant="brand" onClick={entrarNoGrupo} disabled={!!ocupado}>
                      {ocupado === 'entrar' && <Loader2 className="animate-spin" />} Entrar no grupo
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setConvite(null)} disabled={!!ocupado}>
                      Cancelar
                    </Button>
                  </div>
                </div>
              )}
              <Mensagem aviso={avisoConvite} />
            </form>
          </div>
        )}

        <div className="flex flex-wrap gap-2 border-t pt-4">
          <Button variant="outline" onClick={recriar} disabled={!!ocupado || workerNaoConfigurado}>
            {ocupado === 'recriar' ? <Loader2 className="animate-spin" /> : <RotateCcw />} Recriar instância
          </Button>
          {status !== 'desconectado' && (
            <Button variant="ghost" onClick={desconectar} disabled={!!ocupado}>
              {ocupado === 'desconectar' ? <Loader2 className="animate-spin" /> : <Unplug />} Desconectar
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
