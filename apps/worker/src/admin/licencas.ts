// Administração das licenças de acesso e do vencimento das contas (item 4a). Registrada dentro de rotasAdmin, depois do
// middleware que confere platform_admins: nada daqui roda para quem não é administrador.
//   POST /admin/licencas                    gera (a licença só aparece NESTA resposta)
//   GET  /admin/licencas                    lista (sem licença, sem hash)
//   POST /admin/licencas/:id/revogar        revoga (só se não usada)
//   POST /admin/contas/:id/vencimento       ajusta o vencimento à mão: { vencimento: 'AAAA-MM-DD' | null }

import { ajusteCortaBonus, diaBrasiliaDe, PLANOS_SEM_PRAZO, validarAjusteVencimento, validarNovaLicenca } from '@intelligentflow/core';
import type { Hono } from 'hono';
import type { ComConta } from '../conta';
import { checar, UNICO_VIOLADO, type Db, ErroBanco } from '../db';
import { criarLicenca, listarLicencas, revogarLicenca, licencaPorId } from '../licencas/db';
import { hashLicenca, novaLicenca } from '../licencas/hash';
import { log } from '../log';
import type { AdminAuth } from './auth';
import { contaPorId, idsDeAdmins, membrosDaConta, membrosDaPlataforma, registrarLog } from './db';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEM_CHAVE = 'As licenças não estão configuradas no worker (falta LICENSE_HMAC_KEY).';

export function rotasAdminLicencas(app: Hono<ComConta>, deps: { db: Db; admin: () => AdminAuth; chaveLicenca?: string; agora: () => number }): void {
  app.post('/admin/licencas', async (c) => {
    c.header('cache-control', 'no-store');
    if (!deps.chaveLicenca) return c.json({ ok: false, erro: SEM_CHAVE }, 503);
    const v = validarNovaLicenca(await c.req.json().catch(() => null), deps.agora());
    if (!v.ok) return c.json({ ok: false, erro: v.erro }, 400);
    const { plano, dias, validaAte, rotulo, vendidaEm, bonus } = v.valor;

    // 99 bits: colisão não acontece, mas o banco tem hash único e o laço trata o improvável sem repetir licença.
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      const licenca = novaLicenca();
      try {
        const { id } = await criarLicenca(deps.db, { hash: hashLicenca(deps.chaveLicenca, licenca), plano, dias, rotulo, validaAte, vendidaEm, bonus, criadaPor: c.get('userId') });
        // O log guarda o id e os dados comerciais; a licença NÃO entra (nem o hash).
        await registrarLog(deps.db, { ator: c.get('userId'), acao: 'gerar_licenca', contaId: null, usuarioId: null, detalhe: { licenca_id: id, rotulo, plano, dias, valida_ate: validaAte, vendida_em: vendidaEm, bonus } }).catch((e: Error) =>
          log.erro(`[admin] não gravei o log de gerar_licenca: ${e.message}`),
        );
        return c.json({ ok: true, licenca, id, rotulo, plano, dias, valida_ate: validaAte, vendida_em: vendidaEm, bonus });
      } catch (e) {
        if (e instanceof ErroBanco && e.codigo === UNICO_VIOLADO) continue;
        throw e;
      }
    }
    return c.json({ ok: false, erro: 'Não consegui gerar uma licença única. Tente de novo.' }, 500);
  });

  app.get('/admin/licencas', async (c) => {
    c.header('cache-control', 'no-store');
    const lista = await listarLicencas(deps.db, deps.agora());
    // "Quem usou": nome da conta e e-mail do dono dela.
    const comConta = lista.filter((l) => l.conta);
    let emailPorConta = new Map<string, string | null>();
    if (comConta.length) {
      const [membros, usuarios] = await Promise.all([membrosDaPlataforma(deps.db), deps.admin().usuarios()]);
      const email = new Map(usuarios.map((u) => [u.id, u.email]));
      emailPorConta = new Map(
        comConta.map((l) => {
          const doGrupo = membros.filter((m) => m.account_id === l.conta!.id);
          const dono = doGrupo.find((m) => m.role === 'owner') ?? doGrupo[0];
          return [l.conta!.id, dono ? (email.get(dono.user_id) ?? null) : null] as const;
        }),
      );
    }
    return c.json({
      ok: true,
      licencas: lista.map((l) => ({ ...l, conta: l.conta ? { ...l.conta, email: emailPorConta.get(l.conta.id) ?? null } : null })),
    });
  });

  app.post('/admin/licencas/:id/revogar', async (c) => {
    c.header('cache-control', 'no-store');
    const id = c.req.param('id');
    if (!UUID.test(id)) return c.json({ ok: false, erro: 'Licença inválida.' }, 400);
    const lic = await licencaPorId(deps.db, id);
    const r = await revogarLicenca(deps.db, id, new Date(deps.agora()).toISOString());
    if (r === 'nao_existe') return c.json({ ok: false, erro: 'Licença não encontrada.' }, 404);
    if (r === 'usada') return c.json({ ok: false, erro: 'Esta licença já foi usada e não pode ser revogada.' }, 409);
    if (r === 'ja_revogada') return c.json({ ok: false, erro: 'Esta licença já estava revogada.' }, 409);
    await registrarLog(deps.db, { ator: c.get('userId'), acao: 'revogar_licenca', contaId: null, usuarioId: null, detalhe: { licenca_id: id, rotulo: lic?.label ?? null } }).catch((e: Error) =>
      log.erro(`[admin] não gravei o log de revogar_licenca: ${e.message}`),
    );
    return c.json({ ok: true });
  });

  app.post('/admin/contas/:id/vencimento', async (c) => {
    const contaId = c.req.param('id');
    if (!UUID.test(contaId)) return c.json({ ok: false, erro: 'Conta inválida.' }, 400);
    const conta = await contaPorId(deps.db, contaId);
    if (!conta) return c.json({ ok: false, erro: 'Conta não encontrada.' }, 404);
    if (PLANOS_SEM_PRAZO.includes(conta.plan_id)) return c.json({ ok: false, erro: 'Contas Dono e Cortesia não têm prazo.' }, 409);
    const admins = await idsDeAdmins(deps.db);
    if ((await membrosDaConta(deps.db, contaId)).some((m) => admins.has(m.user_id))) {
      return c.json({ ok: false, erro: 'Esta conta é de um administrador. O vencimento dela não é ajustado por aqui.' }, 409);
    }
    const v = validarAjusteVencimento(await c.req.json().catch(() => null), deps.agora());
    if (!v.ok) return c.json({ ok: false, erro: v.erro }, 400);
    // Vencimento antes do último dia de um bônus ativo deixaria o bônus passar do prazo pago.
    const corta = ajusteCortaBonus({ planId: conta.plan_id, paidPlanId: conta.paid_plan_id ?? null, bonusEndsOn: conta.bonus_ends_on ?? null }, v.valor.vencimento, diaBrasiliaDe(deps.agora()));
    if (corta) return c.json({ ok: false, erro: corta }, 409);
    checar(await deps.db.from('accounts').update({ plan_expires_on: v.valor.vencimento }).eq('id', contaId));
    await registrarLog(deps.db, { ator: c.get('userId'), acao: 'ajustar_vencimento', contaId, usuarioId: null, detalhe: { de: conta.plan_expires_on ?? null, para: v.valor.vencimento } }).catch((e: Error) =>
      log.erro(`[admin] não gravei o log de ajustar_vencimento: ${e.message}`),
    );
    return c.json({ ok: true, conta: { id: contaId, vencimento: v.valor.vencimento } });
  });
}
