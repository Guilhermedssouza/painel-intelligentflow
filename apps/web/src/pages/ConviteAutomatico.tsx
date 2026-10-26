import { INTERVALO_CONVITE, LIMITE_MENSAGEM_CONVITE, MENSAGEM_CONVITE_PADRAO, TAG_LINK_CONVITE, validarConvite, type ResultadoGrupoConvite } from '@intelligentflow/core';
import { UserPlus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { formatarDataHora } from '@/lib/datas';
import { supabase } from '@/lib/supabase';
import { useConsulta } from '@/lib/useConsulta';
import { cn } from '@/lib/utils';
import { chamarWorker } from '@/lib/worker';

interface GrupoWa {
  id: string;
  name: string | null;
  external_id: string;
}

interface Config {
  active: boolean;
  destination_ids: string[] | null;
  message: string;
  image_url: string | null;
  interval_seconds: number;
  hours: number[] | null;
  last_run_at: string | null;
  last_results: ResultadoGrupoConvite[] | null;
}

async function carregar(): Promise<{ grupos: GrupoWa[]; wa: string | null; config: Config | null }> {
  const [g, w, c] = await Promise.all([
    supabase.from('destinations').select('id, name, external_id').eq('channel', 'whatsapp').eq('active', true).order('name'),
    supabase.from('channel_whatsapp').select('status').maybeSingle(),
    supabase.from('invite_settings').select('active, destination_ids, message, image_url, interval_seconds, hours, last_run_at, last_results').maybeSingle(),
  ]);
  if (g.error) throw new Error(g.error.message);
  if (c.error) throw new Error(c.error.message);
  return { grupos: (g.data ?? []) as GrupoWa[], wa: (w.data?.status as string | undefined) ?? null, config: (c.data as Config | null) ?? null };
}

export function ConviteAutomatico() {
  const auth = useAuth();
  const [versao, setVersao] = useState(0);
  const { dados, erro } = useConsulta(carregar, [auth.conta?.id, versao]);
  const [ativo, setAtivo] = useState(false);
  const [grupos, setGrupos] = useState<Set<string>>(new Set());
  const [mensagem, setMensagem] = useState(MENSAGEM_CONVITE_PADRAO);
  const [imagem, setImagem] = useState('');
  const [intervalo, setIntervalo] = useState(String(INTERVALO_CONVITE.padrao));
  const [horas, setHoras] = useState<number[]>([]);
  const [erros, setErros] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const carregado = useRef(false);
  const caixa = useRef<HTMLTextAreaElement>(null);

  // Preenche o formulário uma vez, com o que está salvo.
  useEffect(() => {
    if (!dados || carregado.current) return;
    carregado.current = true;
    const c = dados.config;
    if (!c) return;
    setAtivo(c.active);
    setGrupos(new Set(c.destination_ids ?? []));
    setMensagem(c.message);
    setImagem(c.image_url ?? '');
    setIntervalo(String(c.interval_seconds));
    setHoras(c.hours ?? []);
  }, [dados]);

  const listaGrupos = dados?.grupos ?? [];
  const corpo = () => ({ active: ativo, destination_ids: [...grupos], message: mensagem, image_url: imagem.trim() || null, interval_seconds: Number(intervalo), hours: horas });

  async function salvar(): Promise<boolean> {
    setMsg(null);
    // Valida aqui só para avisar rápido; o worker valida de novo (é ele que vale).
    const v = validarConvite(corpo(), { gruposWhatsappAtivos: new Set(listaGrupos.map((g) => g.id)) });
    if (!v.ok) {
      setErros(v.erros);
      return false;
    }
    setErros([]);
    setOcupado(true);
    const r = await chamarWorker('/convite', corpo());
    setOcupado(false);
    if (!r.ok) {
      setErros([r.erro]);
      return false;
    }
    setMsg('Configurações salvas.');
    return true;
  }

  async function enviarAgora() {
    if (!(await salvar())) return;
    setOcupado(true);
    const r = await chamarWorker('/convite/enviar-agora');
    setOcupado(false);
    if (!r.ok) return setErros([r.erro]);
    setMsg('Enviando o convite agora… o resultado aparece abaixo em instantes.');
    window.setTimeout(() => setVersao((n) => n + 1), Math.max(8, grupos.size * Number(intervalo || 30)) * 1000);
  }

  function inserirTag() {
    const el = caixa.current;
    if (!el) return setMensagem((m) => `${m} ${TAG_LINK_CONVITE}`);
    const ini = el.selectionStart ?? mensagem.length;
    const fim = el.selectionEnd ?? mensagem.length;
    setMensagem(mensagem.slice(0, ini) + TAG_LINK_CONVITE + mensagem.slice(fim));
  }

  const resultados = Array.isArray(dados?.config?.last_results) ? dados!.config!.last_results! : [];
  const desconectado = dados && dados.wa !== 'conectado';

  return (
    <>
      <PageHeader ajuda="convite"
        titulo="Convite Automático"
        subtitulo="Agende mensagens de convite para incentivar a divulgação dos seus grupos."
        acoes={
          <Button variant="brand" onClick={() => void salvar()} disabled={ocupado || !dados}>
            Salvar configurações
          </Button>
        }
      />

      {erro && <p className="mb-4 text-sm text-destructive">Não foi possível carregar: {erro}</p>}
      {desconectado && (
        <p className="mb-4 text-sm text-warning">
          O WhatsApp está desconectado: o convite não sai até você conectar em <Link to="/canais" className="underline">Canais</Link>.
        </p>
      )}

      {dados && listaGrupos.length === 0 ? (
        <EmptyState icone={UserPlus} titulo="Nenhum grupo de WhatsApp ativo. Adicione um grupo em Grupos (por link de convite)." />
      ) : (
        <Card className="space-y-6 p-4">
          <label className="flex items-center gap-3 text-sm font-medium">
            <Switch checked={ativo} onChange={setAtivo} aria-label="Convite automático ativo" /> {ativo ? 'Ativo' : 'Desligado'}
          </label>

          <div className="space-y-2">
            <Label>1. Grupos de destino ({grupos.size})</Label>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {listaGrupos.map((g) => (
                <label key={g.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={grupos.has(g.id)}
                    onChange={(e) =>
                      setGrupos((s) => {
                        const n = new Set(s);
                        if (e.target.checked) n.add(g.id);
                        else n.delete(g.id);
                        return n;
                      })
                    }
                  />
                  {g.name ?? g.external_id}
                </label>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">O número do bot precisa ser admin de cada grupo: só admin consegue pegar o link de convite.</p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="cv-msg">2. Mensagem</Label>
              <Button type="button" size="sm" variant="outline" onClick={inserirTag}>
                Adicionar tag {TAG_LINK_CONVITE}
              </Button>
            </div>
            <Textarea id="cv-msg" ref={caixa} rows={4} value={mensagem} maxLength={LIMITE_MENSAGEM_CONVITE} onChange={(e) => setMensagem(e.target.value)} />
            <p className="text-xs text-muted-foreground">
              Suporta *negrito* e _itálico_. Não remova a tag <code className="font-mono">{TAG_LINK_CONVITE}</code>: o sistema pega o link de convite oficial de cada grupo na hora do envio.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cv-img">Imagem (opcional)</Label>
            <Input id="cv-img" placeholder="https://... (link de uma imagem já hospedada)" value={imagem} onChange={(e) => setImagem(e.target.value)} />
            <p className="text-xs text-muted-foreground">Com imagem, o convite vai como legenda da imagem. Sem imagem, vai como texto com a prévia do grupo.</p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cv-int">3. Envio seguro: intervalo entre grupos (segundos)</Label>
            <Input id="cv-int" type="number" min={INTERVALO_CONVITE.min} max={INTERVALO_CONVITE.max} value={intervalo} onChange={(e) => setIntervalo(e.target.value)} className="max-w-40" />
            <p className="text-xs text-muted-foreground">Recomendado 30 ou mais.</p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label>4. Horários de disparo (Brasília)</Label>
              <Button type="button" size="sm" variant="ghost" onClick={() => setHoras(horas.length === 24 ? [] : Array.from({ length: 24 }, (_, h) => h))}>
                {horas.length === 24 ? 'Desmarcar todos' : 'Marcar todos'}
              </Button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {Array.from({ length: 24 }, (_, h) => {
                const ligada = horas.includes(h);
                return (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={ligada}
                    onClick={() => setHoras(ligada ? horas.filter((x) => x !== h) : [...horas, h].sort((a, b) => a - b))}
                    className={cn('w-14 rounded-md border px-2 py-1 text-xs tabular-nums', ligada ? 'border-primary bg-primary/10 font-medium text-primary' : 'hover:bg-secondary')}
                  >
                    {String(h).padStart(2, '0')}:00
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">Envio diário nos horários marcados. 1 ou 2 por dia é o suficiente: mais que isso cansa o grupo e aumenta o risco para o número.</p>
          </div>

          {erros.length > 0 && (
            <ul className="space-y-1 text-sm text-destructive">
              {erros.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          {msg && <p className="text-sm text-success">{msg}</p>}

          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void salvar()} disabled={ocupado}>
              Salvar configurações
            </Button>
            <Button variant="outline" onClick={() => void enviarAgora()} disabled={ocupado || grupos.size === 0}>
              Salvar e enviar agora
            </Button>
            <Button variant="ghost" onClick={() => setVersao((n) => n + 1)}>
              Atualizar resultado
            </Button>
          </div>

          {resultados.length > 0 && (
            <div className="border-t pt-4 text-sm">
              <p className="font-medium">Último envio{dados?.config?.last_run_at ? ` · ${formatarDataHora(dados.config.last_run_at)}` : ''}</p>
              <ul className="mt-1 space-y-0.5 text-xs">
                {resultados.map((r, i) => (
                  <li key={`${r.destination_id}-${i}`} className={r.ok ? 'text-success' : 'text-destructive'}>
                    {r.ok ? '✓' : '✗'} {r.nome || 'Convite'}
                    {r.erro ? `: ${r.erro}` : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}
    </>
  );
}
