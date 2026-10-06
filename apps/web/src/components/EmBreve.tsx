import { Hammer } from 'lucide-react';

/** Faixa discreta dizendo em que fase a tela ganha função. */
export function EmBreve({ fase }: { fase: number }) {
  return (
    <div className="mb-6 flex items-center gap-2 rounded-lg border bg-muted px-3 py-2 text-xs text-muted-foreground">
      <Hammer className="size-3.5 shrink-0" />
      Esta tela ganha função na Fase {fase}. Por enquanto mostra só a estrutura.
    </div>
  );
}
