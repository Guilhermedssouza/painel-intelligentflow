import { INTERVALOS_RODADA_MIN, MARKETPLACES, automacaoNova, validarAutomacao, type DadosAutomacao, type LinhaGrupo, type Marketplace } from '@intelligentflow/core';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Sheet } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { chamarWorker } from '@/lib/worker';
import { rotuloIntervalo, type AutomacaoPainel } from './tipos';

function Campo({ id, rotulo, ajuda, children }: { id: string; rotulo: string; ajuda?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{rotulo}</Label>
      {children}
      {ajuda && <p className="text-xs text-muted-foreground">{ajuda}</p>}
    </div>
  );
}

const inteiro = (v: string) => (v.trim() === '' ? NaN : Number(v));

/** Painel lateral "Nova automação" / "Editar automação". O worker valida de novo (mesma função do core). */
export function FormAutomacao({
  aberto,
  automacao,
  grupos,
  gruposComAutomacao,
  aoFechar,
  aoSalvar,
}: {
  aberto: boolean;
  automacao: AutomacaoPainel | null;
  grupos: LinhaGrupo[];
  /** Grupos que já têm automação (de outra automação): não aparecem para "grupo". */
  gruposComAutomacao: Set<string>;
  aoFechar: () => void;
  aoSalvar: () => void;
}) {
  const base: DadosAutomacao = automacao
    ? {
        ...automacaoNova(automacao.kind),
        ...automacao,
        window_start: automacao.window_start.slice(0, 5),
        window_end: automacao.window_end.slice(0, 5),
        group_ids: automacao.grupos.map((g) => g.id),
      }
    : automacaoNova('grupo');
  const [f, setF] = useState<Record<keyof DadosAutomacao, unknown>>(() => ({ ...base }) as never);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const set = (p: Partial<Record<keyof DadosAutomacao, unknown>>) => setF((x) => ({ ...x, ...p }));
  const num = (k: keyof DadosAutomacao) => ({ value: String(f[k] ?? ''), onChange: (e: React.ChangeEvent<HTMLInputElement>) => set({ [k]: inteiro(e.target.value) }) });

  const salvar = async () => {
    const v = validarAutomacao(f);
    if (!v.ok) return setErro(v.erros.join(' '));
    setSalvando(true);
    setErro(null);
    const r = await chamarWorker(automacao ? `/automations/${automacao.id}` : '/automations', v.dados);
    setSalvando(false);
    if (!r.ok) return setErro(r.erro);
    aoSalvar();
  };

  const disponiveis = grupos.filter((g) => !gruposComAutomacao.has(g.id) || g.id === automacao?.group_id);
  const mixLojas = (f.mix_marketplaces as Marketplace[]) ?? [];
  const mixGrupos = (f.group_ids as string[]) ?? [];

  return (
    <Sheet
      aberto={aberto}
      aoFechar={aoFechar}
      titulo={automacao ? 'Editar automação' : 'Nova automação'}
      subtitulo="Rodadas: a cada intervalo, dentro da janela, busca ofertas frescas e posta alguns itens por canal."
      rodape={
        <div className="flex w-full flex-col gap-2">
          {erro && (
            <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
              {erro}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={aoFechar} disabled={salvando}>
              Cancelar
            </Button>
            <Button variant="brand" onClick={salvar} disabled={salvando}>
              {salvando && <Loader2 className="animate-spin" />} {automacao ? 'Salvar alterações' : 'Criar automação'}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        {!automacao && (
          <div className="grid gap-2 sm:grid-cols-2">
            {([
              ['grupo', 'Um grupo de disparo', 'As lojas e filtros do grupo; os horários do grupo valem.'],
              ['mix', 'Mix de lojas', 'Sorteia uma loja por rodada e posta nos grupos escolhidos.'],
            ] as const).map(([valor, rotulo, texto]) => (
              <label key={valor} className={cn('flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2', f.kind === valor && 'border-primary bg-primary/5')}>
                <input type="radio" name="tipo" className="mt-1 accent-primary" checked={f.kind === valor} onChange={() => set({ kind: valor })} />
                <span>
                  <span className="block text-sm font-medium">{rotulo}</span>
                  <span className="block text-xs text-muted-foreground">{texto}</span>
                </span>
              </label>
            ))}
          </div>
        )}

        {f.kind === 'grupo' ? (
          <Campo id="grupo" rotulo="Grupo de disparo">
            {disponiveis.length ? (
              <Select id="grupo" value={String(f.group_id ?? '')} onChange={(e) => set({ group_id: e.target.value || null })} disabled={!!automacao}>
                <option value="">Escolha…</option>
                {disponiveis.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </Select>
            ) : (
              <p className="text-sm text-muted-foreground">
                Nenhum grupo sem automação.{' '}
                <Link to="/grupos" className="underline">
                  Criar grupo
                </Link>
              </p>
            )}
          </Campo>
        ) : (
          <>
            <div className="space-y-1.5">
              <Label>Grupos de destino</Label>
              {grupos.map((g) => (
                <label key={g.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="accent-primary"
                    checked={mixGrupos.includes(g.id)}
                    onChange={(e) => set({ group_ids: e.target.checked ? [...mixGrupos, g.id] : mixGrupos.filter((x) => x !== g.id) })}
                  />
                  {g.name}
                </label>
              ))}
            </div>
            <div className="space-y-1.5">
              <Label>Lojas do Mix (nenhuma = todas as conectadas)</Label>
              <div className="flex flex-wrap gap-1.5">
                {MARKETPLACES.filter((m) => m.fase <= 3).map((m) => {
                  const ligada = mixLojas.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={ligada}
                      onClick={() => set({ mix_marketplaces: ligada ? mixLojas.filter((x) => x !== m.id) : [...mixLojas, m.id] })}
                      className={cn('rounded-md border px-2 py-1 text-xs', ligada ? 'border-primary bg-primary/10 font-medium text-primary' : 'hover:bg-secondary')}
                    >
                      {m.nome}
                    </button>
                  );
                })}
              </div>
              <p className="rounded-md bg-warning/10 px-3 py-2 text-xs text-warning">Ao ativar o Mix, desligue a automação individual dos grupos com a mesma loja no mesmo destino, para não duplicar.</p>
            </div>
          </>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <Campo id="intervalo" rotulo="Intervalo entre rodadas" ajuda="Atrasos não deslocam as próximas rodadas.">
            <Select id="intervalo" value={String(f.interval_min)} onChange={(e) => set({ interval_min: Number(e.target.value) })}>
              {INTERVALOS_RODADA_MIN.map((m) => (
                <option key={m} value={m}>
                  {rotuloIntervalo(m)}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo id="ini" rotulo="Janela (BRT): início">
            <Input id="ini" type="time" value={String(f.window_start)} onChange={(e) => set({ window_start: e.target.value })} />
          </Campo>
          <Campo id="fim" rotulo="Fim" ajuda="Fora da janela nada é enviado.">
            <Input id="fim" type="time" value={String(f.window_end)} onChange={(e) => set({ window_end: e.target.value })} />
          </Campo>
        </div>

        <div className="space-y-3 rounded-lg border p-3">
          <p className="text-sm font-medium">Telegram</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Campo id="itens-tg" rotulo="Itens por rodada">
              <Input id="itens-tg" inputMode="numeric" {...num('items_per_round_tg')} />
            </Campo>
            <Campo id="gap-tg-min" rotulo="Entre posts: mín. (s)">
              <Input id="gap-tg-min" inputMode="numeric" {...num('gap_tg_min_s')} />
            </Campo>
            <Campo id="gap-tg-max" rotulo="máx. (s)" ajuda="Sorteado a cada post (padrão 60–180).">
              <Input id="gap-tg-max" inputMode="numeric" {...num('gap_tg_max_s')} />
            </Campo>
          </div>
        </div>

        <div className="space-y-3 rounded-lg border p-3">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="enviar-wa" className="text-sm font-medium">
              Enviar no WhatsApp
            </Label>
            <Switch id="enviar-wa" checked={!!f.send_whatsapp} onChange={(v) => set({ send_whatsapp: v })} aria-label="Enviar no WhatsApp" />
          </div>
          <p className="rounded-md bg-warning/10 px-3 py-2 text-xs text-warning">Comece com poucos posts por rodada no WhatsApp. Número novo que dispara muito é banido.</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Campo id="itens-wa" rotulo="Itens por rodada" ajuda="Padrão 3 (número novo).">
              <Input id="itens-wa" inputMode="numeric" {...num('items_per_round_wa')} disabled={!f.send_whatsapp} />
            </Campo>
            <Campo id="gap-wa-min" rotulo="Entre posts: mín. (s)">
              <Input id="gap-wa-min" inputMode="numeric" {...num('gap_wa_min_s')} disabled={!f.send_whatsapp} />
            </Campo>
            <Campo id="gap-wa-max" rotulo="máx. (s)" ajuda="Padrão 120–300.">
              <Input id="gap-wa-max" inputMode="numeric" {...num('gap_wa_max_s')} disabled={!f.send_whatsapp} />
            </Campo>
          </div>
          <p className="text-xs text-muted-foreground">WhatsApp desconectado: a automação segue só no Telegram e aparece um aviso crítico.</p>
        </div>

        <div className="flex items-center justify-between gap-2 rounded-lg border p-3">
          <Label htmlFor="ativa" className="text-sm font-medium">
            Automação ativa
          </Label>
          <Switch id="ativa" checked={!!f.dispatch_enabled} onChange={(v) => set({ dispatch_enabled: v })} aria-label="Automação ativa" />
        </div>
      </div>
    </Sheet>
  );
}
