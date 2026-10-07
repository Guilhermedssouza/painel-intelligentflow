// Middleware único das rotas autenticadas.
// O painel manda o access_token do Supabase em "Authorization: Bearer ...".
// Aqui: valida o JWT no Supabase Auth → acha a conta em account_members → guarda em c.var.contaId.
// As rotas leem a conta SÓ daqui (contaDaRequisicao). account_id no corpo ou na query é ignorado.

import type { Context, MiddlewareHandler } from 'hono';
import { contaDoUsuario, type Db } from './db';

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
