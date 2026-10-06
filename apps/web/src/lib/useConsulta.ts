import { useEffect, useState } from 'react';

/** Roda uma consulta assíncrona ao montar (e quando as dependências mudam). */
export function useConsulta<T>(fn: () => Promise<T>, deps: unknown[]): { dados: T | null; carregando: boolean; erro: string | null } {
  const [estado, setEstado] = useState<{ dados: T | null; carregando: boolean; erro: string | null }>({
    dados: null,
    carregando: true,
    erro: null,
  });
  useEffect(() => {
    let vivo = true;
    setEstado((e) => ({ ...e, carregando: true }));
    fn()
      .then((dados) => vivo && setEstado({ dados, carregando: false, erro: null }))
      .catch((e: unknown) => vivo && setEstado({ dados: null, carregando: false, erro: e instanceof Error ? e.message : String(e) }));
    return () => {
      vivo = false;
    };
  }, deps);
  return estado;
}
