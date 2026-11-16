// Administração da plataforma: só administrador entra; cria conta de outra pessoa; troca plano; nada vaza a senha.
// A conta A é a do administrador (Dono). A conta B é de um usuário comum (também serve de "alvo" e de "atacante").

import { describe, expect, it, vi } from 'vitest';
import type { AdminAuth, ResultadoCriarUsuario } from '../src/admin/auth';
import type { BancoFalso } from './bancoFalso';
import { A, B, cenario, INSTANCIA_A, INSTANCIA_B } from './cenario';
import type { OpcoesEvolutionFalsa } from './evolutionFalsa';

const SENHA = 'senha-secreta-do-amigo-123';
const NOVO = { email: 'amigo@gmail.com', senha: SENHA, nome: 'Amigo', plano: 'cortesia' };

/** Supabase Auth em memória. Imita o gatilho handle_new_user: criar usuário cria a conta no plano de teste. */
function authFalso(banco: BancoFalso, opcoes: { falha?: ResultadoCriarUsuario; semConta?: boolean; falhaExcluir?: boolean } = {}) {
  const usuarios = [
    { id: A.user, email: 'dono@exemplo.com', ultimoLogin: '2026-10-28T10:00:00Z' },
    { id: B.user, email: 'b@exemplo.com', ultimoLogin: null },
  ];
  const chamadas: { email: string; senha: string; nome: string }[] = [];
  const excluidos: string[] = [];
  const admin: AdminAuth = {
    async criarUsuario(p) {
      chamadas.push(p);
      if (opcoes.falha) return opcoes.falha;
      if (usuarios.some((u) => u.email === p.email)) return { ok: false, codigo: 'ja_existe' };
      const id = `0c000000-0000-4000-a000-00000000000${usuarios.length + 1}`;
      usuarios.push({ id, email: p.email, ultimoLogin: null });
      if (!opcoes.semConta) {
        const conta = `cccccccc-0000-4000-a000-00000000000${usuarios.length}`;
        banco.linhas('accounts').push({ id: conta, name: p.nome, plan_id: 'trial', trial_ends_at: '2026-11-04T00:00:00Z', created_at: '2026-10-28T12:00:00Z' });
        banco.linhas('account_members').push({ account_id: conta, user_id: id, role: 'owner' });
      }
      return { ok: true, id };
    },
    async usuarios() {
      return usuarios;
    },
    async excluirUsuario(id) {
      excluidos.push(id);
      const i = usuarios.findIndex((u) => u.id === id);
      if (i >= 0) usuarios.splice(i, 1);
      return !opcoes.falhaExcluir;
    },
  };
  return { admin, chamadas, usuarios, excluidos };
}

function montar(opcoes: { falha?: ResultadoCriarUsuario; semConta?: boolean; semAdmin?: boolean; falhaExcluir?: boolean; evolution?: OpcoesEvolutionFalsa; semEvolution?: boolean } = {}) {
  const banco0 = { ref: null as unknown as BancoFalso };
  // O auth falso precisa do banco do cenário; criamos o cenário com um proxy e ligamos depois.
  const proxy: AdminAuth = {
    criarUsuario: (p) => auth.admin.criarUsuario(p),
    usuarios: () => auth.admin.usuarios(),
    excluirUsuario: (id) => auth.admin.excluirUsuario(id),
  };
  const c = cenario({}, { admin: opcoes.semAdmin ? undefined : proxy, evolution: opcoes.evolution, semEvolution: opcoes.semEvolution });
  banco0.ref = c.banco;
  const auth = authFalso(c.banco, opcoes);
  c.banco.linhas('platform_admins').push({ user_id: A.user });
  c.banco.linhas('plans').push(
    { id: 'trial', name: 'Teste Gratuito', active: true },
    { id: 'basico', name: 'Básico', active: true },
    { id: 'profissional', name: 'Profissional', active: true },
    { id: 'premium', name: 'Premium', active: true },
    { id: 'cortesia', name: 'Cortesia', active: true },
    { id: 'owner', name: 'Dono', active: true },
  );
  const contaA = c.banco.linhas('accounts').find((l) => l.id === A.conta)!;
  Object.assign(contaA, { name: 'Guilherme', plan_id: 'owner', created_at: '2026-10-01T00:00:00Z', trial_ends_at: null });
  const contaB = c.banco.linhas('accounts').find((l) => l.id === B.conta)!;
  Object.assign(contaB, { name: 'Usuário B', plan_id: 'trial', created_at: '2026-10-10T00:00:00Z', trial_ends_at: '2026-10-17T00:00:00Z' });
  return { ...c, auth };
}

const contaDe = (c: ReturnType<typeof montar>, id: string) => c.banco.linhas('accounts').find((l) => l.id === id)!;

describe('acesso: só administrador da plataforma', () => {
  it('sem login → 401', async () => {
    const c = montar();
    expect((await c.pedir(null, 'GET', '/admin/contas')).status).toBe(401);
    expect((await c.pedir(null, 'POST', '/admin/contas', NOVO)).status).toBe(401);
  });

  it('usuário comum (B) leva 403 em TODAS as rotas e nada muda', async () => {
    const c = montar();
    const antes = JSON.stringify(c.banco.tabelas);
    const r1 = await c.pedir(B, 'GET', '/admin/contas');
    const r2 = await c.pedir(B, 'POST', '/admin/contas', NOVO);
    const r3 = await c.pedir(B, 'POST', `/admin/contas/${B.conta}/plano`, { plano: 'cortesia' });
    for (const r of [r1, r2, r3]) expect(r.status).toBe(403);
    expect(c.auth.chamadas).toHaveLength(0);
    expect(JSON.stringify(c.banco.tabelas)).toBe(antes);
    expect(contaDe(c, B.conta).plan_id).toBe('trial');
  });

  it('B não se promove mandando o próprio id de conta', async () => {
    const c = montar();
    const r = await c.pedir(B, 'POST', `/admin/contas/${B.conta}/plano`, { plano: 'premium', account_id: A.conta });
    expect(r.status).toBe(403);
    expect(contaDe(c, B.conta).plan_id).toBe('trial');
  });

  it('JWT de usuário comum com cabeçalho de admin forjado continua 403', async () => {
    const c = montar();
    const r = await c.pedir(B, 'GET', '/admin/contas', undefined, { 'x-admin': '1', 'x-user-id': A.user });
    expect(r.status).toBe(403);
  });

  it('administrador entra (200)', async () => {
    const c = montar();
    expect((await c.pedir(A, 'GET', '/admin/contas')).status).toBe(200);
  });

  it('sem Supabase Auth configurado → 503 (e só depois de conferir que é admin)', async () => {
    const c = montar({ semAdmin: true });
    expect((await c.pedir(A, 'GET', '/admin/contas')).status).toBe(503);
    expect((await c.pedir(B, 'GET', '/admin/contas')).status).toBe(403);
  });
});

describe('GET /admin/contas', () => {
  it('lista as contas com e-mail, plano, último login e marca o administrador', async () => {
    const c = montar();
    const j = (await (await c.pedir(A, 'GET', '/admin/contas')).json()) as {
      contas: { id: string; email: string; plano: string; plano_nome: string; administrador: boolean; ultimo_login: string | null }[];
      planos: { id: string; name: string }[];
    };
    expect(j.contas.map((x) => x.id)).toEqual([A.conta, B.conta]);
    expect(j.contas[0]).toMatchObject({ email: 'dono@exemplo.com', plano: 'owner', plano_nome: 'Dono', administrador: true });
    expect(j.contas[1]).toMatchObject({ email: 'b@exemplo.com', plano: 'trial', administrador: false, ultimo_login: null });
  });

  it('só oferece planos atribuíveis: nunca o Dono', async () => {
    const c = montar();
    const j = (await (await c.pedir(A, 'GET', '/admin/contas')).json()) as { planos: { id: string }[] };
    expect(j.planos.map((p) => p.id)).toEqual(['trial', 'basico', 'profissional', 'premium', 'cortesia']);
  });

  it('plano desativado no banco some da lista', async () => {
    const c = montar();
    c.banco.linhas('plans').find((p) => p.id === 'premium')!.active = false;
    const j = (await (await c.pedir(A, 'GET', '/admin/contas')).json()) as { planos: { id: string }[] };
    expect(j.planos.map((p) => p.id)).not.toContain('premium');
  });

  it('não devolve campos sensíveis', async () => {
    const c = montar();
    const texto = await (await c.pedir(A, 'GET', '/admin/contas')).text();
    expect(texto).not.toMatch(/token|segredo|secret|ciphertext|whatsapp_instance|password|senha/i);
  });
});

describe('POST /admin/contas (criar conta)', () => {
  it('cria o usuário, aplica Cortesia, tira o fim de teste e registra no log', async () => {
    const c = montar();
    const r = await c.pedir(A, 'POST', '/admin/contas', NOVO);
    expect(r.status).toBe(200);
    const j = (await r.json()) as { ok: boolean; conta: { id: string; email: string; plano: string } };
    expect(j.conta).toMatchObject({ email: 'amigo@gmail.com', plano: 'cortesia' });
    const conta = contaDe(c, j.conta.id);
    expect(conta).toMatchObject({ plan_id: 'cortesia', trial_ends_at: null, name: 'Amigo' });
    expect(c.auth.chamadas).toEqual([{ email: 'amigo@gmail.com', senha: SENHA, nome: 'Amigo' }]);
    const log = c.banco.linhas('admin_log');
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ actor_user_id: A.user, action: 'criar_conta', target_account_id: j.conta.id });
  });

  it('a senha não aparece na resposta, no log nem no console', async () => {
    const c = montar();
    const espiaoLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const espiaoErro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await c.pedir(A, 'POST', '/admin/contas', NOVO);
    const texto = await r.text();
    const saidaConsole = JSON.stringify([...espiaoLog.mock.calls, ...espiaoErro.mock.calls]);
    espiaoLog.mockRestore();
    espiaoErro.mockRestore();
    expect(texto).not.toContain(SENHA);
    expect(JSON.stringify(c.banco.linhas('admin_log'))).not.toContain(SENHA);
    expect(saidaConsole).not.toContain(SENHA);
  });

  it('a nova conta aparece na lista e não é "administrador"', async () => {
    const c = montar();
    await c.pedir(A, 'POST', '/admin/contas', NOVO);
    const j = (await (await c.pedir(A, 'GET', '/admin/contas')).json()) as { contas: { email: string; plano: string; administrador: boolean }[] };
    const nova = j.contas.find((x) => x.email === 'amigo@gmail.com')!;
    expect(nova).toMatchObject({ plano: 'cortesia', administrador: false });
  });

  it('plano teste mantém o fim de teste de 7 dias e não vira cortesia', async () => {
    const c = montar();
    const agora = Date.parse('2026-10-28T12:00:00Z');
    const r = await c.pedir(A, 'POST', '/admin/contas', { ...NOVO, plano: 'trial' });
    const j = (await r.json()) as { conta: { id: string } };
    expect(contaDe(c, j.conta.id).plan_id).toBe('trial');
    expect(typeof contaDe(c, j.conta.id).trial_ends_at).toBe('string');
    expect(Date.parse(String(contaDe(c, j.conta.id).trial_ends_at))).toBeGreaterThan(agora - 1);
  });

  it('não deixa atribuir o plano Dono', async () => {
    const c = montar();
    const r = await c.pedir(A, 'POST', '/admin/contas', { ...NOVO, plano: 'owner' });
    expect(r.status).toBe(400);
    expect(c.auth.chamadas).toHaveLength(0);
  });

  it('recusa plano que não está ativo no banco, sem criar usuário', async () => {
    const c = montar();
    c.banco.linhas('plans').find((p) => p.id === 'cortesia')!.active = false;
    const r = await c.pedir(A, 'POST', '/admin/contas', NOVO);
    expect(r.status).toBe(400);
    expect(c.auth.chamadas).toHaveLength(0);
  });

  it.each([
    [{ ...NOVO, email: 'sem-arroba' }, /e-mail/i],
    [{ ...NOVO, senha: 'curta' }, /senha/i],
    [{ ...NOVO, plano: 'ouro' }, /plano/i],
    [{ ...NOVO, nome: 'x'.repeat(100) }, /nome/i],
  ])('corpo inválido %#: 400 sem criar usuário', async (corpo, msg) => {
    const c = montar();
    const r = await c.pedir(A, 'POST', '/admin/contas', corpo);
    expect(r.status).toBe(400);
    expect(((await r.json()) as { erro: string }).erro).toMatch(msg);
    expect(c.auth.chamadas).toHaveLength(0);
  });

  it('corpo que não é JSON → 400', async () => {
    const c = montar();
    const r = await c.app.request('/admin/contas', { method: 'POST', headers: { authorization: `Bearer ${A.jwt}`, 'content-type': 'application/json' }, body: '{quebrado' });
    expect(r.status).toBe(400);
  });

  it('e-mail repetido → 409, sem mexer nas contas', async () => {
    const c = montar();
    const antes = c.banco.linhas('accounts').length;
    const r = await c.pedir(A, 'POST', '/admin/contas', { ...NOVO, email: 'b@exemplo.com' });
    expect(r.status).toBe(409);
    expect(c.banco.linhas('accounts')).toHaveLength(antes);
    expect(c.banco.linhas('admin_log')).toHaveLength(0);
  });

  it('e-mail com maiúsculas e espaços é normalizado (acha o repetido)', async () => {
    const c = montar();
    const r = await c.pedir(A, 'POST', '/admin/contas', { ...NOVO, email: '  B@Exemplo.com ' });
    expect(r.status).toBe(409);
  });

  it('Supabase recusa por senha fraca → 400 com mensagem em português', async () => {
    const c = montar({ falha: { ok: false, codigo: 'senha_fraca' } });
    const r = await c.pedir(A, 'POST', '/admin/contas', NOVO);
    expect(r.status).toBe(400);
    expect(((await r.json()) as { erro: string }).erro).toMatch(/fraca/i);
  });

  it('Supabase fora do ar → 502', async () => {
    const c = montar({ falha: { ok: false, codigo: 'indisponivel' } });
    expect((await c.pedir(A, 'POST', '/admin/contas', NOVO)).status).toBe(502);
  });

  it('usuário criado mas sem conta (gatilho falhou) → 500 explicando, e registra o problema', async () => {
    const c = montar({ semConta: true });
    const espiao = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await c.pedir(A, 'POST', '/admin/contas', NOVO);
    espiao.mockRestore();
    expect(r.status).toBe(500);
    expect(((await r.json()) as { erro: string }).erro).toMatch(/conta dele não foi encontrada/i);
    expect(c.banco.linhas('admin_log')[0]?.detail).toMatchObject({ problema: 'conta_nao_encontrada' });
  });
});

describe('POST /admin/contas/:id/plano (trocar plano)', () => {
  it('troca o plano da conta B, tira o fim de teste e registra o antes e o depois', async () => {
    const c = montar();
    const r = await c.pedir(A, 'POST', `/admin/contas/${B.conta}/plano`, { plano: 'cortesia' });
    expect(r.status).toBe(200);
    expect(contaDe(c, B.conta)).toMatchObject({ plan_id: 'cortesia', trial_ends_at: null });
    expect(c.banco.linhas('admin_log')[0]).toMatchObject({ action: 'trocar_plano', target_account_id: B.conta, detail: { de: 'trial', para: 'cortesia' } });
    expect(contaDe(c, A.conta).plan_id).toBe('owner');
  });

  it('voltar para o teste dá 7 dias novos a partir de agora', async () => {
    const agora = Date.parse('2026-10-28T12:00:00Z');
    const c = montar();
    c.banco.linhas('accounts').find((l) => l.id === B.conta)!.plan_id = 'cortesia';
    // relógio fixo: reconstruímos o cenário com `agora`
    const d = cenario({}, { agora: () => agora, admin: { criarUsuario: async () => ({ ok: false, codigo: 'indisponivel' }), usuarios: async () => [], excluirUsuario: async () => true } });
    d.banco.linhas('platform_admins').push({ user_id: A.user });
    d.banco.linhas('plans').push({ id: 'trial', name: 'Teste', active: true });
    d.banco.linhas('accounts').find((l) => l.id === B.conta)!.plan_id = 'cortesia';
    const r = await d.pedir(A, 'POST', `/admin/contas/${B.conta}/plano`, { plano: 'trial' });
    expect(r.status).toBe(200);
    expect(d.banco.linhas('accounts').find((l) => l.id === B.conta)!.trial_ends_at).toBe('2026-11-04T12:00:00.000Z');
  });

  it('não troca a conta do próprio administrador (409)', async () => {
    const c = montar();
    const r = await c.pedir(A, 'POST', `/admin/contas/${A.conta}/plano`, { plano: 'trial' });
    expect(r.status).toBe(409);
    expect(contaDe(c, A.conta).plan_id).toBe('owner');
  });

  it('plano Dono, desconhecido ou ausente → 400', async () => {
    const c = montar();
    for (const corpo of [{ plano: 'owner' }, { plano: 'ouro' }, {}, { plano: 7 }]) {
      expect((await c.pedir(A, 'POST', `/admin/contas/${B.conta}/plano`, corpo)).status).toBe(400);
    }
    expect(contaDe(c, B.conta).plan_id).toBe('trial');
  });

  it('id que não é uuid → 400; uuid inexistente → 404', async () => {
    const c = montar();
    expect((await c.pedir(A, 'POST', '/admin/contas/nao-e-uuid/plano', { plano: 'cortesia' })).status).toBe(400);
    expect((await c.pedir(A, 'POST', '/admin/contas/eeeeeeee-0000-4000-a000-000000000009/plano', { plano: 'cortesia' })).status).toBe(404);
  });

  it('falha ao gravar o log não desfaz a troca (e é avisada no console)', async () => {
    const c = montar();
    const original = c.banco.from.bind(c.banco);
    c.banco.from = (tabela: string) => {
      if (tabela === 'admin_log') throw new Error('log fora do ar');
      return original(tabela);
    };
    const espiao = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await c.pedir(A, 'POST', `/admin/contas/${B.conta}/plano`, { plano: 'premium' });
    expect(r.status).toBe(200);
    expect(espiao).toHaveBeenCalled();
    espiao.mockRestore();
    expect(contaDe(c, B.conta).plan_id).toBe('premium');
  });
});

describe('suspender e reativar conta', () => {
  it('administrador suspende a conta B: B leva 403 "suspensa" em qualquer rota; reativar devolve o acesso; fica no admin_log', async () => {
    const c = montar();
    expect((await c.pedir(B, 'GET', '/links')).status).toBe(200);
    const r = await c.pedir(A, 'POST', `/admin/contas/${B.conta}/suspensao`, { suspender: true, motivo: 'falta de pagamento' });
    expect(r.status).toBe(200);
    expect(contaDe(c, B.conta).suspended_at).toBeTruthy();
    expect(contaDe(c, B.conta).suspended_reason).toBe('falta de pagamento');
    const bloqueado = await c.pedir(B, 'GET', '/links');
    expect(bloqueado.status).toBe(403);
    expect(((await bloqueado.json()) as { erro: string }).erro).toBe('Esta conta está suspensa. Fale com o suporte para reativar.');
    const lista = (await (await c.pedir(A, 'GET', '/admin/contas')).json()) as { contas: { id: string; suspensa: boolean }[] };
    expect(lista.contas.find((x) => x.id === B.conta)!.suspensa).toBe(true);
    expect((await c.pedir(A, 'POST', `/admin/contas/${B.conta}/suspensao`, { suspender: false })).status).toBe(200);
    expect((await c.pedir(B, 'GET', '/links')).status).toBe(200);
    expect(c.banco.linhas('admin_log').map((l) => l.action)).toEqual(['suspender_conta', 'reativar_conta']);
  });

  it('automação de conta suspensa não roda', async () => {
    const c = montar();
    contaDe(c, B.conta).suspended_at = '2026-10-30T12:00:00Z';
    const id = crypto.randomUUID();
    c.banco.linhas('automations').push({ id, account_id: B.conta, kind: 'grupo', dispatch_enabled: true, interval_min: 180, window_start: '08:00', window_end: '22:00' });
    const r = await c.automacoes.rodar(B.conta, id, 'agenda', Date.now());
    expect(r).toEqual({ iniciada: false, motivo: 'A conta está suspensa.' });
    expect(c.banco.linhas('automation_runs')).toHaveLength(0);
  });

  it('conta de administrador não é suspensa nem excluída; usuário comum não suspende ninguém', async () => {
    const c = montar();
    expect((await c.pedir(A, 'POST', `/admin/contas/${A.conta}/suspensao`, { suspender: true })).status).toBe(409);
    expect((await c.pedir(A, 'POST', `/admin/contas/${A.conta}/excluir`, { confirmacao: 'dono@exemplo.com' })).status).toBe(409);
    expect((await c.pedir(B, 'POST', `/admin/contas/${A.conta}/suspensao`, { suspender: true })).status).toBe(403);
    expect(contaDe(c, A.conta).suspended_at ?? null).toBeNull();
  });

  it('corpo inválido e conta inexistente', async () => {
    const c = montar();
    expect((await c.pedir(A, 'POST', `/admin/contas/${B.conta}/suspensao`, { suspender: 'sim' })).status).toBe(400);
    expect((await c.pedir(A, 'POST', '/admin/contas/nao-e-uuid/suspensao', { suspender: true })).status).toBe(400);
    expect((await c.pedir(A, 'POST', '/admin/contas/00000000-0000-4000-a000-0000000000ff/suspensao', { suspender: true })).status).toBe(404);
  });
});

describe('excluir conta', () => {
  it('sem digitar o e-mail certo não exclui nada', async () => {
    const c = montar();
    for (const confirmacao of [undefined, '', 'b@exemplo.co', 'Usuário B']) {
      expect((await c.pedir(A, 'POST', `/admin/contas/${B.conta}/excluir`, { confirmacao })).status).toBe(400);
    }
    expect(contaDe(c, B.conta)).toBeTruthy();
    expect(c.auth.excluidos).toHaveLength(0);
  });

  it('com o e-mail da conta: apaga a conta e o login, registra no admin_log', async () => {
    const c = montar();
    const r = await c.pedir(A, 'POST', `/admin/contas/${B.conta}/excluir`, { confirmacao: ' B@Exemplo.com ' });
    expect(r.status).toBe(200);
    expect(c.banco.linhas('accounts').some((l) => l.id === B.conta)).toBe(false);
    expect(c.auth.excluidos).toEqual([B.user]);
    const log = c.banco.linhas('admin_log').find((l) => l.action === 'excluir_conta')!;
    expect(log.detail).toMatchObject({ conta: B.conta, email: 'b@exemplo.com', logins_apagados: 1 });
  });

  it('login que também é membro de outra conta não é apagado', async () => {
    const c = montar();
    c.banco.linhas('account_members').push({ account_id: A.conta, user_id: B.user, role: 'member' });
    // B agora é membro da conta do administrador: a conta B passa a ser protegida
    expect((await c.pedir(A, 'POST', `/admin/contas/${B.conta}/excluir`, { confirmacao: 'b@exemplo.com' })).status).toBe(200);
    expect(c.auth.excluidos).toEqual([]);
  });

  it('se o Supabase não apagar o login, a conta some e a tela avisa o que fazer', async () => {
    const c = montar({ falhaExcluir: true });
    const r = await c.pedir(A, 'POST', `/admin/contas/${B.conta}/excluir`, { confirmacao: 'b@exemplo.com' });
    expect(r.status).toBe(200);
    expect(((await r.json()) as { aviso?: string }).aviso).toContain('Authentication → Users');
  });
});

// Item 2b (16/11/2026): a instância do WhatsApp da conta sai da Evolution junto com a conta.
describe('excluir conta: instância do WhatsApp na Evolution', () => {
  const excluirB = async (c: ReturnType<typeof montar>, confirmacao = 'b@exemplo.com') => c.pedir(A, 'POST', `/admin/contas/${B.conta}/excluir`, { confirmacao });
  const logExclusao = (c: ReturnType<typeof montar>) => c.banco.linhas('admin_log').find((l) => l.action === 'excluir_conta')!.detail as { whatsapp: { instancia: string | null; resultado: string; erro?: string } };
  const apagadas = (c: ReturnType<typeof montar>) => c.evo.chamadas.filter((x) => x.metodo === 'DELETE' && x.caminho.startsWith('/instance/delete/')).map((x) => decodeURIComponent(x.caminho.split('/')[3]!));
  const semConsole = async <T>(f: () => Promise<T>) => {
    const espia = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      return { valor: await f(), erros: espia.mock.calls.map((a) => a.join(' ')).join('\n') };
    } finally {
      espia.mockRestore();
    }
  };

  it('B1: faz logout e apaga a instância DA conta, antes de apagar a conta; a de outra conta fica', async () => {
    const c = montar();
    c.evo.criar(INSTANCIA_A, 'open');
    c.evo.criar(INSTANCIA_B, 'open');
    // Em que momento a conta some do banco? Tem de ser depois do DELETE na Evolution (depois, o nome da instância já foi em cascata).
    let apagadasQuandoAContaSumiu = -1;
    const original = c.banco.from.bind(c.banco);
    c.banco.from = ((tabela: string) => {
      const q = original(tabela);
      if (tabela === 'accounts') {
        const apagar = q.delete.bind(q);
        q.delete = () => {
          apagadasQuandoAContaSumiu = apagadas(c).length;
          return apagar();
        };
      }
      return q;
    }) as typeof c.banco.from;

    const r = await excluirB(c);
    expect(r.status).toBe(200);
    expect(((await r.json()) as { aviso?: string }).aviso).toBeUndefined();
    expect(apagadas(c)).toEqual([INSTANCIA_B]);
    expect(apagadasQuandoAContaSumiu).toBe(1);
    expect(c.evo.chamadas.some((x) => x.metodo === 'DELETE' && x.caminho === `/instance/logout/${INSTANCIA_B}`)).toBe(true);
    expect(c.evo.instancias.has(INSTANCIA_B)).toBe(false);
    expect(c.evo.instancias.has(INSTANCIA_A)).toBe(true);
    expect(c.evo.nomesUsados().every((n) => n === INSTANCIA_B)).toBe(true);
    expect(c.banco.linhas('accounts').some((l) => l.id === B.conta)).toBe(false);
    expect(logExclusao(c).whatsapp).toEqual({ instancia: INSTANCIA_B, resultado: 'apagada' });
  });

  it('B1: usa o nome gravado em channel_whatsapp quando existe (é o que o worker criou na Evolution)', async () => {
    const c = montar();
    c.banco.linhas('channel_whatsapp').push({ account_id: B.conta, instance_name: 'if-nome-real-b', status: 'conectado' });
    c.evo.criar('if-nome-real-b', 'open');
    c.evo.criar(INSTANCIA_B);
    expect((await excluirB(c)).status).toBe(200);
    expect(apagadas(c)).toEqual(['if-nome-real-b']);
    expect(logExclusao(c).whatsapp).toEqual({ instancia: 'if-nome-real-b', resultado: 'apagada' });
  });

  it('B2: instância que nunca existiu na Evolution (404) → "nao_existia", sem aviso', async () => {
    const c = montar();
    const r = await excluirB(c);
    expect(r.status).toBe(200);
    expect(((await r.json()) as { aviso?: string }).aviso).toBeUndefined();
    expect(logExclusao(c).whatsapp).toEqual({ instancia: INSTANCIA_B, resultado: 'nao_existia' });
  });

  it('B3: Evolution falha → a conta é excluída, o erro fica no admin_log, no console e no aviso (com o nome da instância)', async () => {
    const c = montar({ evolution: { falhas: { 'DELETE /instance/delete': 500, 'DELETE /instance/logout': 500 } } });
    c.evo.criar(INSTANCIA_B, 'open');
    const { valor: r, erros } = await semConsole(() => excluirB(c));
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as { ok: boolean; aviso?: string };
    expect(corpo.ok).toBe(true);
    expect(corpo.aviso).toContain(INSTANCIA_B);
    expect(corpo.aviso).toContain('NÃO foi apagada');
    expect(c.banco.linhas('accounts').some((l) => l.id === B.conta)).toBe(false);
    expect(c.auth.excluidos).toEqual([B.user]);
    expect(c.evo.instancias.has(INSTANCIA_B)).toBe(true);
    const w = logExclusao(c).whatsapp;
    expect(w).toMatchObject({ instancia: INSTANCIA_B, resultado: 'falhou' });
    expect(w.erro).toContain('500');
    expect(erros).toContain(INSTANCIA_B);
    // Nada de chave da Evolution no registro nem no aviso.
    expect(JSON.stringify([w, corpo, erros])).not.toContain('chave-global-de-teste');
  });

  it('B3: falhou na Evolution E o admin_log não gravou → o aviso diz as duas coisas (o erro não some)', async () => {
    const c = montar({ evolution: { falhas: { 'DELETE /instance/delete': 500 } } });
    c.evo.criar(INSTANCIA_B);
    const original = c.banco.from.bind(c.banco);
    c.banco.from = ((tabela: string) => (tabela === 'admin_log' ? { insert: () => Promise.resolve({ data: null, error: { message: 'log fora do ar' } }) } : original(tabela))) as typeof c.banco.from;
    const { valor: r, erros } = await semConsole(() => excluirB(c));
    const corpo = (await r.json()) as { aviso?: string };
    expect(r.status).toBe(200);
    expect(corpo.aviso).toContain(INSTANCIA_B);
    expect(corpo.aviso).toContain('admin_log');
    expect(erros).toContain('não gravei o log de exclusão');
  });

  it('B4: worker sem Evolution configurada → "sem_evolution", com aviso', async () => {
    const c = montar({ semEvolution: true });
    const r = await excluirB(c);
    expect(r.status).toBe(200);
    expect(((await r.json()) as { aviso?: string }).aviso).toContain(INSTANCIA_B);
    expect(logExclusao(c).whatsapp).toEqual({ instancia: INSTANCIA_B, resultado: 'sem_evolution' });
    expect(c.banco.linhas('accounts').some((l) => l.id === B.conta)).toBe(false);
  });

  it('conta sem nome de instância → "sem_instancia", sem chamar a Evolution', async () => {
    const c = montar();
    contaDe(c, B.conta).whatsapp_instance = null;
    expect((await excluirB(c)).status).toBe(200);
    expect(c.evo.chamadas).toHaveLength(0);
    expect(logExclusao(c).whatsapp).toEqual({ instancia: null, resultado: 'sem_instancia' });
  });

  it('B5: recusa (e-mail errado, conta de administrador, usuário comum) não toca na Evolution', async () => {
    const c = montar();
    c.evo.criar(INSTANCIA_A, 'open');
    c.evo.criar(INSTANCIA_B, 'open');
    expect((await excluirB(c, 'outro@exemplo.com')).status).toBe(400);
    expect((await c.pedir(A, 'POST', `/admin/contas/${A.conta}/excluir`, { confirmacao: 'dono@exemplo.com' })).status).toBe(409);
    expect((await c.pedir(B, 'POST', `/admin/contas/${A.conta}/excluir`, { confirmacao: 'dono@exemplo.com' })).status).toBe(403);
    expect(c.evo.chamadas).toHaveLength(0);
    expect(c.evo.instancias.size).toBe(2);
  });

  it('login não apagado e instância não apagada: o aviso traz os dois problemas', async () => {
    const c = montar({ falhaExcluir: true, evolution: { falhas: { 'DELETE /instance/delete': 500 } } });
    c.evo.criar(INSTANCIA_B);
    const { valor: r } = await semConsole(() => excluirB(c));
    const aviso = ((await r.json()) as { aviso?: string }).aviso ?? '';
    expect(aviso).toContain('Authentication → Users');
    expect(aviso).toContain(INSTANCIA_B);
  });
});
