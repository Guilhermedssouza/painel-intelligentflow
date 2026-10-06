import { supabase } from './supabase';

type Filtro = (q: ReturnType<ReturnType<typeof supabase.from>['select']>) => ReturnType<ReturnType<typeof supabase.from>['select']>;

/** Conta linhas visíveis (RLS já filtra pela conta do usuário). */
export async function contar(tabela: string, filtro?: Filtro): Promise<number> {
  let q = supabase.from(tabela).select('*', { count: 'exact', head: true });
  if (filtro) q = filtro(q);
  const { count, error } = await q;
  if (error) throw new Error(error.message);
  return count ?? 0;
}
