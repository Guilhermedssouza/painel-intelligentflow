import { CheckCircle2, Info, Loader2, Plus, Send, Unplug, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';
import { chamarWorker, workerNaoConfigurado } from '@/lib/worker';

interface Canal {
  status: string;
  bot_username: string | null;
}

interface DestinoTg {
  id: string;
  name: string | null;
  external_id: string;
  is_admin: boolean | null;
  active: boolean;
}

type Aviso = { tipo: 'ok' | 'erro'; texto: string } | null;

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

export function CartaoTelegram() {
  const { conta } = useAuth();
  const [canal, setCanal] = useState<Canal | null>(null);
  const [destinos, setDestinos] = useState<DestinoTg[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [ocupado, setOcupado] = useState<string | null>(null); // qual ação está rodando
  const [token, setToken] = useState('');
  const [chat, setChat] = useState('');
  const [aviso, setAviso] = useState<Aviso>(null);
  const [avisoDestino, setAvisoDestino] = useState<Record<string, Aviso>>({});

  const carregar = useCallback(async () => {
    // RLS: só aparecem as linhas da conta do usuário.
    const [c, d] = await Promise.all([
      supabase.from('channel_telegram').select('status, bot_username').maybeSingle(),
      supabase
        .from('destinations')
        .select('id, name, external_id, is_admin, active')
        .eq('channel', 'telegram')
        .order('active', { ascending: false })
        .order('name'),
    ]);
    setCanal((c.data as Canal | null) ?? null);
    setDestinos((d.data as DestinoTg[] | null) ?? []);
    setCarregando(false);
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar, conta?.id]);

  const conectado = canal?.status === 'conectado' && !!canal.bot_username;

  async function conectar(e: FormEvent) {
    e.preventDefault();
    setOcupado('conectar');
    setAviso(null);
    const r = await chamarWorker<{ bot_username: string }>('/telegram/conectar', { token });
    setOcupado(null);
    if (!r.ok) return setAviso({ tipo: 'erro', texto: r.erro });
    setToken('');
    setAviso({ tipo: 'ok', texto: `Bot @${r.bot_username} conectado. Agora adicione o bot como administrador nos seus grupos e canais.` });
    await carregar();
  }

  async function desconectar() {
    if (!window.confirm('Desconectar o bot? O token será apagado e o sistema para de enviar pelo Telegram.')) return;
    setOcupado('desconectar');
    setAviso(null);
    const r = await chamarWorker('/telegram/desconectar');
    setOcupado(null);
    setAviso(r.ok ? { tipo: 'ok', texto: 'Bot desconectado.' } : { tipo: 'erro', texto: r.erro });
    await carregar();
  }

  async function adicionar(e: FormEvent) {
    e.preventDefault();
    setOcupado('adicionar');
    setAviso(null);
    const r = await chamarWorker<{ destino: DestinoTg }>('/telegram/destinos', { chat });
    setOcupado(null);
    if (!r.ok) return setAviso({ tipo: 'erro', texto: r.erro });
    setChat('');
    setAviso({ tipo: 'ok', texto: `"${r.destino.name ?? r.destino.external_id}" adicionado.` });
    await carregar();
  }

  async function testar(id: string) {
    setOcupado(`teste:${id}`);
    setAvisoDestino((a) => ({ ...a, [id]: null }));
    const r = await chamarWorker(`/telegram/destinos/${id}/teste`);
    setOcupado(null);
    setAvisoDestino((a) => ({ ...a, [id]: r.ok ? { tipo: 'ok', texto: 'Mensagem de teste enviada. Confira no Telegram.' } : { tipo: 'erro', texto: r.erro } }));
    if (!r.ok) await carregar(); // 403 desativa o destino
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <Send className="size-5 text-brand-cyan" /> Telegram
          </CardTitle>
          {carregando ? (
            <Badge variant="secondary">…</Badge>
          ) : conectado ? (
            <Badge variant="success">Conectado</Badge>
          ) : (
            <Badge variant="secondary">Não conectado</Badge>
          )}
        </div>
        <CardDescription>
          {conectado ? (
            <>
              Bot <span className="font-mono">@{canal?.bot_username}</span>
            </>
          ) : (
            'Crie um bot no @BotFather (comando /newbot) e cole o token abaixo.'
          )}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-5">
        {workerNaoConfigurado && (
          <p className="text-sm text-destructive">O painel está sem o endereço do worker (VITE_WORKER_URL). Configure no Netlify.</p>
        )}

        {!conectado ? (
          <form onSubmit={conectar} className="space-y-3">
            <Label htmlFor="token-tg">Token do bot</Label>
            <Input
              id="token-tg"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="123456789:AA..."
              className="font-mono"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              disabled={!!ocupado || carregando}
            />
            <Button type="submit" variant="brand" disabled={!token.trim() || !!ocupado || carregando}>
              {ocupado === 'conectar' && <Loader2 className="animate-spin" />} Conectar
            </Button>
            <Mensagem aviso={aviso} />
          </form>
        ) : (
          <>
            <form onSubmit={adicionar} className="space-y-2">
              <Label htmlFor="chat-tg">Adicionar por @canal ou chat_id</Label>
              <div className="flex gap-2">
                <Input
                  id="chat-tg"
                  placeholder="@meucanal ou -1001234567890"
                  className="font-mono"
                  value={chat}
                  onChange={(e) => setChat(e.target.value)}
                  disabled={!!ocupado}
                />
                <Button type="submit" variant="outline" disabled={!chat.trim() || !!ocupado}>
                  {ocupado === 'adicionar' ? <Loader2 className="animate-spin" /> : <Plus />} Adicionar
                </Button>
              </div>
              <Mensagem aviso={aviso} />
            </form>

            <div className="flex gap-2 rounded-lg border bg-muted p-3 text-xs text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0" />
              <div className="space-y-1">
                <p>Grupos e canais aparecem aqui sozinhos quando você adiciona o bot como administrador.</p>
                <p>
                  <strong className="text-foreground">Se o bot já era admin antes de conectar, remova e adicione de novo, ou adicione pelo @ do canal.</strong>{' '}
                  Grupo privado sem @: use o chat_id (começa com -100).
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium">Grupos e canais ({destinos.length})</p>
              {destinos.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum ainda.</p>
              ) : (
                <ul className="divide-y rounded-lg border">
                  {destinos.map((d) => (
                    <li key={d.id} className="space-y-1.5 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{d.name ?? d.external_id}</p>
                          <p className="font-mono text-xs text-muted-foreground">{d.external_id}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          {d.active ? (
                            <Badge variant={d.is_admin ? 'success' : 'warning'}>{d.is_admin ? 'Admin' : 'Membro'}</Badge>
                          ) : (
                            <Badge variant="destructive">Inativo</Badge>
                          )}
                          <Button size="sm" variant="outline" disabled={!d.active || !!ocupado} onClick={() => testar(d.id)}>
                            {ocupado === `teste:${d.id}` && <Loader2 className="animate-spin" />} Enviar mensagem de teste
                          </Button>
                        </div>
                      </div>
                      <Mensagem aviso={avisoDestino[d.id] ?? null} />
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <Button variant="ghost" onClick={desconectar} disabled={!!ocupado}>
              {ocupado === 'desconectar' ? <Loader2 className="animate-spin" /> : <Unplug />} Desconectar
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
