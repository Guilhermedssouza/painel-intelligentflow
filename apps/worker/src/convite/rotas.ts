// Rotas do Convite Automático (painel). O painel LÊ a configuração direto do Supabase (RLS: só membro da conta); salvar
// e "Enviar agora" passam por aqui (o navegador não grava em invite_settings: migration 0014).
//
// POST /convite              { active, destination_ids, message, image_url?, interval_seconds?, hours }  → salva
// POST /convite/enviar-agora  envia agora para os grupos salvos (1 por minuto por conta)

import { validarConvite } from '@intelligentflow/core';
import { Hono } from 'hono';
import { contaDaRequisicao, type ComConta } from '../conta';
import { checar } from '../db';
import { LimiteTeste } from '../telegram/teste';
import { COLUNAS_CONVITE, executarConvite, gruposWhatsappAtivos, lerConvite, type DepsConvite, type LinhaConvite } from './servico';

export function rotasConvite(deps: DepsConvite & { limiteEnvio?: LimiteTeste }): Hono<ComConta> {
  const app = new Hono<ComConta>();
  const limite = deps.limiteEnvio ?? new LimiteTeste(60_000);

  app.post('/convite', async (c) => {
    const contaId = contaDaRequisicao(c);
    const corpo = await c.req.json().catch(() => null);
    const grupos = await gruposWhatsappAtivos(deps.db, contaId);
    const v = validarConvite(corpo, { gruposWhatsappAtivos: new Set(grupos.map((g) => g.id)) });
    if (!v.ok) return c.json({ ok: false, erro: v.erros[0], erros: v.erros }, 400);
    const r = await deps.db
      .from('invite_settings')
      .upsert({ account_id: contaId, ...v.dados, updated_at: new Date(deps.agora()).toISOString() }, { onConflict: 'account_id' })
      .select(COLUNAS_CONVITE);
    checar(r);
    return c.json({ ok: true });
  });

  app.post('/convite/enviar-agora', async (c) => {
    const contaId = contaDaRequisicao(c);
    const cfg = await lerConvite(deps.db, contaId);
    if (!cfg || !(cfg.destination_ids ?? []).length) return c.json({ ok: false, erro: 'Salve a configuração com pelo menos um grupo antes de enviar.' }, 400);
    const espera = limite.tentar(contaId, deps.agora());
    if (espera > 0) return c.json({ ok: false, erro: `Aguarde ${Math.ceil(espera / 1000)} s para enviar de novo.` }, 429);
    (deps.segundoPlano ?? ((p) => void p))(executarConvite(deps, cfg as LinhaConvite));
    return c.json({ ok: true });
  });

  return app;
}
