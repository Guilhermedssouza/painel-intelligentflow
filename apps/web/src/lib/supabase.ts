import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
// Chave pública do navegador. O Supabase trocou a "anon key" (JWT) pela "publishable key" (sb_publishable_...):
// aceita o nome novo e, se não houver, o antigo (no Netlify a publishable está hoje em VITE_SUPABASE_ANON_KEY).
const anonKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined;

/** true quando as variáveis do Supabase não foram definidas (ex.: Netlify sem env). */
export const supabaseNaoConfigurado = !url || !anonKey;

export const supabase: SupabaseClient = supabaseNaoConfigurado
  ? (null as unknown as SupabaseClient)
  : createClient(url!, anonKey!, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });

/** Traduz as mensagens de erro do Supabase Auth mais comuns. */
export function traduzErroAuth(mensagem: string): string {
  const m = mensagem.toLowerCase();
  if (m.includes('invalid login credentials')) return 'Email ou senha incorretos.';
  if (m.includes('email not confirmed')) return 'Confirme seu email antes de entrar (veja sua caixa de entrada).';
  if (m.includes('user already registered')) return 'Já existe uma conta com este email.';
  if (m.includes('password should be at least')) return 'A senha precisa ter pelo menos 6 caracteres.';
  if (m.includes('rate limit') || m.includes('too many')) return 'Muitas tentativas. Espere alguns minutos e tente de novo.';
  if (m.includes('same password') || m.includes('different from the old')) return 'A nova senha precisa ser diferente da atual.';
  if (m.includes('invalid email') || m.includes('unable to validate email')) return 'Email inválido.';
  if (m.includes('failed to fetch') || m.includes('network')) return 'Sem conexão com o servidor. Tente de novo.';
  return mensagem;
}
