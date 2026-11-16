// Montagem comum dos testes de licença (itens 4a e 4c): app com banco em memória, Auth falso e um administrador.
// A conta A é a do administrador (Dono). A conta B é o cliente (plano Básico com vencimento).

import type { AdminAuth, ResultadoCriarUsuario } from '../src/admin/auth';
import { authFalso } from './authFalso';
import { A, B, cenario } from './cenario';

/** 16/11/2026 12:00 em Brasília. */
export const T0 = Date.parse('2026-11-16T15:00:00Z');
export const DIA = 86_400_000;
export type Corpo = Record<string, any>;
export const json = async (r: Response) => (await r.json()) as Corpo;

export function montar(opcoes: { falha?: ResultadoCriarUsuario; semAceiteNoGatilho?: boolean; semConta?: boolean; chave?: string | null; vencimentoB?: string | null } = {}) {
  let agora = T0;
  const ref = { auth: null as unknown as ReturnType<typeof authFalso> };
  const proxy: AdminAuth = {
    criarUsuario: (p) => ref.auth.admin.criarUsuario(p),
    usuarios: () => ref.auth.admin.usuarios(),
    excluirUsuario: (id) => ref.auth.admin.excluirUsuario(id),
  };
  const c = cenario({}, { agora: () => agora, admin: proxy, chaveLicenca: opcoes.chave });
  ref.auth = authFalso(c.banco, opcoes);
  c.banco.linhas('platform_admins').push({ user_id: A.user });
  c.banco.linhas('plans').push(
    { id: 'premium', name: 'Premium', active: true, max_groups: null, max_marketplaces: null, max_dispatches_day: null, min_interval_min: 15, features: ['transmissao', 'monitoramento', 'links', 'paginas_ponte', 'campanhas'] },
    { id: 'cortesia', name: 'Cortesia', active: true, max_groups: null, max_marketplaces: null, max_dispatches_day: null, min_interval_min: 15, features: [] },
  );
  for (const p of c.banco.linhas('plans')) p.active = true; // todos os planos do cenário estão à venda
  // Função SQL da migration 0033 (o SQL de verdade é provado em supabase/tests/04_testes_item4c.sql): por conta, grupos, posts enviados e WhatsApp.
  c.banco.funcoes.admin_uso_por_conta = (args, banco) => {
    const desde = String(args.p_desde);
    return banco.linhas('accounts').map((a) => ({
      account_id: a.id,
      grupos: banco.linhas('dispatch_groups').filter((g) => g.account_id === a.id).length,
      disparos: banco.linhas('dispatches').filter((d) => d.account_id === a.id && d.status === 'enviado' && String(d.created_at) >= desde).length,
      whatsapp_conectado: banco.linhas('channel_whatsapp').some((w) => w.account_id === a.id && w.status === 'conectado'),
    }));
  };
  const contaA = c.banco.linhas('accounts').find((l) => l.id === A.conta)!;
  Object.assign(contaA, { name: 'Guilherme', plan_id: 'owner' });
  const contaB = c.banco.linhas('accounts').find((l) => l.id === B.conta)!;
  Object.assign(contaB, { name: 'Cliente B', plan_id: 'basico', plan_expires_on: opcoes.vencimentoB === undefined ? '2026-12-01' : opcoes.vencimentoB });

  let ip = 0;
  const novoIp = () => `10.1.${Math.floor(++ip / 250)}.${ip % 250}`;
  const gerar = async (extra: Corpo = {}, quem = A) => {
    const r = await c.pedir(quem, 'POST', '/admin/licencas', { plano: 'premium', dias: 30, valida_ate: '2026-12-16', rotulo: 'Maria', ...extra });
    return { r, corpo: await json(r.clone()) as Corpo };
  };
  const cadastrar = (extra: Corpo = {}, ipDoCliente = novoIp()) =>
    c.pedir(null, 'POST', '/licencas/cadastro', { email: `cliente${++ip}@exemplo.com`, senha: 'uma-senha-bem-longa', nome: 'Cliente', aceitouTermos: true, ...extra }, { 'x-real-ip': ipDoCliente });
  const resgatar = (quem: { jwt: string }, licenca: unknown, ipDoCliente = novoIp()) => c.pedir(quem, 'POST', '/assinatura/resgatar', { licenca }, { 'x-real-ip': ipDoCliente });
  const licencas = () => c.banco.linhas('license_keys');
  const contaDe = (id: string) => c.banco.linhas('accounts').find((l) => l.id === id)!;
  return { ...c, auth: ref.auth, gerar, cadastrar, resgatar, licencas, contaDe, avancar: (ms: number) => void (agora += ms), agora: () => agora, novoIp };
}

