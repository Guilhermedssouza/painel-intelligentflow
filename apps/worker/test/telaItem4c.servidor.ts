// Worker de verdade (rotas) com banco em memória, para conferir no Chromium as telas do item 4c: faixa e aviso do bônus,
// gestão de clientes (alertas, busca, filtros, ficha, histórico) e o botão Reembolsar. Não é teste do vitest.
// Uso: ver scripts/conferir-telas-4c.cjs. POST /__teste/bonus { ate } muda o último dia do bônus da conta B.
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
const tudo = ['transmissao', 'monitoramento', 'links', 'paginas_ponte', 'campanhas'];
for (const p of t.banco.linhas('plans')) p.active = true;
t.banco.linhas('plans').push(
  { id: 'premium', name: 'Premium', active: true, max_groups: null, max_marketplaces: null, max_dispatches_day: null, min_interval_min: 15, features: tudo },
  { id: 'cortesia', name: 'Cortesia', active: true, max_groups: null, max_marketplaces: null, max_dispatches_day: null, min_interval_min: 15, features: tudo },
);
const conta = (id: string) => t.banco.linhas('accounts').find((a) => a.id === id)!;
Object.assign(conta(A.conta), { name: 'Guilherme', plan_id: 'owner' });
Object.assign(conta(B.conta), { name: 'Cliente B', plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: '2026-11-21', bonus_used_at: '2026-10-22T12:00:00Z', plan_expires_on: '2027-01-20' });

// Mais contas para a lista: vencendo, bloqueada, bônus vencido que não voltou e uma com ficha.
function nova(nome: string, extra: Record<string, unknown>, email: string) {
  const id = crypto.randomUUID();
  const user = crypto.randomUUID();
  t.banco.linhas('accounts').push({ id, name: nome, plan_id: 'basico', plan_expires_on: '2027-03-01', created_at: '2026-10-05T12:00:00Z', ...extra });
  t.banco.linhas('account_members').push({ account_id: id, user_id: user, role: 'owner' });
  ref.auth.usuarios.push({ id: user, email, ultimoLogin: '2026-11-14T12:00:00Z' });
  return id;
}
const maria = nova('Loja da Maria', { plan_expires_on: '2026-11-20' }, 'maria@exemplo.com');
nova('Carlos Bloqueado', { plan_expires_on: '2026-10-01' }, 'carlos@exemplo.com');
nova('Bônus Parado', { plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: '2026-11-10', bonus_used_at: '2026-10-01T12:00:00Z' }, 'parado@exemplo.com');
t.banco.linhas('customer_profiles').push({ account_id: maria, full_name: 'Maria Souza', whatsapp: '5524999512371', contact_email: 'maria@contato.com', sale_origin: 'Indicação', notes: 'Cliente desde outubro.' });
t.banco.linhas('dispatch_groups').push({ id: crypto.randomUUID(), account_id: maria }, { id: crypto.randomUUID(), account_id: maria });
t.banco.linhas('dispatches').push({ id: crypto.randomUUID(), account_id: maria, status: 'enviado', created_at: '2026-11-10T12:00:00Z' });
t.banco.linhas('channel_whatsapp').push({ account_id: maria, status: 'conectado' });
t.banco.linhas('admin_log').push({ id: 1, action: 'resgatar_licenca', target_account_id: maria, created_at: '2026-10-05T12:00:00Z', detail: { origem: 'cadastro', plano: 'basico', dias: 150, vencimento: '2026-11-20', rotulo: 'Maria' } });

t.banco.funcoes.admin_uso_por_conta = (args, banco) =>
  banco.linhas('accounts').map((a) => ({
    account_id: a.id,
    grupos: banco.linhas('dispatch_groups').filter((g) => g.account_id === a.id).length,
    disparos: banco.linhas('dispatches').filter((d) => d.account_id === a.id && d.status === 'enviado' && String(d.created_at) >= String(args.p_desde)).length,
    whatsapp_conectado: banco.linhas('channel_whatsapp').some((w) => w.account_id === a.id && w.status === 'conectado'),
  }));

const raiz = new Hono();
raiz.post('/__teste/bonus', async (c) => {
  const { ate } = (await c.req.json()) as { ate: string };
  conta(B.conta).bonus_ends_on = ate;
  return c.json({ ok: true });
});
raiz.get('/__teste/usuarios', (c) => c.json(ref.auth.usuarios.map((u) => u.email)));
raiz.all('*', (c) => t.app.fetch(c.req.raw));
serve({ fetch: raiz.fetch, port: 8799, hostname: '127.0.0.1' }, () => console.log('worker de teste (item 4c) em 8799'));
