import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Modal simples: fundo escurecido, Esc e clique fora fecham, foco vai para o painel. */
export function Dialog({
  aberto,
  aoFechar,
  titulo,
  subtitulo,
  children,
  className,
}: {
  aberto: boolean;
  aoFechar: () => void;
  titulo: ReactNode;
  subtitulo?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const painel = useRef<HTMLDivElement>(null);
  // aoFechar costuma chegar como função nova a cada render (ex.: `() => setX(null)`). Se ela fosse dependência do efeito,
  // cada letra digitada num campo do modal rodaria o efeito de novo e o foco voltaria para o painel (30/10/2026: o campo
  // "Motivo" da suspensão perdia o foco a cada letra). O efeito roda só ao abrir; o Esc lê a função mais recente pelo ref.
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  useEffect(() => {
    if (!aberto) return;
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && fechar.current();
    document.addEventListener('keydown', tecla);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    painel.current?.focus();
    return () => {
      document.removeEventListener('keydown', tecla);
      document.body.style.overflow = overflow;
    };
  }, [aberto]);

  if (!aberto) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4" onMouseDown={aoFechar}>
      <div
        ref={painel}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
        className={cn(
          'max-h-[92vh] w-full overflow-y-auto rounded-t-xl border bg-card text-card-foreground shadow-xl outline-none sm:max-w-lg sm:rounded-xl',
          className,
        )}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b bg-card px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">{titulo}</h2>
            {subtitulo && <p className="text-sm text-muted-foreground">{subtitulo}</p>}
          </div>
          <button type="button" onClick={aoFechar} className="rounded-md p-1 text-muted-foreground hover:bg-secondary" aria-label="Fechar">
            <X className="size-5" />
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
      </div>
    </div>
  );
}
