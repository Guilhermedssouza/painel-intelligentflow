import type { ReactNode } from 'react';
import type { ChaveExplicacao } from '@/lib/explicacoes';
import { ComoFunciona } from './ComoFunciona';

export function PageHeader({ titulo, subtitulo, acoes, ajuda }: { titulo: string; subtitulo?: ReactNode; acoes?: ReactNode; ajuda?: ChaveExplicacao }) {
  return (
    <>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{titulo}</h1>
          {subtitulo && <p className="mt-1 text-sm text-muted-foreground">{subtitulo}</p>}
        </div>
        {acoes && <div className="flex flex-wrap gap-2">{acoes}</div>}
      </div>
      {ajuda && <ComoFunciona pagina={ajuda} />}
    </>
  );
}
