import { CheckCircle2, XCircle } from 'lucide-react';
import type { Aviso } from './tipos';

export function Mensagem({ aviso }: { aviso: Aviso }) {
  if (!aviso) return null;
  const Icone = aviso.tipo === 'ok' ? CheckCircle2 : XCircle;
  return (
    <p className={`flex items-start gap-1.5 text-sm ${aviso.tipo === 'ok' ? 'text-success' : 'text-destructive'}`} role="status">
      <Icone className="mt-0.5 size-4 shrink-0" />
      {aviso.texto}
    </p>
  );
}
