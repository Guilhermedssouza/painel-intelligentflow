// Validação do token do painel (Supabase Auth) + nível de autenticação (aal).
//
// O `aal` ("aal1" = só senha, "aal2" = senha + autenticador) é uma claim do JWT do Supabase.
// REGRA: o `aal` só é lido DEPOIS de `auth.getUser(jwt)` aceitar o mesmo token (assinatura, validade e sessão não
// revogada). Um JWT forjado com payload `aal2` e assinatura inválida morre aqui, no getUser, com 401: a claim
// nunca é olhada. O `userId` também vem do getUser, nunca do payload.
// O token nunca é logado.

import type { SupabaseClient } from '@supabase/supabase-js';

export type NivelAal = 'aal1' | 'aal2';

/** O que o middleware precisa saber de uma sessão aceita pelo Supabase. */
export interface SessaoValida {
  userId: string;
  /** null = o token não traz a claim (tratado como "não é aal2"). */
  aal: NivelAal | null;
}

/** Devolve a sessão se o token for válido, ou null. Erro de rede/servidor do Supabase lança (vira 500, não "sessão expirou"). */
export type ValidarToken = (jwt: string) => Promise<SessaoValida | null>;

/** Lê a claim `aal` do payload de um JWT JÁ VALIDADO. Sem validar nada: não chame com token que o getUser não aceitou. */
export function aalDoJwtJaValidado(jwt: string): NivelAal | null {
  const partes = jwt.split('.');
  if (partes.length !== 3 || !partes[1]) return null;
  try {
    const payload = JSON.parse(Buffer.from(partes[1], 'base64url').toString('utf8')) as { aal?: unknown };
    return payload.aal === 'aal1' || payload.aal === 'aal2' ? payload.aal : null;
  } catch {
    return null;
  }
}

/** Valida o JWT no próprio Supabase Auth e, só se aceito, devolve o usuário e o aal do MESMO token. */
export function criarValidarToken(supabase: Pick<SupabaseClient, 'auth'>): ValidarToken {
  return async (jwt) => {
    const { data, error } = await supabase.auth.getUser(jwt);
    if (!error) {
      const userId = data.user?.id;
      return userId ? { userId, aal: aalDoJwtJaValidado(jwt) } : null;
    }
    if (error.status && error.status < 500) return null; // token inválido/expirado → 401
    throw new Error(`Supabase Auth indisponível: ${error.message}`); // rede/servidor → 500
  };
}

export const MENSAGEM_MFA_NECESSARIO = 'Confirme o código do autenticador para acessar a Administração.';
