import { montarEnvioItem } from '@intelligentflow/core';
import { Loader2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { HtmlTelegram, TextoWhatsapp } from '@/components/TextoMensagem';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { chamarWorker } from '@/lib/worker';
import { Mensagem } from '../marketplaces/Mensagem';
import type { Aviso } from '../marketplaces/tipos';
import type { GrupoResumo, ItemFila } from './tipos';

/** "Editar texto" de um item: o preview usa a MESMA função e a MESMA semente (id do item) do envio. */
export function EditarTexto({ item, grupo, aoFechar, aoSalvar }: { item: ItemFila; grupo: GrupoResumo | undefined; aoFechar: () => void; aoSalvar: () => void }) {
  const [texto, setTexto] = useState(item.custom_text ?? grupo?.template ?? '');
  const [canal, setCanal] = useState<'whatsapp' | 'telegram'>('whatsapp');
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);

  const saida = useMemo(
    () => montarEnvioItem(item, { template: grupo?.template ?? '', extra_texts: grupo?.extra_texts ?? {}, image_mode: grupo?.image_mode ?? 'foto' }, canal, texto),
    [texto, item, grupo, canal],
  );

  async function salvar(valor: string | null) {
    setSalvando(true);
    setAviso(null);
    const r = await chamarWorker(`/queue/${item.id}/texto`, { texto: valor });
    setSalvando(false);
    if (!r.ok) return setAviso({ tipo: 'erro', texto: r.erro });
    aoSalvar();
  }

  return (
    <Dialog aberto aoFechar={aoFechar} titulo="Editar texto" subtitulo={item.title} className="sm:max-w-2xl">
      <div className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="texto-item">Mensagem deste item</Label>
          <Textarea id="texto-item" rows={10} spellCheck={false} className="font-mono text-sm" value={texto} onChange={(e) => setTexto(e.target.value)} />
          <p className="text-xs text-muted-foreground">
            Pode usar as variáveis do template (ex.: <code className="font-mono">{'{titulo}'}</code>, <code className="font-mono">{'{preco}'}</code>, <code className="font-mono">{'{link}'}</code>). Separe variantes com <code className="font-mono">---</code>.
          </p>
        </div>
        <div className="space-y-2 rounded-lg border bg-muted/40 p-3">
          <div role="tablist" aria-label="Canal do preview" className="inline-flex rounded-md bg-muted p-0.5 text-sm">
            {(['whatsapp', 'telegram'] as const).map((c) => (
              <button key={c} type="button" role="tab" aria-selected={canal === c} onClick={() => setCanal(c)} className={cn('rounded px-3 py-1', canal === c ? 'bg-card font-medium shadow-sm' : 'text-muted-foreground')}>
                {c === 'whatsapp' ? 'WA' : 'TG'}
              </button>
            ))}
          </div>
          <div className="rounded-lg border bg-card p-3 text-sm leading-relaxed break-words whitespace-pre-wrap" data-testid="preview-item">
            {canal === 'whatsapp' ? <TextoWhatsapp texto={saida.texto} /> : <HtmlTelegram html={saida.texto} />}
          </div>
          <p className="text-xs text-muted-foreground">
            {saida.caracteres} caracteres{saida.totalVariantes > 1 && ` · variante ${saida.variante + 1} de ${saida.totalVariantes} (a que será enviada)`} · é exatamente o que será enviado.
          </p>
        </div>
        <Mensagem aviso={aviso} />
        <div className="flex flex-wrap justify-between gap-2">
          <Button variant="ghost" onClick={() => void salvar(null)} disabled={salvando || !item.custom_text}>
            Voltar ao template do grupo
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" onClick={aoFechar} disabled={salvando}>
              Cancelar
            </Button>
            <Button variant="brand" onClick={() => void salvar(texto)} disabled={salvando || texto.trim() === ''}>
              {salvando && <Loader2 className="animate-spin" />} Salvar texto
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
