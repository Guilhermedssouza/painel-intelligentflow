// Contas de acesso (Supabase Auth) usadas pela administração da plataforma.
// A criação do usuário exige a service_role do Supabase, por isso só o worker faz (nunca o navegador).
// Regra de segredo: a senha entra por aqui e não sai em log, em erro nem em resposta.

import type { SupabaseClient } from '@supabase/supabase-js';

export type ResultadoCriarUsuario =
  | { ok: true; id: string }
  | { ok: false; codigo: 'ja_existe' | 'senha_fraca' | 'indisponivel' };

export interface UsuarioAuth {
  id: string;
  email: string | null;
  ultimoLogin: string | null;
}

/** O que a administração precisa do Supabase Auth (o teste troca por uma versão em memória). */
export interface AdminAuth {
  criarUsuario(p: { email: string; senha: string; nome: string; termsVersion?: string }): Promise<ResultadoCriarUsuario>;
  usuarios(): Promise<UsuarioAuth[]>;
  /** Apaga o usuário (login) no Supabase Auth. false = não apagou (o motivo vai para o log, sem dados pessoais). */
  excluirUsuario(id: string): Promise<boolean>;
}

const POR_PAGINA = 1000;
const MAX_PAGINAS = 10;

export function criarAdminAuth(supabase: SupabaseClient): AdminAuth {
  return {
    async criarUsuario({ email, senha, nome, termsVersion }) {
      const { data, error } = await supabase.auth.admin.createUser({
        email,
        password: senha,
        email_confirm: true, // o dono entrega a senha; sem e-mail de confirmação
        user_metadata: { name: nome, ...(termsVersion ? { terms_version: termsVersion } : {}) }, // o gatilho handle_new_user lê "name" (nome da conta) e "terms_version" (aceite dos termos)
      });
      if (error) {
        const codigo = String((error as { code?: string }).code ?? '');
        if (codigo === 'email_exists' || codigo === 'user_already_exists' || (error.status === 422 && /already|registered|exists/i.test(error.message))) {
          return { ok: false, codigo: 'ja_existe' };
        }
        if (codigo === 'weak_password') return { ok: false, codigo: 'senha_fraca' };
        // Só o código vai para o log: a mensagem do Supabase não deve carregar corpo de requisição, mas não arrisco.
        console.error(`[admin] Supabase Auth recusou criar usuário (status ${error.status ?? '?'}, código ${codigo || 'sem código'})`);
        return { ok: false, codigo: 'indisponivel' };
      }
      if (!data.user) return { ok: false, codigo: 'indisponivel' };
      return { ok: true, id: data.user.id };
    },

    async usuarios() {
      const lista: UsuarioAuth[] = [];
      for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
        const { data, error } = await supabase.auth.admin.listUsers({ page: pagina, perPage: POR_PAGINA });
        if (error) throw new Error(`Supabase Auth indisponível: ${error.message}`);
        for (const u of data.users) lista.push({ id: u.id, email: u.email ?? null, ultimoLogin: u.last_sign_in_at ?? null });
        if (data.users.length < POR_PAGINA) break;
      }
      return lista;
    },

    async excluirUsuario(id) {
      const { error } = await supabase.auth.admin.deleteUser(id);
      if (error) console.error(`[admin] Supabase Auth recusou apagar usuário (status ${error.status ?? '?'})`);
      return !error;
    },
  };
}
