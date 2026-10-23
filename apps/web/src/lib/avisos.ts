import { useEffect, useState } from 'react';
import { contar } from './consultas';
import { supabase } from './supabase';

export interface Aviso {
  id: string;
  level: 'critico' | 'atencao' | 'info';
  code: string;
  message: string;
  action_label: string | null;
  action_href: string | null;
  created_at: string;
}

/** Avisos abertos da conta (RLS filtra pela conta do usuário). */
export async function avisosAbertos(): Promise<Aviso[]> {
  const { data, error } = await supabase
    .from('alerts')
    .select('id, level, code, message, action_label, action_href, created_at')
    .is('resolved_at', null)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []) as Aviso[];
}

/** Dispensar = marcar resolved_at (o navegador só pode alterar essa coluna: migration 0002). */
export async function dispensarAviso(id: string): Promise<void> {
  const { error } = await supabase.from('alerts').update({ resolved_at: new Date().toISOString() }).eq('id', id).is('resolved_at', null);
  if (error) throw new Error(error.message);
  window.dispatchEvent(new Event(EVENTO_AVISOS));
}

export const EVENTO_AVISOS = 'avisos-mudaram';

/** Quantidade de avisos críticos abertos (menu lateral). Atualiza a cada minuto e quando um aviso é dispensado. */
export function useCriticosAbertos(contaId: string | undefined): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!contaId) return;
    let vivo = true;
    const buscar = () =>
      contar('alerts', (q) => q.is('resolved_at', null).eq('level', 'critico'))
        .then((v) => vivo && setN(v))
        .catch(() => undefined); // o contador é só um enfeite: falhar não pode quebrar o menu
    void buscar();
    const timer = window.setInterval(() => void buscar(), 60_000);
    window.addEventListener(EVENTO_AVISOS, buscar);
    return () => {
      vivo = false;
      window.clearInterval(timer);
      window.removeEventListener(EVENTO_AVISOS, buscar);
    };
  }, [contaId]);
  return n;
}
