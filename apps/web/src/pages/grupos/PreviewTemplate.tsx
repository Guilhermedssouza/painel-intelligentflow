import { TEMPLATES_PRONTOS, renderizarTodas, marketplaceInfo, ofertaDePreview, LIMITE_LEGENDA_TELEGRAM, type Marketplace } from '@intelligentflow/core';
import { useMemo, useState } from 'react';
import { HtmlTelegram, TextoWhatsapp } from '@/components/TextoMensagem';
import { cn } from '@/lib/utils';

/**
 * Preview do template com dados fictícios, em abas WA | TG, uma caixa por variante.
 * Usa a MESMA função de render do envio (packages/core: renderizar), então o que aparece aqui é o que sai no grupo.
 */
export function PreviewTemplate({ template, textosExtras, lojas }: { template: string; textosExtras: Partial<Record<Marketplace, string>>; lojas: Marketplace[] }) {
  const [canal, setCanal] = useState<'whatsapp' | 'telegram'>('whatsapp');
  const [lojaEscolhida, setLojaEscolhida] = useState<Marketplace | null>(null);
  const loja: Marketplace = lojaEscolhida && lojas.includes(lojaEscolhida) ? lojaEscolhida : (lojas[0] ?? 'aliexpress');

  const variantes = useMemo(
    () => renderizarTodas({ template, oferta: ofertaDePreview(loja), canal, textoExtra: textosExtras[loja] ?? null }),
    [template, canal, loja, textosExtras],
  );
  const desconhecidas = [...new Set(variantes.flatMap((v) => v.desconhecidas))];

  return (
    <div className="space-y-3 rounded-lg border bg-muted/40 p-3" data-testid="preview-template">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Canal do preview" className="inline-flex rounded-md bg-muted p-0.5 text-sm">
          {(['whatsapp', 'telegram'] as const).map((c) => (
            <button
              key={c}
              type="button"
              role="tab"
              aria-selected={canal === c}
              onClick={() => setCanal(c)}
              className={cn('rounded px-3 py-1', canal === c ? 'bg-card font-medium shadow-sm' : 'text-muted-foreground')}
            >
              {c === 'whatsapp' ? 'WA' : 'TG'}
            </button>
          ))}
        </div>
        {lojas.length > 1 && (
          <select
            aria-label="Loja do preview"
            value={loja}
            onChange={(e) => setLojaEscolhida(e.target.value as Marketplace)}
            className="h-8 rounded-md border bg-card px-2 text-xs"
          >
            {lojas.map((m) => (
              <option key={m} value={m}>
                Preview com {marketplaceInfo(m).nome}
              </option>
            ))}
          </select>
        )}
      </div>
      {variantes.length === 0 && <p className="text-sm text-muted-foreground">Escreva o template para ver o preview.</p>}
      {variantes.map((v, i) => (
        <div key={i}>
          {variantes.length > 1 && <p className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Variante {i + 1}</p>}
          <div className="rounded-lg border bg-card p-3 text-sm leading-relaxed break-words whitespace-pre-wrap">
            {canal === 'whatsapp' ? <TextoWhatsapp texto={v.texto} /> : <HtmlTelegram html={v.texto} />}
          </div>
          <p className={cn('mt-1 text-xs', v.excedeLegenda ? 'text-warning' : 'text-muted-foreground')}>
            {v.caracteres} caracteres
            {v.excedeLegenda && ` — passa de ${LIMITE_LEGENDA_TELEGRAM}: no Telegram a foto vai sozinha e o texto em outra mensagem.`}
          </p>
        </div>
      ))}
      {desconhecidas.length > 0 && <p className="text-xs text-destructive">Variável desconhecida: {desconhecidas.map((d) => `{${d}}`).join(', ')}. Ela vai aparecer assim no post.</p>}
      <p className="text-xs text-muted-foreground">Dados fictícios. Os 7 modelos prontos: {TEMPLATES_PRONTOS.map((t) => t.nome).join(' · ')}.</p>
    </div>
  );
}
