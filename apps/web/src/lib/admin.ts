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
  /** Último dia do plano ('AAAA-MM-DD'); null = sem prazo. */
  vencimento?: string | null;
  assinatura?: { estado: 'ativa' | 'carencia' | 'bloqueada'; dias_restantes: number | null; sem_prazo: boolean };
  suspensa?: boolean;
  suspensa_em?: string | null;
  motivo_suspensao?: string | null;
  /** Plano que a conta pagou (durante um bônus o `plano` é o do bônus). */
  plano_pago?: string;
  plano_pago_nome?: string;
  /** Bônus gravado: ativo (até `ate`, inclusive) ou vencido (o plano pago já vale; só falta o job gravar). */
  bonus?: { estado: 'ativo' | 'vencido'; plano: string; plano_nome: string; ate: string | null; sem_voltar: boolean } | null;
  bonus_usado?: boolean;
}
export interface LicencaAdmin {
  id: string;
  rotulo: string;
  plano: string;
  dias: number;
  valida_ate: string;
  bonus: { plano: string; dias: number } | null;
  vendida_em: string | null;
  base_reembolso: 'venda' | 'geracao' | null;
  reembolso_ate: string | null;
  reembolso_dentro_do_prazo: boolean;
  reembolsada_em: string | null;
  outras_na_conta: number;
  status: 'disponivel' | 'usada' | 'revogada' | 'expirada' | 'reembolsada';
  criada_em: string;
  usada_em: string | null;
  revogada_em: string | null;
  conta: { id: string; nome: string | null; email: string | null } | null;
}
export interface PlanoAdmin {
  id: string;
  name: string;
}
