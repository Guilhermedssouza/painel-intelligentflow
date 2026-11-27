// Autenticador (TOTP) do administrador, pelo MFA nativo do Supabase Auth. Sem migration, sem rota nova no worker.
// O código só é pedido no /admin e em Configurações, nunca no login.
// Nada aqui loga o segredo, o QR nem o código digitado.

import { useCallback, useEffect, useState } from 'react';
import { supabase, traduzErroAuth } from './supabase';

export type NivelAal = 'aal1' | 'aal2';

export interface FatorTotp {
  id: string;
  apelido: string | null;
  criadoEm: string;
}

export interface EstadoMfa {
  carregando: boolean;
  /** Fatores TOTP já confirmados (só estes contam para subir ao aal2). */
  fatores: FatorTotp[];
  /** Nível da sessão atual (aal1 = só senha; aal2 = senha + autenticador). */
  nivel: NivelAal | null;
  recarregar: () => Promise<void>;
}

export const CODIGO_RE = /^\d{6}$/;

export function traduzErroMfa(mensagem: string): string {
  const m = mensagem.toLowerCase();
  if (m.includes('invalid totp') || m.includes('verification failed') || m.includes('invalid code') || (m.includes('challenge') && m.includes('expired'))) {
    return 'Código incorreto ou vencido. Confira o relógio do celular e digite o código atual.';
  }
  if (m.includes('aal2')) return 'Confirme o código do autenticador antes de continuar.';
  return traduzErroAuth(mensagem);
}

async function lerEstado(): Promise<{ fatores: FatorTotp[]; nivel: NivelAal | null }> {
  const [lista, aal] = await Promise.all([supabase.auth.mfa.listFactors(), supabase.auth.mfa.getAuthenticatorAssuranceLevel()]);
  const fatores = (lista.data?.totp ?? [])
    .filter((f) => f.status === 'verified')
    .map((f) => ({ id: f.id, apelido: f.friendly_name ?? null, criadoEm: f.created_at }));
  return { fatores, nivel: (aal.data?.currentLevel as NivelAal | null | undefined) ?? null };
}

/** Estado do MFA do usuário logado. Falha de rede = sem fatores (a tela deixa tentar de novo). */
export function useMfa(ativo = true): EstadoMfa {
  const [estado, setEstado] = useState<{ carregando: boolean; fatores: FatorTotp[]; nivel: NivelAal | null }>({ carregando: ativo, fatores: [], nivel: null });
  const recarregar = useCallback(async () => {
    try {
      setEstado({ ...(await lerEstado()), carregando: false });
    } catch {
      setEstado({ carregando: false, fatores: [], nivel: null });
    }
  }, []);
  useEffect(() => {
    if (ativo) void recarregar();
    else setEstado({ carregando: false, fatores: [], nivel: null });
  }, [ativo, recarregar]);
  return { ...estado, recarregar };
}

export type Resultado<T = object> = ({ ok: true } & T) | { ok: false; erro: string };

/** Começa o cadastro: apaga tentativas abandonadas (não confirmadas) e devolve o QR e o segredo para digitar à mão. */
export async function iniciarCadastro(): Promise<Resultado<{ fatorId: string; qrSvg: string; segredo: string }>> {
  const todos = await supabase.auth.mfa.listFactors();
  for (const f of todos.data?.all ?? []) {
    if (f.factor_type === 'totp' && f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `IntelligentFlow ${new Date().toISOString().slice(0, 10)}` });
  if (error || !data) return { ok: false, erro: traduzErroMfa(error?.message ?? 'Não consegui iniciar o cadastro.') };
  return { ok: true, fatorId: data.id, qrSvg: data.totp.qr_code, segredo: data.totp.secret };
}

/** Confirma o código (cadastro novo ou subida para aal2). Em caso de sucesso o Supabase renova a sessão já com aal2. */
export async function confirmarCodigo(fatorId: string, codigo: string): Promise<Resultado> {
  if (!CODIGO_RE.test(codigo)) return { ok: false, erro: 'Digite os 6 números do aplicativo autenticador.' };
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: fatorId, code: codigo });
  return error ? { ok: false, erro: traduzErroMfa(error.message) } : { ok: true };
}

/** Remove o autenticador. O Supabase só deixa com a sessão em aal2, então confirma o código primeiro. */
export async function removerFator(fatorId: string, codigo: string): Promise<Resultado> {
  const prova = await confirmarCodigo(fatorId, codigo);
  if (!prova.ok) return prova;
  const { error } = await supabase.auth.mfa.unenroll({ factorId: fatorId });
  return error ? { ok: false, erro: traduzErroMfa(error.message) } : { ok: true };
}
