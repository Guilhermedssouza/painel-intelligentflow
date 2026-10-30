// Middleware único das rotas autenticadas.
// O painel manda o access_token do Supabase em "Authorization: Bearer ...".
// Aqui: valida o JWT no Supabase Auth → acha a conta em account_members → guarda em c.var.contaId.
// As rotas leem a conta SÓ daqui (contaDaRequisicao). account_id no corpo ou na query é ignorado.

import type { Context, MiddlewareHandler } from 'hono';
import { MENSAGEM_CONTA_SUSPENSA, podeUsarRecurso, recursoDaRota } from '@intelligentflow/core';
import { checar, contaDoUsuario, type Db } from './db';
import { planoDaConta } from './plano';

/** Devolve o id do usuário se o token for uma sessão válida, ou null. */
export type ValidarToken = (jwt: string) => Promise<string | null>;

export type ComConta = { Variables: { contaId: string; userId: string } };

export function exigirConta(deps: { db: Db; validarToken: ValidarToken }): MiddlewareHandler<ComConta> {
  return async (c, next) => {
    const cabecalho = c.req.header('authorization') ?? '';
    const [tipo, jwt] = cabecalho.split(' ');
    if (tipo?.toLowerCase() !== 'bearer' || !jwt) {
      return c.json({ ok: false, erro: 'Faça login para continuar.' }, 401);
    }
    const userId = await deps.validarToken(jwt);
    if (!userId) return c.json({ ok: false, erro: 'Sua sessão expirou. Entre de novo.' }, 401);

    const contaId = await contaDoUsuario(deps.db, userId);
    if (!contaId) return c.json({ ok: false, erro: 'Nenhuma conta vinculada a este usuário.' }, 403);
    // Conta suspensa pela Administração: nenhuma rota do painel funciona (30/10/2026).
    if (await contaSuspensa(deps.db, contaId)) return c.json({ ok: false, erro: MENSAGEM_CONTA_SUSPENSA, suspensa: true }, 403);

    c.set('userId', userId);
    c.set('contaId', contaId);
    await next();
  };
}

export function contaDaRequisicao(c: Context<ComConta>): string {
  const id = c.get('contaId');
  if (!id) throw new Error('rota autenticada sem o middleware exigirConta');
  return id;
}

/** Depois de exigirConta: a rota que usa um recurso de plano só passa se o plano da conta tiver o recurso (403 com o motivo). */
export function exigirRecursoDoPlano(db: Db): MiddlewareHandler<ComConta> {
  return async (c, next) => {
    const recurso = recursoDaRota(c.req.method, c.req.path);
    if (recurso) {
      const pode = podeUsarRecurso(await planoDaConta(db, contaDaRequisicao(c)), recurso);
      if (!pode.ok) return c.json({ ok: false, erro: pode.erro }, 403);
    }
    await next();
  };
}

export async function contaSuspensa(db: Db, contaId: string): Promise<boolean> {
  const r = checar(await db.from('accounts').select('suspended_at').eq('id', contaId).limit(1).maybeSingle()) as { suspended_at?: string | null } | null;
  return !!r?.suspended_at;
}
