import { Link2, Loader2, RefreshCw } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { chamarWorker } from '@/lib/worker';
import { Mensagem } from '../marketplaces/Mensagem';
import type { Aviso } from '../marketplaces/tipos';
import type { DestinoLinha } from './dados';

function Lista({ destinos, escolhidos, aoAlternar }: { destinos: DestinoLinha[]; escolhidos: string[]; aoAlternar: (id: string) => void }) {
  return (
    <ul className="max-h-56 divide-y overflow-y-auto rounded-md border">
      {destinos.map((d) => {
        const marcado = escolhidos.includes(d.id);
        // Inativo só aparece se já estiver no grupo (para dar para tirar); não dá para escolher de novo.
        const bloqueado = !d.active && !marcado;
        return (
          <li key={d.id}>
            <label className={`flex items-center gap-3 px-3 py-2 text-sm ${bloqueado ? 'opacity-50' : 'cursor-pointer hover:bg-muted/50'}`}>
              <Checkbox checked={marcado} disabled={bloqueado} onChange={() => aoAlternar(d.id)} />
              <span className="min-w-0 flex-1 truncate">{d.name ?? d.external_id}</span>
              {!d.active && <span className="text-xs text-destructive">inativo</span>}
              {d.participants != null && <span className="text-xs text-muted-foreground">{d.participants} participantes</span>}
            </label>
          </li>
        );
      })}
    </ul>
  );
}

/** Seções 9 e 10 do formulário: grupos de WhatsApp e canais do Telegram. Reaproveita as rotas /wa da Fase 2B. */
export function SeletorDestinos({
  destinos,
  escolhidos,
  aoAlternar,
  recarregar,
  whatsappConectado,
  telegramConectado,
}: {
  destinos: DestinoLinha[];
  escolhidos: string[];
  aoAlternar: (id: string) => void;
  recarregar: () => Promise<void> | void;
  whatsappConectado: boolean;
  telegramConectado: boolean;
}) {
  const wa = destinos.filter((d) => d.channel === 'whatsapp' && (d.active || escolhidos.includes(d.id)));
  const tg = destinos.filter((d) => d.channel === 'telegram' && (d.active || escolhidos.includes(d.id)));
  const [ocupado, setOcupado] = useState<'atualizar' | 'consultar' | 'entrar' | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [link, setLink] = useState('');
  const [convite, setConvite] = useState<{ link: string; nome: string; participantes: number | null } | null>(null);

  async function atualizar() {
    setOcupado('atualizar');
    setAviso(null);
    const r = await chamarWorker<{ total: number; novos: number; inativados: number }>('/wa/grupos/atualizar');
    setOcupado(null);
    if (!r.ok) return setAviso({ tipo: 'erro', texto: r.erro });
    setAviso({ tipo: 'ok', texto: `${r.total} grupo(s) encontrados: ${r.novos} novo(s)${r.inativados ? `, ${r.inativados} marcado(s) como inativo(s)` : ''}.` });
    await recarregar();
  }

  async function consultar(e: FormEvent) {
    e.preventDefault();
    setOcupado('consultar');
    setAviso(null);
    setConvite(null);
    const r = await chamarWorker<{ nome: string; participantes: number | null }>('/wa/convite/consultar', { link });
    setOcupado(null);
    if (!r.ok) return setAviso({ tipo: 'erro', texto: r.erro });
    setConvite({ link, nome: r.nome, participantes: r.participantes });
  }

  async function entrar() {
    if (!convite) return;
    setOcupado('entrar');
    setAviso(null);
    const r = await chamarWorker<{ destino: DestinoLinha }>('/wa/convite/entrar', { link: convite.link });
    setOcupado(null);
    if (!r.ok) return setAviso({ tipo: 'erro', texto: r.erro });
    setConvite(null);
    setLink('');
    setAviso({ tipo: 'ok', texto: `Entrou em "${r.destino.name ?? r.destino.external_id}". Marque o grupo na lista.` });
    await recarregar();
  }

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label>Grupos WhatsApp destino</Label>
          <Button type="button" size="sm" variant="outline" onClick={atualizar} disabled={!!ocupado || !whatsappConectado}>
            {ocupado === 'atualizar' ? <Loader2 className="animate-spin" /> : <RefreshCw />} Atualizar
          </Button>
        </div>
        {wa.length > 0 ? (
          <Lista destinos={wa} escolhidos={escolhidos} aoAlternar={aoAlternar} />
        ) : (
          <p className="rounded-md border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
            WhatsApp não conectado ou sem grupos disponíveis.{' '}
            {!whatsappConectado && (
              <Link to="/canais" className="text-primary underline">
                Conectar em Canais
              </Link>
            )}
          </p>
        )}
        <form onSubmit={consultar} className="space-y-2">
          <Label htmlFor="convite-grupo">Adicionar por link de convite</Label>
          <div className="flex gap-2">
            <Input
              id="convite-grupo"
              placeholder="https://chat.whatsapp.com/…"
              value={link}
              onChange={(e) => {
                setLink(e.target.value);
                setConvite(null);
              }}
              disabled={!!ocupado || !whatsappConectado}
            />
            <Button type="submit" variant="outline" disabled={!!ocupado || !whatsappConectado || link.trim().length < 10}>
              {ocupado === 'consultar' ? <Loader2 className="animate-spin" /> : <Link2 />} Adicionar
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Abra o grupo → Informações → Link de convite → copie e cole aqui.</p>
          {convite && (
            <div className="space-y-2 rounded-md border bg-muted/40 p-3 text-sm">
              <p>
                Entrar em <strong>{convite.nome}</strong>
                {convite.participantes !== null && ` (${convite.participantes} participantes)`}?
              </p>
              <p className="text-xs text-muted-foreground">Entrar em muitos grupos em sequência é sinal de banimento: faça com calma.</p>
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="brand" onClick={entrar} disabled={!!ocupado}>
                  {ocupado === 'entrar' && <Loader2 className="animate-spin" />} Entrar no grupo
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setConvite(null)} disabled={!!ocupado}>
                  Cancelar
                </Button>
              </div>
            </div>
          )}
        </form>
        <Mensagem aviso={aviso} />
      </section>

      <section className="space-y-2">
        <Label>Grupos / Canais Telegram</Label>
        {tg.length > 0 ? (
          <Lista destinos={tg} escolhidos={escolhidos} aoAlternar={aoAlternar} />
        ) : (
          <p className="rounded-md border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
            {telegramConectado ? 'Nenhum grupo ou canal do Telegram ainda.' : 'Bot Telegram não conectado.'}{' '}
            <Link to="/canais" className="text-primary underline">
              Configure em Canais →
            </Link>
          </p>
        )}
      </section>
    </div>
  );
}
