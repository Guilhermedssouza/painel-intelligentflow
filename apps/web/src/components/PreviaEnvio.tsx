import { montarEnvioItem } from '@intelligentflow/core';
import { useMemo, useState } from 'react';
import { HtmlTelegram, TextoWhatsapp } from '@/components/TextoMensagem';
import { cn } from '@/lib/utils';
import type { GrupoResumo, ItemFila } from '@/pages/produtos/tipos';

/**
 * A mensagem de um item COMO VAI SAIR (texto e foto), no WhatsApp ou no Telegram. Usa a MESMA função do envio
 * (`montarEnvioItem`, do core) com a mesma semente (id do item): nunca monte o texto de outro jeito aqui.
 * `textoEditado` só serve para pré-visualizar um rascunho; sem ele vale o texto salvo no item.
 */
export function PreviaEnvio({ item, grupo, textoEditado, className }: { item: ItemFila; grupo: GrupoResumo; textoEditado?: string | null; className?: string }) {
  const [canal, setCanal] = useState<'whatsapp' | 'telegram'>('telegram');
  const saida = useMemo(() => montarEnvioItem(item, grupo, canal, textoEditado === undefined ? item.custom_text : textoEditado), [item, grupo, canal, textoEditado]);
  return (
    <div className={cn('space-y-2', className)} data-testid="previa-envio">
      <div role="tablist" aria-label="Canal da prévia" className="inline-flex rounded-md bg-muted p-0.5 text-xs">
        {(['telegram', 'whatsapp'] as const).map((c) => (
          <button key={c} type="button" role="tab" aria-selected={canal === c} onClick={() => setCanal(c)} className={cn('rounded px-2.5 py-1', canal === c ? 'bg-card font-medium shadow-sm' : 'text-muted-foreground')}>
            {c === 'whatsapp' ? 'WA' : 'TG'}
          </button>
        ))}
      </div>
      <div className="overflow-hidden rounded-lg border bg-card text-sm">
        {saida.fotoUrl && <img src={saida.fotoUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="max-h-56 w-full bg-muted object-contain" />}
        <div className="p-3 leading-relaxed break-words whitespace-pre-wrap" data-testid="previa-texto">
          {canal === 'whatsapp' ? <TextoWhatsapp texto={saida.texto} /> : <HtmlTelegram html={saida.texto} />}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {saida.caracteres} caracteres{saida.totalVariantes > 1 && ` · variante ${saida.variante + 1} de ${saida.totalVariantes}`}
        {saida.fotoUrl ? ' · com foto' : ' · só texto'} · é exatamente o que será enviado.
      </p>
    </div>
  );
}
