// Rotas autenticadas dos Grupos de disparo. A conta vem SEMPRE de contaDaRequisicao(c).
// O navegador só LÊ dispatch_groups (migration 0006); toda gravação passa por aqui, com validação no servidor:
// nome, ≥1 loja conectada, ≥1 destino ativo da própria conta, template não vazio e os limites de cada campo.
//
// POST   /groups                  criar
// POST   /groups/:id              salvar alterações
// POST   /groups/:id/duplicate    duplicar (nasce pausado)
// POST   /groups/:id/active       { active } pausar / ativar
// DELETE /groups/:id              excluir (leva a fila do grupo junto; o histórico fica)

import { validarGrupo, type DadosGrupo, type Marketplace } from '@intelligentflow/core';
import { Hono } from 'hono';
import { contaDaRequisicao, type ComConta } from '../conta';
import { ehUuid } from '../uuid';
import type { Db } from '../db';
import {
  atualizarGrupo,
  criarGrupo,
  destinosAtivosIds,
  excluirGrupo,
  grupoDaConta,
  idsDestinosDoGrupo,
  marketplacesConectados,
  trocarAtivoGrupo,
} from '../dbGrupos';

export interface DepsGrupos {
  db: Db;
  agora: () => number;
}

const MAX_CORPO = 32 * 1024;

export function rotasGrupos(deps: DepsGrupos): Hono<ComConta> {
  const app = new Hono<ComConta>();
  const iso = () => new Date(deps.agora()).toISOString();

  async function validar(contaId: string, corpo: unknown, marketplacesAtuais: readonly Marketplace[] = []) {
    const [conectados, ativos] = await Promise.all([marketplacesConectados(deps.db, contaId), destinosAtivosIds(deps.db, contaId)]);
    return validarGrupo(corpo, { marketplacesConectados: conectados, destinosAtivos: ativos, marketplacesAtuais });
  }

  const lerCorpo = async (req: Request): Promise<unknown> => {
    const texto = await req.text();
    if (texto.length > MAX_CORPO) return null;
    try {
      return JSON.parse(texto);
    } catch {
      return null;
    }
  };

  app.post('/groups', async (c) => {
    const contaId = contaDaRequisicao(c);
    const r = await validar(contaId, await lerCorpo(c.req.raw));
    if (!r.ok) return c.json({ ok: false, erro: r.erros[0], erros: r.erros }, 400);
    const grupo = await criarGrupo(deps.db, contaId, r.dados, r.destinos, iso());
    return c.json({ ok: true, grupo }, 201);
  });

  const naoAchou = (c: { json: (o: unknown, s: 404) => Response }) => c.json({ ok: false, erro: 'Grupo não encontrado.' }, 404);

  app.post('/groups/:id/duplicate', async (c) => {
    const contaId = contaDaRequisicao(c);
    if (!ehUuid(c.req.param('id'))) return naoAchou(c);
    const original = await grupoDaConta(deps.db, contaId, c.req.param('id'));
    if (!original) return c.json({ ok: false, erro: 'Grupo não encontrado.' }, 404);
    const destinos = await idsDestinosDoGrupo(deps.db, contaId, original.id);
    // Cópia pausada e sem passar pela validação de "loja conectada": é uma cópia fiel do que já existe.
    // Fica pausada para não disparar nada antes de o usuário revisar.
    const { id: _id, account_id: _a, created_at: _c, updated_at: _u, ...dados } = original;
    const copia: DadosGrupo = { ...(dados as DadosGrupo), name: `${original.name} (cópia)`.slice(0, 80), active: false };
    const grupo = await criarGrupo(deps.db, contaId, copia, destinos, iso());
    return c.json({ ok: true, grupo }, 201);
  });

  app.post('/groups/:id/active', async (c) => {
    const contaId = contaDaRequisicao(c);
    if (!ehUuid(c.req.param('id'))) return naoAchou(c);
    const corpo = (await lerCorpo(c.req.raw)) as { active?: unknown } | null;
    if (typeof corpo?.active !== 'boolean') return c.json({ ok: false, erro: 'Informe active: true ou false.' }, 400);
    const ok = await trocarAtivoGrupo(deps.db, contaId, c.req.param('id'), corpo.active, iso());
    return ok ? c.json({ ok: true, active: corpo.active }) : c.json({ ok: false, erro: 'Grupo não encontrado.' }, 404);
  });

  app.post('/groups/:id', async (c) => {
    const contaId = contaDaRequisicao(c);
    const id = c.req.param('id');
    if (!ehUuid(id)) return naoAchou(c);
    const atual = await grupoDaConta(deps.db, contaId, id);
    if (!atual) return c.json({ ok: false, erro: 'Grupo não encontrado.' }, 404);
    // Loja já ligada no grupo e depois desconectada continua aceita (só a que está sendo adicionada precisa estar conectada).
    const r = await validar(contaId, await lerCorpo(c.req.raw), atual.marketplaces ?? []);
    if (!r.ok) return c.json({ ok: false, erro: r.erros[0], erros: r.erros }, 400);
    const grupo = await atualizarGrupo(deps.db, contaId, id, r.dados, r.destinos, iso());
    return grupo ? c.json({ ok: true, grupo }) : c.json({ ok: false, erro: 'Grupo não encontrado.' }, 404);
  });

  app.delete('/groups/:id', async (c) => {
    const contaId = contaDaRequisicao(c);
    if (!ehUuid(c.req.param('id'))) return naoAchou(c);
    const ok = await excluirGrupo(deps.db, contaId, c.req.param('id'));
    return ok ? c.json({ ok: true }) : c.json({ ok: false, erro: 'Grupo não encontrado.' }, 404);
  });

  return app;
}
