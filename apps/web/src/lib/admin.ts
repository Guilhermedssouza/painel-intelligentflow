import { useEffect, useState } from 'react';
import { supabase } from './supabase';

/**
 * O usuário logado é administrador da plataforma? A policy da tabela só deixa ler a PRÓPRIA linha.
 * Isto só decide se o menu aparece: quem de fato protege as ações é o worker (confere platform_admins em toda rota /admin).
 */
export function useEhAdmin(userId: string | null | undefined): boolean {
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    let vivo = true;
    setAdmin(false);
    if (!userId) return;
    supabase
      .from('platform_admins')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data }) => vivo && setAdmin(data != null));
    return () => {
      vivo = false;
    };
  }, [userId]);
  return admin;
}

export interface ContaAdmin {
  id: string;
  nome: string | null;
  email: string | null;
  plano: string;
  plano_nome: string;
  criada_em: string | null;
  ultimo_login: string | null;
  administrador: boolean;
  suspensa?: boolean;
  suspensa_em?: string | null;
  motivo_suspensao?: string | null;
}
export interface PlanoAdmin {
  id: string;
  name: string;
}
