// Worker de verdade (rotas) com banco em memória, para conferir no Chromium as telas do item 4a (cadastro por licença,
// faixa de carência, "Assinatura vencida" e a administração de licenças). Não é teste do vitest.
// Uso: ver scripts/conferir-telas-licencas.cjs. O vencimento da conta B muda por POST /__teste/vencimento { venc }.
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import type { AdminAuth } from '../src/admin/auth';
import { authFalso } from './authFalso';
import { A, B, cenario } from './cenario';

const AGORA = Date.parse('2026-11-16T15:00:00-03:00');
const ref = { auth: null as unknown as ReturnType<typeof authFalso> };
const proxy: AdminAuth = {
  criarUsuario: (p) => ref.auth.admin.criarUsuario(p),
  usuarios: () => ref.auth.admin.usuarios(),
  excluirUsuario: (id) => ref.auth.admin.excluirUsuario(id),
};
const t = cenario({}, { agora: () => AGORA, admin: proxy, planoA: 'owner', chaveLicenca: 'chave-so-da-conferencia-de-tela-0123456789', limiteCliquesPorMinuto: 10_000 });
ref.auth = authFalso(t.banco);
t.banco.linhas('platform_admins').push({ user_id: A.user });
t.banco.linhas('plans').push(
  { id: 'premium', name: 'Premium', active: true, max_groups: null, max_marketplaces: null, max_dispatches_day: null, min_interval_min: 15, features: [] },
  { id: 'cortesia', name: 'Cortesia', active: true, max_groups: null, max_marketplaces: null, max_dispatches_day: null, min_interval_min: 15, features: [] },
);
Object.assign(t.banco.linhas('accounts').find((a) => a.id === A.conta)!, { name: 'Guilherme', plan_id: 'owner' });
Object.assign(t.banco.linhas('accounts').find((a) => a.id === B.conta)!, { name: 'Cliente B', plan_id: 'basico', plan_expires_on: '2026-12-01' });

const raiz = new Hono();
raiz.post('/__teste/vencimento', async (c) => {
  const { venc } = (await c.req.json()) as { venc: string | null };
  t.banco.linhas('accounts').find((a) => a.id === B.conta)!.plan_expires_on = venc;
  return c.json({ ok: true });
});
raiz.get('/__teste/usuarios', (c) => c.json(ref.auth.usuarios.map((u) => u.email)));
raiz.all('*', (c) => t.app.fetch(c.req.raw));
serve({ fetch: raiz.fetch, port: 8798, hostname: '127.0.0.1' }, () => console.log('worker de teste (licenças) em 8798'));
