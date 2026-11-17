import { situacaoDaConta, type SituacaoBonus } from '@intelligentflow/core';
import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import { chamarWorker } from '@/lib/worker';

/** Situação da assinatura, como o worker calcula (GET /assinatura). A regra é do core; a tela só mostra. */
export interface Assinatura {
  estado: 'ativa' | 'carencia' | 'bloqueada';
  vencimento: string | null;
  sem_prazo: boolean;
  dias_depois: number | null;
  dias_restantes: number | null;
  plano_id: string | null;
  plano: string | null;
  /** Bônus promocional ativo hoje (faixa, aviso nos últimos 7 dias e o que se perde), ou null. Vem pronto do worker. */
  bonus: SituacaoBonus | null;
}

export interface Conta {
  id: string;
  name: string;
  plan_id: string;
  whatsapp_instance: string | null;
  created_at: string;
  plano: { name: string; features: string[]; max_groups: number | null; max_marketplaces: number | null } | null;
}

interface AuthState {
  carregando: boolean;
  session: Session | null;
  conta: Conta | null;
  nomeExibicao: string | null;
  erroConta: string | null;
  /** Conta suspensa pela Administração: o banco não devolve mais nada dela (migration 0021). */
  contaSuspensa: boolean;
  /** Assinatura da conta (null = ainda não carregou ou o worker não respondeu: o painel não bloqueia por isso, o worker é quem recusa). */
  assinatura: Assinatura | null;
  recarregarAssinatura: () => Promise<void>;
  /** Confirmação da última renovação por licença (a faixa de carência some ao renovar e levaria a mensagem junto). */
  mensagemRenovacao: string | null;
  definirMensagemRenovacao: (m: string | null) => void;
  /** Rodou o fluxo "esqueci a senha": o usuário entrou pelo link do email e precisa definir senha nova. */
  recuperandoSenha: boolean;
  concluirRecuperacao: () => void;
  recarregarConta: () => Promise<void>;
  sair: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [carregandoSessao, setCarregandoSessao] = useState(true);
  const [carregandoConta, setCarregandoConta] = useState(false);
  const [conta, setConta] = useState<Conta | null>(null);
  const [nomeExibicao, setNomeExibicao] = useState<string | null>(null);
  const [erroConta, setErroConta] = useState<string | null>(null);
  const [contaSuspensa, setContaSuspensa] = useState(false);
  const [recuperandoSenha, setRecuperandoSenha] = useState(false);
  const [assinatura, setAssinatura] = useState<Assinatura | null>(null);
  const [mensagemRenovacao, definirMensagemRenovacao] = useState<string | null>(null);
  const planoGravado = useRef<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setCarregandoSessao(false);
    });
    const { data } = supabase.auth.onAuthStateChange((evento, nova) => {
      if (evento === 'PASSWORD_RECOVERY') setRecuperandoSenha(true);
      if (evento === 'SIGNED_OUT') setRecuperandoSenha(false);
      setSession(nova);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id ?? null;

  const carregarConta = useCallback(async (uid: string | null) => {
    if (!uid) {
      setConta(null);
      setNomeExibicao(null);
      setContaSuspensa(false);
      return;
    }
    setCarregandoConta(true);
    setErroConta(null);
    // RLS: o usuário só enxerga as contas das quais é membro.
    const [membro, perfil] = await Promise.all([
      supabase
        .from('account_members')
        .select(
          'role, accounts(id, name, plan_id, whatsapp_instance, created_at, plans!accounts_plan_id_fkey(name, features, max_groups, max_marketplaces))',
        )
        .eq('user_id', uid)
        .order('account_id') // mesma regra do worker (src/db.ts contaDoUsuario)
        .limit(1)
        .maybeSingle(),
      supabase.from('profiles').select('display_name').eq('user_id', uid).maybeSingle(),
    ]);
    if (membro.error) {
      setErroConta(membro.error.message);
      setConta(null);
      setContaSuspensa(false);
    } else {
      const situacao = situacaoDaConta(membro.data as { accounts?: unknown } | null);
      const acc = situacao === 'ok' ? (membro.data as any).accounts : null;
      setConta(acc ? { ...acc, plano: acc.plans ?? null } : null);
      setContaSuspensa(situacao === 'suspensa');
      if (situacao === 'sem_conta') setErroConta('Nenhuma conta vinculada a este usuário.');
    }
    setNomeExibicao(perfil.data?.display_name ?? null);
    setCarregandoConta(false);
  }, []);

  useEffect(() => {
    void carregarConta(userId);
  }, [userId, carregarConta]);

  // A situação da assinatura vem do worker (uma regra só, no servidor). Sem resposta em 6 s o painel segue: quem recusa é o worker.
  const contaId = conta?.id ?? null;
  planoGravado.current = conta?.plan_id ?? null;
  const carregarAssinatura = useCallback(async () => {
    const r = await Promise.race([chamarWorker<{ assinatura: Assinatura }>('/assinatura', undefined, 'GET'), new Promise<null>((ok) => setTimeout(() => ok(null), 6000))]);
    if (r && r.ok) {
      setAssinatura(r.assinatura);
      // O menu e a tela Planos leem o plano por `accounts.plan_id`. Se o plano que vale agora é outro (o bônus acabou e o job
      // ainda não gravou), troca os recursos pelos do plano efetivo: o painel nunca mostra Premium depois do fim do bônus.
      const efetivo = r.assinatura.plano_id;
      if (efetivo && planoGravado.current && efetivo !== planoGravado.current) {
        const { data } = await supabase.from('plans').select('name, features, max_groups, max_marketplaces').eq('id', efetivo).maybeSingle();
        if (data) setConta((c) => (c && c.plan_id !== efetivo ? { ...c, plano: data as Conta['plano'] } : c));
      }
    }
  }, []);
  useEffect(() => {
    setAssinatura(null);
    if (contaId) void carregarAssinatura();
  }, [contaId, carregarAssinatura]);

  const valor: AuthState = {
    carregando: carregandoSessao || carregandoConta,
    session,
    conta,
    nomeExibicao,
    erroConta,
    contaSuspensa,
    assinatura,
    recarregarAssinatura: carregarAssinatura,
    mensagemRenovacao,
    definirMensagemRenovacao,
    recuperandoSenha,
    concluirRecuperacao: () => setRecuperandoSenha(false),
    recarregarConta: () => carregarConta(userId),
    sair: async () => {
      await supabase.auth.signOut();
    },
  };

  return <AuthContext.Provider value={valor}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth fora do AuthProvider');
  return ctx;
}

/** Nome para saudação: nome de exibição → nome da conta → parte antes do @. */
export function nomeDoUsuario(a: Pick<AuthState, 'nomeExibicao' | 'conta' | 'session'>): string {
  return a.nomeExibicao || a.conta?.name || a.session?.user.email?.split('@')[0] || '';
}
