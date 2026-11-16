// Banco das licenças (service_role; a tabela license_keys não tem acesso do navegador). Nenhuma função daqui devolve o
// hash nem recebe o texto da licença: o hash entra só nas funções que reivindicam e criam.

import { decidirRenovacao, diaBrasiliaDe, novoVencimento, prazoReembolso, statusDaLicenca, type OrigemPrazo, type PlanoVendavel, type StatusLicenca } from '@intelligentflow/core';
import { checar, type Db } from '../db';

export interface LicencaReivindicada {
  id: string;
  plan_id: PlanoVendavel;
  days: number;
  label: string;
}

export async function criarLicenca(db: Db, p: { hash: string; plano: PlanoVendavel; dias: number; rotulo: string; validaAte: string; vendidaEm: string; criadaPor: string }): Promise<{ id: string }> {
  const r = checar(
    await db
      .from('license_keys')
      .insert({ key_hash: p.hash, plan_id: p.plano, days: p.dias, label: p.rotulo, redeemable_until: p.validaAte, sold_on: p.vendidaEm, created_by: p.criadaPor })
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
 * Plano e dias da licença SEM gastá-la (só leitura, com as mesmas condições da reivindicação). Serve para recusar uma licença
 * de outro plano antes do vencimento sem tocar nela. `null` = inexistente, usada, revogada ou expirada.
 */
export async function lerLicencaDisponivel(db: Db, hash: string, hoje: string): Promise<{ plano: PlanoVendavel; dias: number } | null> {
  const l = checar(
    await db.from('license_keys').select('plan_id, days').eq('key_hash', hash).is('redeemed_at', null).is('revoked_at', null).gte('redeemable_until', hoje).limit(1).maybeSingle(),
  ) as { plan_id: PlanoVendavel; days: number } | null;
  return l ? { plano: l.plan_id, dias: l.days } : null;
}

/** Plano (id e nome) e vencimento da conta, como estão gravados (sem interpretar a data). */
export async function lerPlanoDaConta(db: Db, contaId: string): Promise<{ planId: string | null; nomePlano: string | null; vencimento: string | null } | null> {
  const c = checar(await db.from('accounts').select('plan_id, plan_expires_on').eq('id', contaId).maybeSingle()) as { plan_id?: string | null; plan_expires_on?: string | null } | null;
  if (!c) return null;
  const planId = c.plan_id ?? null;
  // Poucos planos: lê todos e escolhe aqui (o id do plano é texto; mesmo padrão de `situacaoParaTela`).
  const planos = planId ? (checar(await db.from('plans').select('id, name')) as { id: string; name: string | null }[]) : [];
  return { planId, nomePlano: planos.find((p) => p.id === planId)?.name ?? null, vencimento: c.plan_expires_on ?? null };
}

export type ResultadoRenovacao = { tipo: 'ok'; de: string | null; para: string } | { tipo: 'recusada'; erro: string } | { tipo: 'falhou' };

/**
 * Renovação (regra em `decidirRenovacao`, no core): mesmo plano soma os dias; plano diferente só depois do vencimento.
 * A decisão é refeita A CADA leitura, e a gravação só vale se plano e vencimento ainda são os que foram lidos
 * (`plan_id` e `plan_expires_on` iguais aos lidos); senão lê de novo e refaz. Assim duas licenças resgatadas ao mesmo
 * tempo na mesma conta não perdem dias, e uma licença de outro plano não passa por cima de uma renovação que acabou de
 * acontecer. `recusada` = a regra não deixa (quem chama DEVOLVE a licença); `falhou` = não conseguiu depois de várias tentativas.
 */
export async function renovarConta(db: Db, contaId: string, licenca: { plano: PlanoVendavel; dias: number }, agoraMs: number): Promise<ResultadoRenovacao> {
  for (let i = 0; i < TENTATIVAS_RENOVACAO; i++) {
    const conta = await lerPlanoDaConta(db, contaId);
    if (!conta) return { tipo: 'falhou' };
    const decisao = decidirRenovacao(conta, licenca, diaBrasiliaDe(agoraMs));
    if (!decisao.ok) return { tipo: 'recusada', erro: decisao.erro };
    const q = db.from('accounts').update({ plan_id: licenca.plano, plan_expires_on: decisao.vencimento, trial_ends_at: null }).eq('id', contaId);
    const comPlano = conta.planId === null ? q.is('plan_id', null) : q.eq('plan_id', conta.planId);
    const gravou = checar(await (conta.vencimento === null ? comPlano.is('plan_expires_on', null) : comPlano.eq('plan_expires_on', conta.vencimento)).select('id')) as unknown[];
    if (gravou.length === 1) return { tipo: 'ok', de: conta.vencimento, para: decisao.vencimento };
  }
  return { tipo: 'falhou' };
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
  /** Dia da venda; nulo em licença antiga (o prazo de reembolso usa o dia de geração). */
  vendida_em: string | null;
  /** De onde vem a data do prazo de reembolso: a venda ou, na licença antiga, a geração. */
  base_reembolso: OrigemPrazo | null;
  /** Último dia do reembolso por arrependimento (inclusive). */
  reembolso_ate: string | null;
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
      .select('id, label, plan_id, days, redeemable_until, sold_on, created_at, redeemed_at, redeemed_account_id, revoked_at')
      .order('created_at', { ascending: false })
      .limit(LIMITE_LISTA),
  ) as {
    id: string;
    label: string;
    plan_id: string;
    days: number;
    redeemable_until: string;
    sold_on: string | null;
    created_at: string;
    redeemed_at: string | null;
    redeemed_account_id: string | null;
    revoked_at: string | null;
  }[];
  const ids = [...new Set(linhas.map((l) => l.redeemed_account_id).filter((x): x is string => !!x))];
  const contas = ids.length ? (checar(await db.from('accounts').select('id, name').in('id', ids)) as { id: string; name: string | null }[]) : [];
  const nome = new Map(contas.map((c) => [c.id, c.name]));
  const hoje = diaBrasiliaDe(agoraMs);
  return linhas.map((l) => {
    const prazo = prazoReembolso(l, agoraMs);
    return {
    id: l.id,
    rotulo: l.label,
    plano: l.plan_id,
    dias: l.days,
    valida_ate: l.redeemable_until,
    vendida_em: l.sold_on,
    base_reembolso: prazo.origem,
    reembolso_ate: prazo.ate,
    status: statusDaLicenca(l, hoje),
    criada_em: l.created_at,
    usada_em: l.redeemed_at,
    revogada_em: l.revoked_at,
    conta: l.redeemed_account_id && nome.has(l.redeemed_account_id) ? { id: l.redeemed_account_id, nome: nome.get(l.redeemed_account_id) ?? null } : null,
    };
  });
}
