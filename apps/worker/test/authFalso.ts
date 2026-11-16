// Supabase Auth falso do item 4a: criar usuário imita o gatilho handle_new_user (conta no plano de teste, vínculo de dono
// e, se a versão dos termos for conhecida, o aceite). Usado pelos testes e pelo servidor de conferência de tela.

import { randomUUID } from 'node:crypto';
import type { AdminAuth, ResultadoCriarUsuario } from '../src/admin/auth';
import type { BancoFalso } from './bancoFalso';
import { A, B } from './cenario';

export function authFalso(banco: BancoFalso, opcoes: { falha?: ResultadoCriarUsuario; semAceiteNoGatilho?: boolean; semConta?: boolean } = {}) {
  const usuarios: { id: string; email: string | null; ultimoLogin: string | null }[] = [
    { id: A.user, email: 'dono@exemplo.com', ultimoLogin: null },
    { id: B.user, email: 'cliente-b@exemplo.com', ultimoLogin: null },
  ];
  const chamadas: { email: string; senha: string; nome: string; termsVersion?: string }[] = [];
  const admin: AdminAuth = {
    async criarUsuario(p) {
      chamadas.push(p);
      if (opcoes.falha) return opcoes.falha;
      if (usuarios.some((u) => u.email === p.email)) return { ok: false, codigo: 'ja_existe' };
      const id = randomUUID();
      usuarios.push({ id, email: p.email, ultimoLogin: null });
      if (opcoes.semConta) return { ok: true, id };
      // Imita o gatilho handle_new_user: conta no plano de teste, vínculo de dono e (versão conhecida) o aceite.
      const conta = randomUUID();
      banco.linhas('accounts').push({ id: conta, name: p.nome, plan_id: 'trial', trial_ends_at: '2026-11-23T00:00:00Z', created_at: '2026-11-16T12:00:00Z' });
      banco.linhas('account_members').push({ account_id: conta, user_id: id, role: 'owner' });
      if (!opcoes.semAceiteNoGatilho && ['2026-11-14', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19'].includes(p.termsVersion ?? '')) {
        banco.linhas('terms_acceptances').push({ account_id: conta, user_id: id, terms_version: p.termsVersion });
      }
      return { ok: true, id };
    },
    usuarios: async () => usuarios,
    excluirUsuario: async () => true,
  };
  return { admin, chamadas, usuarios };
}
