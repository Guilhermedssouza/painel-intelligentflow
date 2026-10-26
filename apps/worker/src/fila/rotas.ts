// Rotas autenticadas da fila (tela Produtos). A conta vem SEMPRE de contaDaRequisicao(c).
// O navegador só LÊ queue_items (migration 0006).
//
// POST   /queue/:id/send    Enviar agora: valida a conta → marca 'enviando' → 202 → processa em segundo plano
// POST   /queue/:id/texto   { texto } editar o texto do item (custom_text; vazio = volta ao template do grupo)
// POST   /queue/:id/aprovar { aprovar: true | false } pendente → aprovado / aprovado → pendente (só esses status)
// POST   /queue/:id/pular   { pular: true | false } tirar da vez (status 'pulado') sem apagar / voltar para a fila
// POST   /queue/:id/ordem  { acao: 'primeiro' | 'subir' | 'descer' } ordem manual da fila do grupo (pendente/aprovado)
// DELETE /queue/:id         remover
// POST   /queue/limpar      { escopo: 'enviados' | 'todos' }
//
// pg-boss fica para a Fase 4: aqui é processamento simples no processo do worker. Um envio manual por vez por conta.

import { ACOES_ORDEM_FILA, separarVariantes, type AcaoOrdemFila } from '@intelligentflow/core';
import { Hono } from 'hono';
import { contaDaRequisicao, type ComConta } from '../conta';
import { ehUuid } from '../uuid';
import {
  atualizarTextoItem,
  enviadosDesde,
  finalizarItem,
  haEnvioEmAndamento,
  itemDaConta,
  ordenarItem,
  aprovarItem,
  pularItem,
  reivindicarItem,
  removerItem,
  removerItens,
} from '../dbFila';
import { destinosDoGrupo, grupoDaConta } from '../dbGrupos';
import { processarEnvio, type DepsEnvio } from '../envio/enviarItem';
import { log } from '../log';
import { inicioDoDiaBrasilia } from '../tempo';

export interface DepsFila extends DepsEnvio {
  /** Onde o processamento em segundo plano é registrado (o teste espera por ele; produção ignora). */
  segundoPlano: (p: Promise<unknown>) => void;
  /** Quem divide o "um envio manual por vez por conta" com as rotas do Disparo manual. Ausente = só esta rota. */
  envios?: EnvioPorConta;
}

/** Contas com envio manual em andamento (um por vez por conta). */
export class EnvioPorConta {
  private ocupadas = new Set<string>();
  reservar(contaId: string): boolean {
    if (this.ocupadas.has(contaId)) return false;
    this.ocupadas.add(contaId);
    return true;
  }
  liberar(contaId: string) {
    this.ocupadas.delete(contaId);
  }
}

const MAX_TEXTO = 6000;

export function rotasFila(deps: DepsFila): Hono<ComConta> {
  const app = new Hono<ComConta>();
  const envios = deps.envios ?? new EnvioPorConta();
  const iso = () => new Date(deps.agora()).toISOString();

  app.post('/queue/:id/send', async (c) => {
    const contaId = contaDaRequisicao(c);
    if (!ehUuid(c.req.param('id'))) return c.json({ ok: false, erro: 'Item não encontrado.' }, 404);
    const item = await itemDaConta(deps.db, contaId, c.req.param('id'));
    if (!item) return c.json({ ok: false, erro: 'Item não encontrado.' }, 404);
    if (item.status === 'enviado') return c.json({ ok: false, erro: 'Esse item já foi enviado.' }, 409);
    if (item.status === 'enviando') return c.json({ ok: false, erro: 'Esse item já está sendo enviado.' }, 409);

    const grupo = await grupoDaConta(deps.db, contaId, item.group_id);
    if (!grupo) return c.json({ ok: false, erro: 'O grupo desse item não existe mais.' }, 404);
    if ((await destinosDoGrupo(deps.db, contaId, grupo.id)).length === 0) {
      return c.json({ ok: false, erro: 'O grupo não tem destinos. Edite o grupo e escolha onde postar.' }, 400);
    }

    // Um envio manual por vez por conta (memória do processo + banco, que cobre o que a memória não vê).
    if (!envios.reservar(contaId)) return c.json({ ok: false, erro: 'Já há um envio em andamento. Espere terminar para enviar outro.' }, 409);
    let seguiu = false;
    try {
      if (await haEnvioEmAndamento(deps.db, contaId)) {
        return c.json({ ok: false, erro: 'Já há um envio em andamento. Espere terminar para enviar outro.' }, 409);
      }
      // Limite do dia: só AVISA (o limite trava a automação, Fase 4).
      const hoje = await enviadosDesde(deps.db, contaId, grupo.id, inicioDoDiaBrasilia(deps.agora()));
      const aviso =
        hoje >= grupo.max_offers_day
          ? `Este grupo já enviou ${hoje} de ${grupo.max_offers_day} ofertas hoje. O envio manual segue mesmo assim; o limite vale para a automação.`
          : undefined;

      if (!(await reivindicarItem(deps.db, contaId, item.id, iso()))) {
        return c.json({ ok: false, erro: 'Esse item mudou de status. Atualize a lista.' }, 409);
      }

      seguiu = true;
      deps.segundoPlano(
        (async () => {
          try {
            await processarEnvio(deps, contaId, item, grupo);
          } catch (e) {
            log.erro(`[envio] falha inesperada: conta=${contaId} item=${item.id}: ${(e as Error).name}: ${(e as Error).message}`);
            await finalizarItem(deps.db, contaId, item.id, { status: 'falhou', erro: 'Erro inesperado no envio. Tente de novo.', agoraIso: iso() }).catch(() => undefined);
          } finally {
            envios.liberar(contaId);
          }
        })(),
      );
      return c.json({ ok: true, status: 'enviando', ...(aviso ? { aviso } : {}) }, 202);
    } finally {
      if (!seguiu) envios.liberar(contaId);
    }
  });

  app.post('/queue/limpar', async (c) => {
    const contaId = contaDaRequisicao(c);
    const b = (await c.req.json().catch(() => ({}))) as { escopo?: unknown };
    if (b.escopo !== 'enviados' && b.escopo !== 'todos') return c.json({ ok: false, erro: 'Escopo inválido.' }, 400);
    const removidos = await removerItens(deps.db, contaId, b.escopo);
    return c.json({ ok: true, removidos });
  });

  app.post('/queue/:id/texto', async (c) => {
    const contaId = contaDaRequisicao(c);
    const b = (await c.req.json().catch(() => ({}))) as { texto?: unknown };
    if (b.texto !== null && typeof b.texto !== 'string') return c.json({ ok: false, erro: 'Texto inválido.' }, 400);
    const texto = typeof b.texto === 'string' ? b.texto.replace(/\r\n?/g, '\n') : null;
    if (texto !== null && texto.trim() !== '') {
      if (texto.length > MAX_TEXTO) return c.json({ ok: false, erro: `O texto é grande demais (máximo ${MAX_TEXTO} caracteres).` }, 400);
      if (separarVariantes(texto).length === 0) return c.json({ ok: false, erro: 'O texto não pode ficar vazio.' }, 400);
    }
    if (!ehUuid(c.req.param('id'))) return c.json({ ok: false, erro: 'Item não encontrado.' }, 404);
    const ok = await atualizarTextoItem(deps.db, contaId, c.req.param('id'), texto && texto.trim() ? texto : null);
    return ok ? c.json({ ok: true }) : c.json({ ok: false, erro: 'Item não encontrado, ou já enviado/em envio.' }, 404);
  });

  app.post('/queue/:id/pular', async (c) => {
    const contaId = contaDaRequisicao(c);
    const b = (await c.req.json().catch(() => ({}))) as { pular?: unknown };
    if (typeof b.pular !== 'boolean') return c.json({ ok: false, erro: 'Pedido inválido.' }, 400);
    if (!ehUuid(c.req.param('id'))) return c.json({ ok: false, erro: 'Item não encontrado.' }, 404);
    const ok = await pularItem(deps.db, contaId, c.req.param('id'), b.pular);
    return ok ? c.json({ ok: true }) : c.json({ ok: false, erro: b.pular ? 'Só dá para pular um item pendente.' : 'Esse item não está pulado.' }, 409);
  });

  app.post('/queue/:id/aprovar', async (c) => {
    const contaId = contaDaRequisicao(c);
    const b = (await c.req.json().catch(() => ({}))) as { aprovar?: unknown };
    if (typeof b.aprovar !== 'boolean') return c.json({ ok: false, erro: 'Pedido inválido.' }, 400);
    if (!ehUuid(c.req.param('id'))) return c.json({ ok: false, erro: 'Item não encontrado.' }, 404);
    const ok = await aprovarItem(deps.db, contaId, c.req.param('id'), b.aprovar);
    return ok ? c.json({ ok: true }) : c.json({ ok: false, erro: b.aprovar ? 'Só dá para aprovar um item pendente.' : 'Esse item não está aprovado.' }, 409);
  });

  app.post('/queue/:id/ordem', async (c) => {
    const contaId = contaDaRequisicao(c);
    const b = (await c.req.json().catch(() => ({}))) as { acao?: unknown };
    if (typeof b.acao !== 'string' || !(ACOES_ORDEM_FILA as readonly string[]).includes(b.acao)) return c.json({ ok: false, erro: 'Ação inválida.' }, 400);
    if (!ehUuid(c.req.param('id'))) return c.json({ ok: false, erro: 'Item não encontrado.' }, 404);
    const r = await ordenarItem(deps.db, contaId, c.req.param('id'), b.acao as AcaoOrdemFila);
    return r === 'ok' ? c.json({ ok: true }) : c.json({ ok: false, erro: 'Item não encontrado, ou já está em envio/enviado/pulado.' }, 404);
  });

  app.delete('/queue/:id', async (c) => {
    const contaId = contaDaRequisicao(c);
    if (!ehUuid(c.req.param('id'))) return c.json({ ok: false, erro: 'Item não encontrado.' }, 404);
    const ok = await removerItem(deps.db, contaId, c.req.param('id'));
    return ok ? c.json({ ok: true }) : c.json({ ok: false, erro: 'Item não encontrado, ou está sendo enviado.' }, 404);
  });

  return app;
}
