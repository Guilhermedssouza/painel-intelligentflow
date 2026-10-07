import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Painel lateral (direita no desktop, tela cheia no celular). Esc fecha; clicar no fundo NÃO fecha
 * (formulário grande: perder o que foi digitado por um clique fora seria ruim).
 */
export function Sheet({
  aberto,
  aoFechar,
  titulo,
  subtitulo,
  children,
  rodape,
  className,
}: {
  aberto: boolean;
  aoFechar: () => void;
  titulo: ReactNode;
  subtitulo?: ReactNode;
  children: ReactNode;
  rodape?: ReactNode;
  className?: string;
}) {
  const painel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    // Com um diálogo aberto por cima (ex.: Guia de Regras), o Esc fecha só ele.
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && document.querySelectorAll('[role="dialog"]').length <= 1 && aoFechar();
    document.addEventListener('keydown', tecla);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    painel.current?.focus();
    return () => {
      document.removeEventListener('keydown', tecla);
      document.body.style.overflow = overflow;
    };
  }, [aberto, aoFechar]);

  if (!aberto) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/60">
      <div
        ref={painel}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className={cn('absolute inset-y-0 right-0 flex w-full flex-col border-l bg-card text-card-foreground shadow-xl outline-none sm:max-w-2xl', className)}
      >
        <div className="flex items-start justify-between gap-3 border-b px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">{titulo}</h2>
            {subtitulo && <p className="text-sm text-muted-foreground">{subtitulo}</p>}
          </div>
          <button type="button" onClick={aoFechar} className="rounded-md p-1 text-muted-foreground hover:bg-secondary" aria-label="Fechar">
            <X className="size-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {rodape && <div className="border-t px-5 py-3">{rodape}</div>}
      </div>
    </div>
  );
}
