import { LIMITE_LEGENDA_TELEGRAM, TEMPLATES_PRONTOS, VARIAVEIS, renderizarTodas, ofertaDePreview, type Marketplace } from '@intelligentflow/core';
import { AlertTriangle, Eye, EyeOff, Lock } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import type { EstadoForm } from './estadoForm';
import { PreviewTemplate } from './PreviewTemplate';

/** Seções 7 e 8 do formulário: template da mensagem (+ imagem) e IA de copies. */
export function SecaoTemplate({ f, set }: { f: EstadoForm; set: (p: Partial<EstadoForm>) => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(true);
  const lojas = f.marketplaces;
  const lojaDoContador: Marketplace = lojas[0] ?? 'aliexpress';

  // Contador: maior variante, como o Telegram conta (texto visível). Aviso acima de 1024.
  const maior = useMemo(() => {
    const v = renderizarTodas({ template: f.template, oferta: ofertaDePreview(lojaDoContador), canal: 'telegram', textoExtra: f.extra_texts[lojaDoContador] ?? null });
    return v.reduce((m, x) => Math.max(m, x.caracteres), 0);
  }, [f.template, f.extra_texts, lojaDoContador]);

  /** Insere a variável onde está o cursor (ou no fim). */
  function inserir(variavel: string) {
    const el = area.current;
    const marca = `{${variavel}}`;
    if (!el) return set({ template: f.template + marca, template_preset: 'personalizado' });
    const ini = el.selectionStart ?? f.template.length;
    const fim = el.selectionEnd ?? ini;
    const novo = f.template.slice(0, ini) + marca + f.template.slice(fim);
    set({ template: novo, template_preset: 'personalizado' });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(ini + marca.length, ini + marca.length);
    });
  }

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">Template da mensagem</h3>
          <Button type="button" variant="outline" size="sm" onClick={() => setPreview((p) => !p)} aria-pressed={preview}>
            {preview ? <EyeOff /> : <Eye />} {preview ? 'Ocultar preview' : 'Ver preview'}
          </Button>
        </div>

        <div>
          <Label className="mb-1.5">Templates prontos</Label>
          <div className="flex flex-wrap gap-2">
            {TEMPLATES_PRONTOS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => set({ template: t.template, template_preset: t.id })}
                aria-pressed={f.template_preset === t.id}
                className={cn('rounded-full border px-3 py-1 text-xs transition-colors', f.template_preset === t.id ? 'border-primary bg-primary/10 font-medium text-primary' : 'hover:bg-secondary')}
              >
                {t.emoji} {t.nome}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="template">Mensagem</Label>
          <Textarea
            id="template"
            ref={area}
            rows={12}
            spellCheck={false}
            className="font-mono text-sm"
            value={f.template}
            onChange={(e) => set({ template: e.target.value, template_preset: 'personalizado' })}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <p className={cn(maior > LIMITE_LEGENDA_TELEGRAM ? 'font-medium text-warning' : 'text-muted-foreground')} data-testid="contador">
              {maior > LIMITE_LEGENDA_TELEGRAM && <AlertTriangle className="mr-1 inline size-3.5" />}
              {maior} / {LIMITE_LEGENDA_TELEGRAM} caracteres na maior variante (Telegram, com dados fictícios)
            </p>
          </div>
          {maior > LIMITE_LEGENDA_TELEGRAM && (
            <p className="text-xs text-warning" role="alert">
              Passou de {LIMITE_LEGENDA_TELEGRAM}: no Telegram a legenda da foto tem esse limite, então a foto vai sozinha e o texto vai em outra mensagem.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Separe variantes com <code className="font-mono">---</code> em linha própria — o sistema sorteia uma por disparo. As variáveis <code className="font-mono">_line</code> só aparecem quando a loja informa o dado.
          </p>
        </div>

        <div>
          <Label className="mb-1.5">Variáveis (clique para inserir no cursor)</Label>
          <div className="flex flex-wrap gap-1.5">
            {VARIAVEIS.map((v) => (
              <button key={v} type="button" onClick={() => inserir(v)} className="rounded-md border bg-card px-2 py-1 font-mono text-xs hover:bg-secondary">
                {`{${v}}`}
              </button>
            ))}
          </div>
        </div>

        {preview && <PreviewTemplate template={f.template} textosExtras={f.extra_texts} lojas={lojas} />}
      </div>

      <div className="space-y-2">
        <Label>Imagem</Label>
        <div className="grid gap-2 sm:grid-cols-3">
          {([
            ['foto', 'Foto do produto', null],
            ['card', 'Card IntelligentFlow', 'Fase 5'],
            ['nenhuma', 'Sem imagem', null],
          ] as const).map(([valor, rotulo, fase]) => (
            <label key={valor} className={cn('flex items-center gap-2 rounded-md border px-3 py-2 text-sm', fase ? 'cursor-not-allowed opacity-60' : 'cursor-pointer', f.image_mode === valor && !fase && 'border-primary bg-primary/5')}>
              <input type="radio" name="image_mode" className="accent-primary" checked={f.image_mode === valor} disabled={!!fase} onChange={() => set({ image_mode: valor })} />
              <span className="flex-1">{rotulo}</span>
              {fase && (
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <Lock className="size-3" /> {fase}
                </span>
              )}
            </label>
          ))}
        </div>
      </div>

      <div className="flex items-start justify-between gap-3 rounded-lg border p-3 opacity-70">
        <div className="space-y-1">
          <Label htmlFor="ia-copy">IA para títulos e copies</Label>
          <p className="text-xs text-muted-foreground">Gera uma mensagem por oferta e reaproveita nos grupos. Seu template continua sendo usado se a IA falhar.</p>
          <p className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
            <Lock className="size-3" /> Fase 8
          </p>
        </div>
        <Switch id="ia-copy" checked={false} onChange={() => undefined} disabled aria-label="IA para títulos e copies (Fase 8)" />
      </div>
    </div>
  );
}
