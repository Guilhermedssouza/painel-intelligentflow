// Middleware único das rotas autenticadas.
// O painel manda o access_token do Supabase em "Authorization: Bearer ...".
// Aqui: valida o JWT no Supabase Auth → acha a conta em account_members → guarda em c.var.contaId.
// As rotas leem a conta SÓ daqui (contaDaRequisicao). account_id no corpo ou na query é ignorado.

import type { Context, MiddlewareHandler } from 'hono';
import { MENSAGEM_ASSINATURA_VENCIDA, MENSAGEM_CONTA_SUSPENSA, podeUsarRecurso, recursoDaRota } from '@intelligentflow/core';
import { lerAssinatura } from './assinatura';
import { contaDoUsuario, type Db } from './db';
import { planoDaConta } from './plano';
import type { NivelAal, ValidarToken } from './sessao';

export type { ValidarToken } from './sessao';

/** `aal`: nível da sessão, lido do MESMO token que o getUser aceitou (ver sessao.ts). */
export type ComConta = { Variables: { contaId: string; userId: string; aal: NivelAal | null } };

/** Única coisa que uma conta com a assinatura bloqueada ainda pode fazer: ver a situação e colar uma licença nova. */
export function rotaLiberadaComAssinaturaVencida(metodo: string, caminho: string): boolean {
  const p = caminho.replace(/\/+$/, '');
  return (metodo === 'GET' && p === '/assinatura') || (metodo === 'POST' && p === '/assinatura/resgatar');
}

export function exigirConta(deps: { db: Db; validarToken: ValidarToken; agora?: () => number }): MiddlewareHandler<ComConta> {
  return async (c, next) => {
    const cabecalho = c.req.header('authorization') ?? '';
    const [tipo, jwt] = cabecalho.split(' ');
    if (tipo?.toLowerCase() !== 'bearer' || !jwt) {
      return c.json({ ok: false, erro: 'Faça login para continuar.' }, 401);
    }
    const sessao = await deps.validarToken(jwt);
    if (!sessao) return c.json({ ok: false, erro: 'Sua sessão expirou. Entre de novo.' }, 401);

    const { userId, aal } = sessao;
    const contaId = await contaDoUsuario(deps.db, userId);
    if (!contaId) return c.json({ ok: false, erro: 'Nenhuma conta vinculada a este usuário.' }, 403);
    // Conta suspensa pela Administração: nenhuma rota do painel funciona (30/10/2026).
    const assinatura = await lerAssinatura(deps.db, contaId, (deps.agora ?? Date.now)());
    if (assinatura.suspensa) return c.json({ ok: false, erro: MENSAGEM_CONTA_SUSPENSA, suspensa: true }, 403);
    // Assinatura vencida há mais de 7 dias (item 4a): o painel inteiro recusa, menos ler a situação e resgatar licença.
    if (assinatura.situacao.estado === 'bloqueada' && !rotaLiberadaComAssinaturaVencida(c.req.method, c.req.path)) {
      return c.json({ ok: false, erro: MENSAGEM_ASSINATURA_VENCIDA, bloqueada: true }, 403);
    }

    c.set('userId', userId);
    c.set('aal', aal);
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
export function exigirRecursoDoPlano(db: Db, agora: () => number = Date.now): MiddlewareHandler<ComConta> {
  return async (c, next) => {
    const recurso = recursoDaRota(c.req.method, c.req.path);
    if (recurso) {
      const pode = podeUsarRecurso(await planoDaConta(db, contaDaRequisicao(c), agora()), recurso);
      if (!pode.ok) return c.json({ ok: false, erro: pode.erro }, 403);
    }
    await next();
  };
}
