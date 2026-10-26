import { inicioDoDiaBrasilia } from '@/lib/datas';
import { supabase } from '@/lib/supabase';
import type { GrupoResumo, ItemFila } from './tipos';

export type Aba = 'todos' | 'pendentes' | 'enviados' | 'falhas';

export const STATUS_DA_ABA: Record<Aba, string[] | null> = {
  todos: null,
  pendentes: ['pendente', 'aprovado'],
  enviados: ['enviado'],
  falhas: ['falhou'],
};

export interface DadosFila {
  itens: ItemFila[];
  contagens: Record<Aba, number>;
  enviadosHoje: number;
  /** Há item em 'enviando' (a tela atualiza sozinha enquanto houver). */
  enviando: boolean;
}

export const LIMITE_LISTA = 200;

async function contar(filtro?: (q: any) => any): Promise<number> {
  let q: any = supabase.from('queue_items').select('id', { count: 'exact', head: true });
  if (filtro) q = filtro(q);
  const { count, error } = await q;
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/** Leitura direta pelo Supabase (RLS filtra pela conta). Escrita na fila só pelo worker. */
export async function carregarFila(aba: Aba): Promise<DadosFila> {
  const status = STATUS_DA_ABA[aba];
  let q = supabase.from('queue_items').select('*').order('created_at', { ascending: false }).limit(LIMITE_LISTA);
  if (status) q = q.in('status', status);
  const [lista, todos, pendentes, enviados, falhas, hoje, enviando] = await Promise.all([
    q,
    contar(),
    contar((x) => x.in('status', ['pendente', 'aprovado'])),
    contar((x) => x.eq('status', 'enviado')),
    contar((x) => x.eq('status', 'falhou')),
    contar((x) => x.eq('status', 'enviado').gte('sent_at', inicioDoDiaBrasilia())),
    contar((x) => x.eq('status', 'enviando')),
  ]);
  if (lista.error) throw new Error(lista.error.message);
  return {
    itens: (lista.data ?? []) as ItemFila[],
    contagens: { todos, pendentes, enviados, falhas },
    enviadosHoje: hoje,
    enviando: enviando > 0,
  };
}

export async function carregarGruposResumo(): Promise<GrupoResumo[]> {
  const { data, error } = await supabase
    .from('dispatch_groups')
    .select('id, name, marketplaces, template, extra_texts, max_offers_day, image_mode, active, require_approval, ml_require_approval')
    .order('name');
  if (error) throw new Error(error.message);
  return (data ?? []) as GrupoResumo[];
}
