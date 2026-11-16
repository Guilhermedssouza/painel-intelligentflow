// Banco da administração da plataforma. Cliente com service_role (ignora RLS).
// EXCEÇÃO consciente à regra "toda função filtra por contaId" (ver ../db.ts): aqui o administrador enxerga TODAS as contas.
// Por isso nada daqui é chamado fora de rotas.ts, que só roda depois de ehAdminDaPlataforma().

import { PLANOS_ATRIBUIVEIS, type PlanoAtribuivel, planoSemVencimento } from '@intelligentflow/core';
import { checar, type Db } from '../db';

export async function ehAdminDaPlataforma(db: Db, userId: string): Promise<boolean> {
  const r = await db.from('platform_admins').select('user_id').eq('user_id', userId).maybeSingle();
  return checar(r) != null;
}

export interface ContaAdmin {
  id: string;
  name: string | null;
  plan_id: string;
  created_at: string | null;
  trial_ends_at: string | null;
  plan_expires_on?: string | null;
  suspended_at?: string | null;
  suspended_reason?: string | null;
  paid_plan_id?: string | null;
  bonus_ends_on?: string | null;
  bonus_used_at?: string | null;
}
export interface MembroAdmin {
  account_id: string;
  user_id: string;
  role: string;
}
export interface PlanoAdmin {
  id: string;
  name: string;
}

/** Quantas contas a lista da administração lê (acima disso corta; a rota avisa `truncado`). */
export const LIMITE_CONTAS = 500;

export async function contasDaPlataforma(db: Db): Promise<ContaAdmin[]> {
  const r = await db.from('accounts').select('id,name,plan_id,created_at,trial_ends_at,plan_expires_on,suspended_at,suspended_reason,paid_plan_id,bonus_ends_on,bonus_used_at').order('created_at', { ascending: true }).limit(LIMITE_CONTAS);
  return (checar(r) as ContaAdmin[]) ?? [];
}

export async function membrosDaPlataforma(db: Db): Promise<MembroAdmin[]> {
  const r = await db.from('account_members').select('account_id,user_id,role').limit(LIMITE_CONTAS * 4);
  return (checar(r) as MembroAdmin[]) ?? [];
}

export async function idsDeAdmins(db: Db): Promise<Set<string>> {
  const r = await db.from('platform_admins').select('user_id');
  return new Set(((checar(r) as { user_id: string }[]) ?? []).map((l) => l.user_id));
}

/** Planos que o administrador pode atribuir e que existem (e estão ativos) no banco, na ordem da lista do core. */
export async function planosAtribuiveis(db: Db): Promise<PlanoAdmin[]> {
  const r = await db.from('plans').select('id,name').in('id', [...PLANOS_ATRIBUIVEIS]).eq('active', true);
  const linhas = (checar(r) as PlanoAdmin[]) ?? [];
  return [...linhas].sort((a, b) => PLANOS_ATRIBUIVEIS.indexOf(a.id as PlanoAtribuivel) - PLANOS_ATRIBUIVEIS.indexOf(b.id as PlanoAtribuivel));
}

export async function contaPorId(db: Db, contaId: string): Promise<ContaAdmin | null> {
  const r = await db.from('accounts').select('id,name,plan_id,created_at,trial_ends_at,plan_expires_on,suspended_at,suspended_reason,paid_plan_id,bonus_ends_on,bonus_used_at').eq('id', contaId).maybeSingle();
  return (checar(r) as ContaAdmin | null) ?? null;
}

export async function membrosDaConta(db: Db, contaId: string): Promise<MembroAdmin[]> {
  const r = await db.from('account_members').select('account_id,user_id,role').eq('account_id', contaId);
  return (checar(r) as MembroAdmin[]) ?? [];
}

const SETE_DIAS_MS = 7 * 24 * 3_600_000;

/** Troca o plano. Plano com cobrança/cortesia fica sem "fim de teste"; voltar para o teste dá 7 dias novos. */
export async function trocarPlano(db: Db, contaId: string, plano: PlanoAtribuivel, agoraMs: number): Promise<void> {
  const trialEndsAt = planoSemVencimento(plano) ? null : new Date(agoraMs + SETE_DIAS_MS).toISOString();
  // Cortesia não tem prazo (o banco recusa data nela, migration 0025): trocar para cortesia limpa o vencimento.
  const prazo = plano === 'cortesia' ? { plan_expires_on: null } : {};
  // Trocar o plano ENCERRA o bônus (item 4c): sem deixar `paid_plan_id` velho. `bonus_used_at` fica: o bônus já foi usado.
  checar(await db.from('accounts').update({ plan_id: plano, trial_ends_at: trialEndsAt, paid_plan_id: null, bonus_ends_on: null, ...prazo }).eq('id', contaId));
}

export interface EntradaLog {
  /** Quem fez. Nulo no resgate público de licença (ainda não há usuário logado). */
  ator: string | null;
  acao: 'criar_conta' | 'trocar_plano' | 'suspender_conta' | 'reativar_conta' | 'excluir_conta' | 'gerar_licenca' | 'revogar_licenca' | 'resgatar_licenca' | 'ajustar_vencimento' | 'conceder_bonus' | 'encerrar_bonus' | 'reembolsar_licenca' | 'editar_ficha';
  contaId: string | null;
  usuarioId: string | null;
  detalhe: Record<string, unknown>;
}

/** Nunca coloque senha em `detalhe`. */
export async function registrarLog(db: Db, e: EntradaLog): Promise<void> {
  checar(
    await db.from('admin_log').insert({
      actor_user_id: e.ator,
      action: e.acao,
      target_account_id: e.contaId,
      target_user_id: e.usuarioId,
      detail: e.detalhe,
    }),
  );
}

/** Suspende (com o motivo) ou reativa a conta. */
export async function suspenderConta(db: Db, contaId: string, suspender: boolean, motivo: string | null, agoraIso: string): Promise<void> {
  checar(await db.from('accounts').update(suspender ? { suspended_at: agoraIso, suspended_reason: motivo } : { suspended_at: null, suspended_reason: null }).eq('id', contaId));
}

/** Apaga a conta: o banco apaga em cascata grupos, fila, histórico, credenciais, canais etc. (admin_log fica, sem o vínculo). */
export async function excluirConta(db: Db, contaId: string): Promise<void> {
  checar(await db.from('accounts').delete().eq('id', contaId));
}

/**
 * Nome da instância do WhatsApp da conta na Evolution: o que está em channel_whatsapp (foi com ele que o worker criou a
 * instância) ou, se a conta nunca abriu a tela de WhatsApp, o nome reservado no cadastro. Tem de ser lido ANTES de
 * excluirConta: as duas linhas somem em cascata.
 */
export async function instanciaWhatsappDaConta(db: Db, contaId: string): Promise<string | null> {
  const canal = checar(await db.from('channel_whatsapp').select('instance_name').eq('account_id', contaId).maybeSingle()) as { instance_name?: string | null } | null;
  if (canal?.instance_name) return canal.instance_name;
  const conta = checar(await db.from('accounts').select('whatsapp_instance').eq('id', contaId).maybeSingle()) as { whatsapp_instance?: string | null } | null;
  return conta?.whatsapp_instance || null;
}

/**
 * Concessão manual de bônus: a conta passa para o plano do bônus, guardando o plano pago. Só grava se a conta continua como
 * foi lida (mesmo plano, sem bônus e sem marca de bônus usado): dois cliques ao mesmo tempo dão um só bônus. false = perdeu a corrida.
 */
export async function concederBonus(db: Db, contaId: string, planoPago: string, planoBonus: string, ate: string, agoraMs: number): Promise<boolean> {
  const gravou = checar(
    await db
      .from('accounts')
      .update({ plan_id: planoBonus, paid_plan_id: planoPago, bonus_ends_on: ate, bonus_used_at: new Date(agoraMs).toISOString() })
      .eq('id', contaId)
      .eq('plan_id', planoPago)
      .is('paid_plan_id', null)
      .is('bonus_used_at', null)
      .select('id'),
  ) as unknown[];
  return gravou.length === 1;
}
