// Banco das licenças (service_role; a tabela license_keys não tem acesso do navegador). Nenhuma função daqui devolve o
// hash nem recebe o texto da licença: o hash entra só nas funções que reivindicam e criam.

import { diaBrasiliaDe, novoVencimento, statusDaLicenca, type PlanoVendavel, type StatusLicenca } from '@intelligentflow/core';
import { checar, type Db } from '../db';

export interface LicencaReivindicada {
  id: string;
  plan_id: PlanoVendavel;
  days: number;
  label: string;
}

export async function criarLicenca(db: Db, p: { hash: string; plano: PlanoVendavel; dias: number; rotulo: string; validaAte: string; criadaPor: string }): Promise<{ id: string }> {
  const r = checar(
    await db
      .from('license_keys')
      .insert({ key_hash: p.hash, plan_id: p.plano, days: p.dias, label: p.rotulo, redeemable_until: p.validaAte, created_by: p.criadaPor })
      .select('id')
      .single(),
  ) as { id: string };
  return { id: r.id };
}

/**
 * USO ÚNICO: UM só `update … where redeemed_at is null and revoked_at is null and redeemable_until >= hoje … returning`.
 * Dois resgates simultâneos da mesma licença: o banco deixa um passar; o outro não acha linha e recebe `null`.
 * (Nunca ler e depois gravar: isso abriria a corrida.) `null` vale para inexistente, usada, revogada e expirada.
 */
export async function reivindicarLicenca(db: Db, hash: string, hoje: string, agoraIso: string, contaId: string | null): Promise<LicencaReivindicada | null> {
  const linhas = checar(
    await db
      .from('license_keys')
      .update({ redeemed_at: agoraIso, redeemed_account_id: contaId })
      .eq('key_hash', hash)
      .is('redeemed_at', null)
      .is('revoked_at', null)
      .gte('redeemable_until', hoje)
      .select('id, plan_id, days, label'),
  ) as LicencaReivindicada[];
  return linhas[0] ?? null;
}

/** Desfaz a reivindicação de uma licença cujo resgate não chegou ao fim (a conta não foi criada, por exemplo). */
export async function liberarLicenca(db: Db, id: string): Promise<void> {
  checar(await db.from('license_keys').update({ redeemed_at: null, redeemed_account_id: null }).eq('id', id));
}

export async function vincularContaNaLicenca(db: Db, id: string, contaId: string): Promise<void> {
  checar(await db.from('license_keys').update({ redeemed_account_id: contaId }).eq('id', id));
}

/** Conta nova (cadastro por licença): plano e vencimento da licença, sem disputa (a conta acabou de nascer). */
export async function aplicarLicencaEmContaNova(db: Db, contaId: string, plano: PlanoVendavel, dias: number, agoraMs: number): Promise<string> {
  const venc = novoVencimento(null, dias, diaBrasiliaDe(agoraMs));
  checar(await db.from('accounts').update({ plan_id: plano, plan_expires_on: venc, trial_ends_at: null }).eq('id', contaId));
  return venc;
}

const TENTATIVAS_RENOVACAO = 5;

/**
 * Renovação: soma os dias ao vencimento (ou a hoje, se já passou) e troca o plano para o da licença. Duas licenças
 * resgatadas ao mesmo tempo na mesma conta não perdem dias: a gravação só vale se o vencimento ainda é o que foi lido
 * (`plan_expires_on` igual ao lido); senão lê de novo e refaz. `null` = não conseguiu depois de várias tentativas.
 */
export async function renovarConta(db: Db, contaId: string, plano: PlanoVendavel, dias: number, agoraMs: number): Promise<{ de: string | null; para: string } | null> {
  for (let i = 0; i < TENTATIVAS_RENOVACAO; i++) {
    const conta = checar(await db.from('accounts').select('plan_expires_on').eq('id', contaId).maybeSingle()) as { plan_expires_on?: string | null } | null;
    if (!conta) return null;
    const de = conta.plan_expires_on ?? null;
    const para = novoVencimento(de, dias, diaBrasiliaDe(agoraMs));
    const q = db.from('accounts').update({ plan_id: plano, plan_expires_on: para, trial_ends_at: null }).eq('id', contaId);
    const gravou = checar(await (de === null ? q.is('plan_expires_on', null) : q.eq('plan_expires_on', de)).select('id')) as unknown[];
    if (gravou.length === 1) return { de, para };
  }
  return null;
}

/** Conta tem aceite dos termos gravado pelo gatilho? Se não, grava (hora do servidor, que é o default da coluna). */
export async function garantirAceite(db: Db, contaId: string, userId: string, versao: string): Promise<void> {
  const ja = checar(await db.from('terms_acceptances').select('id').eq('user_id', userId).eq('terms_version', versao).limit(1)) as unknown[];
  if (ja.length > 0) return;
  checar(await db.from('terms_acceptances').insert({ account_id: contaId, user_id: userId, terms_version: versao }));
}

export type ResultadoRevogar = 'revogada' | 'nao_existe' | 'usada' | 'ja_revogada';

/** Só revoga o que não foi usado nem revogado, no mesmo UPDATE condicional (revogar x resgatar ao mesmo tempo: um só ganha). */
export async function revogarLicenca(db: Db, id: string, agoraIso: string): Promise<ResultadoRevogar> {
  const ok = checar(await db.from('license_keys').update({ revoked_at: agoraIso }).eq('id', id).is('redeemed_at', null).is('revoked_at', null).select('id')) as unknown[];
  if (ok.length === 1) return 'revogada';
  const l = checar(await db.from('license_keys').select('redeemed_at, revoked_at').eq('id', id).maybeSingle()) as { redeemed_at: string | null; revoked_at: string | null } | null;
  if (!l) return 'nao_existe';
  return l.redeemed_at ? 'usada' : 'ja_revogada';
}

export async function licencaPorId(db: Db, id: string): Promise<{ id: string; label: string; plan_id: string; days: number } | null> {
  return (checar(await db.from('license_keys').select('id, label, plan_id, days').eq('id', id).maybeSingle()) as { id: string; label: string; plan_id: string; days: number } | null) ?? null;
}

export interface LicencaListada {
  id: string;
  rotulo: string;
  plano: string;
  dias: number;
  valida_ate: string;
  status: StatusLicenca;
  criada_em: string;
  usada_em: string | null;
  revogada_em: string | null;
  /** Conta que usou (nome e id). Nulo se ainda não usada ou se a conta foi excluída depois. */
  conta: { id: string; nome: string | null } | null;
}

const LIMITE_LISTA = 500;

/** Lista as licenças SEM o hash e SEM o texto (a consulta nomeia as colunas: um campo novo na tabela não vaza sozinho). */
export async function listarLicencas(db: Db, agoraMs: number): Promise<LicencaListada[]> {
  const linhas = checar(
    await db
      .from('license_keys')
      .select('id, label, plan_id, days, redeemable_until, created_at, redeemed_at, redeemed_account_id, revoked_at')
      .order('created_at', { ascending: false })
      .limit(LIMITE_LISTA),
  ) as {
    id: string;
    label: string;
    plan_id: string;
    days: number;
    redeemable_until: string;
    created_at: string;
    redeemed_at: string | null;
    redeemed_account_id: string | null;
    revoked_at: string | null;
  }[];
  const ids = [...new Set(linhas.map((l) => l.redeemed_account_id).filter((x): x is string => !!x))];
  const contas = ids.length ? (checar(await db.from('accounts').select('id, name').in('id', ids)) as { id: string; name: string | null }[]) : [];
  const nome = new Map(contas.map((c) => [c.id, c.name]));
  const hoje = diaBrasiliaDe(agoraMs);
  return linhas.map((l) => ({
    id: l.id,
    rotulo: l.label,
    plano: l.plan_id,
    dias: l.days,
    valida_ate: l.redeemable_until,
    status: statusDaLicenca(l, hoje),
    criada_em: l.created_at,
    usada_em: l.redeemed_at,
    revogada_em: l.revoked_at,
    conta: l.redeemed_account_id && nome.has(l.redeemed_account_id) ? { id: l.redeemed_account_id, nome: nome.get(l.redeemed_account_id) ?? null } : null,
  }));
}
