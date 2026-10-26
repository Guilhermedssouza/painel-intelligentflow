import { ChevronDown, Info } from 'lucide-react';
import { useState } from 'react';
import { EXPLICACOES, type ChaveExplicacao } from '@/lib/explicacoes';
import { cn } from '@/lib/utils';

const chaveGuardada = (pagina: string) => `if-ajuda-fechada:${pagina}`;

function lerFechada(pagina: string): boolean {
  try {
    return localStorage.getItem(chaveGuardada(pagina)) === '1';
  } catch {
    return false;
  }
}

function gravarFechada(pagina: string, fechada: boolean) {
  try {
    if (fechada) localStorage.setItem(chaveGuardada(pagina), '1');
    else localStorage.removeItem(chaveGuardada(pagina));
  } catch {
    // sem armazenamento (aba anônima): só não lembra
  }
}

/** "O que é esta página?": aberto na primeira visita; fechado, vira uma linha. Lembra a escolha neste navegador. */
export function ComoFunciona({ pagina }: { pagina: ChaveExplicacao }) {
  const e = EXPLICACOES[pagina];
  const [aberto, setAberto] = useState(() => !lerFechada(pagina));

  function alternar() {
    gravarFechada(pagina, aberto);
    setAberto(!aberto);
  }

  return (
    <div className="mb-6 rounded-lg border border-primary/25 bg-primary/5 text-sm">
      <button type="button" onClick={alternar} aria-expanded={aberto} className="flex w-full items-center gap-2 px-4 py-2.5 text-left font-medium">
        <Info className="size-4 shrink-0 text-primary" />
        <span className="flex-1">O que é esta página?</span>
        <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', aberto && 'rotate-180')} />
      </button>
      {aberto && (
        <div className="space-y-2 px-4 pb-4">
          {'aviso' in e && e.aviso && <p className="font-medium text-warning">{e.aviso}</p>}
          <p>
            <strong>O que é:</strong> {e.oQueE}
          </p>
          <p>
            <strong>Para que serve:</strong> {e.paraQueServe}
          </p>
          <p className="text-muted-foreground">
            <strong className="text-foreground">Exemplo:</strong> {e.exemplo}
          </p>
          <button type="button" onClick={alternar} className="text-xs text-primary underline-offset-2 hover:underline">
            Entendi, esconder
          </button>
        </div>
      )}
    </div>
  );
}
