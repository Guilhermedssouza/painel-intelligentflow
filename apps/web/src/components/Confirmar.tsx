import { Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';

/** Confirmação de ação destrutiva (excluir grupo, excluir todos os itens da fila...). */
export function Confirmar({
  aberto,
  titulo,
  texto,
  rotuloConfirmar = 'Excluir',
  ocupado,
  podeConfirmar = true,
  aoConfirmar,
  aoCancelar,
}: {
  aberto: boolean;
  titulo: string;
  texto: ReactNode;
  rotuloConfirmar?: string;
  ocupado?: boolean;
  /** false = botão de confirmar desligado (ex.: falta digitar a confirmação). */
  podeConfirmar?: boolean;
  aoConfirmar: () => void;
  aoCancelar: () => void;
}) {
  return (
    <Dialog aberto={aberto} aoFechar={aoCancelar} titulo={titulo}>
      <div className="text-sm text-muted-foreground">{texto}</div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="outline" onClick={aoCancelar} disabled={ocupado}>
          Cancelar
        </Button>
        <Button variant="destructive" onClick={aoConfirmar} disabled={ocupado || !podeConfirmar}>
          {ocupado && <Loader2 className="animate-spin" />} {rotuloConfirmar}
        </Button>
      </div>
    </Dialog>
  );
}
