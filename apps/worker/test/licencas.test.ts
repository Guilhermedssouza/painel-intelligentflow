// Item 4a — licenças de acesso: gerar, listar, revogar, cadastro público, renovação, bloqueio das rotas e limite de tentativas.
// Os nomes dos testes citam o critério (docs/03-FASES.md). Banco em memória SEM RLS; Supabase Auth falso.
// A conta A é a do administrador (Dono). A conta B é o cliente (plano Básico com vencimento).

import { randomUUID } from 'node:crypto';
import { MENSAGEM_LICENCA_INVALIDA, VERSAO_TERMOS } from '@intelligentflow/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminAuth, ResultadoCriarUsuario } from '../src/admin/auth';
import { hashLicenca } from '../src/licencas/hash';
import { authFalso } from './authFalso';
import { redigirTexto } from '../src/log';
import { A, B, CHAVE_LICENCA_TESTE, cenario } from './cenario';

/** 16/11/2026 12:00 em Brasília. */
const T0 = Date.parse('2026-11-16T15:00:00Z');
const DIA = 86_400_000;
const FORMATO = /^IF(-[A-HJKMNP-Z2-9]{5}){4}$/;

type Corpo = Record<string, any>;
const json = async (r: Response) => (await r.json()) as Corpo;

function montar(opcoes: { falha?: ResultadoCriarUsuario; semAceiteNoGatilho?: boolean; semConta?: boolean; chave?: string | null; vencimentoB?: string | null } = {}) {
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

/** Texto genérico da resposta para qualquer licença que não vale. */
async function corpoEStatus(r: Response) {
  return `${r.status} ${await r.text()}`;
}

afterEach(() => vi.restoreAllMocks());

/** Tudo que o worker escreve no console durante o teste. */
function capturarConsole(): string[] {
  const saidas: string[] = [];
  for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void saidas.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')));
  return saidas;
}

describe('A1 só administrador gera, lista, revoga e ajusta', () => {
  it('usuário comum (B) leva 403 e nada muda', async () => {
    const t = montar();
    const { corpo } = await t.gerar();
    const id = corpo.id as string;
    const antes = JSON.stringify(t.banco.tabelas);
    for (const [m, p, b] of [
      ['POST', '/admin/licencas', { plano: 'premium', dias: 30, valida_ate: '2026-12-16', rotulo: 'x' }],
      ['GET', '/admin/licencas', undefined],
      ['POST', `/admin/licencas/${id}/revogar`, {}],
      ['POST', `/admin/contas/${B.conta}/vencimento`, { vencimento: '2099-01-01' }],
    ] as const) {
      expect((await t.pedir(B, m, p, b)).status, `${m} ${p}`).toBe(403);
    }
    expect((await t.pedir(null, 'GET', '/admin/licencas')).status).toBe(401);
    expect(JSON.stringify(t.banco.tabelas)).toBe(antes);
  });
});

describe('A2 gerar: a licença aparece uma vez e só o hash é guardado', () => {
  it('devolve a licença no formato, guarda o HMAC (nunca o texto) e escreve no admin_log sem a licença', async () => {
    const t = montar();
    const { r, corpo } = await t.gerar();
    expect(r.status).toBe(200);
    expect(corpo.licenca).toMatch(FORMATO);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(t.licencas()).toHaveLength(1);
    const linha = t.licencas()[0]!;
    expect(linha).toMatchObject({ plan_id: 'premium', days: 30, label: 'Maria', redeemable_until: '2026-12-16', created_by: A.user });
    expect(linha.key_hash).toBe(hashLicenca(CHAVE_LICENCA_TESTE, corpo.licenca));
    expect(linha.key_hash).toMatch(/^[0-9a-f]{64}$/);
    // nenhum campo da linha guarda o texto
    expect(JSON.stringify(linha)).not.toContain(corpo.licenca);
    const log = t.banco.linhas('admin_log');
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ action: 'gerar_licenca', actor_user_id: A.user });
    expect(JSON.stringify(log)).not.toContain(corpo.licenca);
    expect(JSON.stringify(log)).not.toContain(linha.key_hash);
  });

  it('duas licenças geradas são diferentes', async () => {
    const t = montar();
    const a = (await t.gerar()).corpo.licenca;
    const b = (await t.gerar()).corpo.licenca;
    expect(a).not.toBe(b);
  });

  it('corpo inválido → 400 e nada gravado', async () => {
    const t = montar();
    for (const ruim of [{ plano: 'trial' }, { plano: 'cortesia' }, { dias: 0 }, { dias: 731 }, { dias: '30' }, { valida_ate: '2026-11-15' }, { valida_ate: 'amanhã' }, { rotulo: '' }, { rotulo: 'x'.repeat(81) }]) {
      expect((await t.gerar(ruim)).r.status, JSON.stringify(ruim)).toBe(400);
    }
    expect(t.licencas()).toHaveLength(0);
  });
});

describe('A3 listar: status, quem usou, e nada que permita usar a licença', () => {
  it('mostra disponível, usada (com a conta), revogada e expirada, sem licença nem hash em nenhum campo', async () => {
    const t = montar();
    const disp = (await t.gerar({ rotulo: 'Disponível' })).corpo;
    const usada = (await t.gerar({ rotulo: 'Usada' })).corpo;
    const rev = (await t.gerar({ rotulo: 'Revogada' })).corpo;
    const exp = (await t.gerar({ rotulo: 'Expirada' })).corpo;
    expect((await t.cadastrar({ licenca: usada.licenca, email: 'quem-usou@exemplo.com', nome: 'Quem Usou' })).status).toBe(200);
    expect((await t.pedir(A, 'POST', `/admin/licencas/${rev.id}/revogar`, {})).status).toBe(200);
    t.licencas().find((l) => l.id === exp.id)!.redeemable_until = '2026-11-15';

    const r = await t.pedir(A, 'GET', '/admin/licencas');
    const texto = await r.text();
    const corpo = JSON.parse(texto) as Corpo;
    const por = (rotulo: string) => corpo.licencas.find((l: Corpo) => l.rotulo === rotulo);
    expect(por('Disponível')).toMatchObject({ status: 'disponivel', plano: 'premium', dias: 30, valida_ate: '2026-12-16', conta: null });
    expect(por('Usada')).toMatchObject({ status: 'usada', conta: { nome: 'Quem Usou', email: 'quem-usou@exemplo.com' } });
    expect(por('Revogada')).toMatchObject({ status: 'revogada' });
    expect(por('Expirada')).toMatchObject({ status: 'expirada' });
    // O que importa: nada da resposta serve para resgatar a licença.
    for (const l of [disp, usada, rev, exp]) {
      expect(texto).not.toContain(l.licenca);
      expect(texto.toLowerCase()).not.toContain(String(l.licenca).toLowerCase());
      expect(texto).not.toContain(hashLicenca(CHAVE_LICENCA_TESTE, l.licenca));
    }
    expect(texto).not.toMatch(/key_hash|[0-9a-f]{64}/);
    expect(r.headers.get('cache-control')).toBe('no-store');
  });
});

describe('A4 revogar só se não usada', () => {
  it('revoga a disponível; a revogada não é resgatável; usada → 409; revogar de novo → 409; inexistente → 404', async () => {
    const t = montar();
    const l = (await t.gerar()).corpo;
    expect((await t.pedir(A, 'POST', `/admin/licencas/${l.id}/revogar`, {})).status).toBe(200);
    expect(t.banco.linhas('admin_log').map((x) => x.action)).toEqual(['gerar_licenca', 'revogar_licenca']);
    expect((await t.pedir(A, 'POST', `/admin/licencas/${l.id}/revogar`, {})).status).toBe(409);
    expect((await t.cadastrar({ licenca: l.licenca })).status).toBe(400); // genérica
    expect((await t.resgatar(B, l.licenca)).status).toBe(400);

    const usada = (await t.gerar()).corpo;
    expect((await t.cadastrar({ licenca: usada.licenca })).status).toBe(200);
    const r = await t.pedir(A, 'POST', `/admin/licencas/${usada.id}/revogar`, {});
    expect(r.status).toBe(409);
    expect(t.licencas().find((x) => x.id === usada.id)!.revoked_at ?? null).toBeNull();

    expect((await t.pedir(A, 'POST', `/admin/licencas/${randomUUID()}/revogar`, {})).status).toBe(404);
    expect((await t.pedir(A, 'POST', '/admin/licencas/lixo/revogar', {})).status).toBe(400);
  });

  it('revogar e resgatar ao mesmo tempo: exatamente um ganha, e a licença nunca fica usada E revogada', async () => {
    for (let i = 0; i < 5; i++) {
      const t = montar();
      const l = (await t.gerar()).corpo;
      const [rev, uso] = await Promise.all([t.pedir(A, 'POST', `/admin/licencas/${l.id}/revogar`, {}), t.cadastrar({ licenca: l.licenca })]);
      const ganhou = [rev.status === 200, uso.status === 200].filter(Boolean).length;
      expect(ganhou).toBe(1);
      const linha = t.licencas().find((x) => x.id === l.id)!;
      expect(!!linha.revoked_at && !!linha.redeemed_at).toBe(false);
    }
  });
});

describe('A5 ajustar vencimento à mão', () => {
  it('ajusta, aceita sem prazo (null), registra de/para no admin_log', async () => {
    const t = montar();
    expect((await t.pedir(A, 'POST', `/admin/contas/${B.conta}/vencimento`, { vencimento: '2026-12-20' })).status).toBe(200);
    expect(t.contaDe(B.conta).plan_expires_on).toBe('2026-12-20');
    expect((await t.pedir(A, 'POST', `/admin/contas/${B.conta}/vencimento`, { vencimento: null })).status).toBe(200);
    expect(t.contaDe(B.conta).plan_expires_on).toBeNull();
    const log = t.banco.linhas('admin_log');
    expect(log.map((l) => l.action)).toEqual(['ajustar_vencimento', 'ajustar_vencimento']);
    expect(log[0]!.detail).toEqual({ de: '2026-12-01', para: '2026-12-20' });
    expect(log[0]!.target_account_id).toBe(B.conta);
  });
  it('recusa conta Dono/Cortesia, conta de administrador, data fora da faixa, malformada e conta que não existe', async () => {
    const t = montar();
    expect((await t.pedir(A, 'POST', `/admin/contas/${A.conta}/vencimento`, { vencimento: '2026-12-20' })).status).toBe(409);
    t.contaDe(B.conta).plan_id = 'cortesia';
    expect((await t.pedir(A, 'POST', `/admin/contas/${B.conta}/vencimento`, { vencimento: '2026-12-20' })).status).toBe(409);
    t.contaDe(B.conta).plan_id = 'basico';
    for (const ruim of ['2025-11-15', '2029-11-21', '2026-02-30', 'x', undefined]) {
      expect((await t.pedir(A, 'POST', `/admin/contas/${B.conta}/vencimento`, { vencimento: ruim })).status, String(ruim)).toBe(400);
    }
    expect((await t.pedir(A, 'POST', `/admin/contas/${randomUUID()}/vencimento`, { vencimento: '2026-12-20' })).status).toBe(404);
    expect(t.contaDe(B.conta).plan_expires_on).toBe('2026-12-01');
  });
  it('conta de administrador em plano pago também não tem o vencimento ajustado por aqui', async () => {
    const t = montar();
    t.banco.linhas('platform_admins').push({ user_id: B.user }); // B vira administrador mas continua em plano Básico
    const r = await t.pedir(A, 'POST', `/admin/contas/${B.conta}/vencimento`, { vencimento: '2026-12-20' });
    expect(r.status).toBe(409);
    expect((await json(r)).erro).toMatch(/administrador/);
    expect(t.contaDe(B.conta).plan_expires_on).toBe('2026-12-01');
  });
  it('A6 a lista de contas traz vencimento e a situação da assinatura', async () => {
    const t = montar({ vencimentoB: '2026-11-10' });
    const corpo = await json(await t.pedir(A, 'GET', '/admin/contas'));
    const b = corpo.contas.find((x: Corpo) => x.id === B.conta);
    expect(b).toMatchObject({ vencimento: '2026-11-10', assinatura: { estado: 'carencia', dias_restantes: 1, sem_prazo: false } });
    expect(corpo.contas.find((x: Corpo) => x.id === A.conta).assinatura).toMatchObject({ estado: 'ativa', sem_prazo: true });
  });
  it('trocar o plano de uma conta com vencimento para cortesia limpa o vencimento (o banco recusa data em cortesia)', async () => {
    const t = montar();
    t.contaDe(B.conta).plan_id = 'basico';
    expect((await t.pedir(A, 'POST', `/admin/contas/${B.conta}/plano`, { plano: 'cortesia' })).status).toBe(200);
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'cortesia', plan_expires_on: null });
  });
});

describe('R1 cadastro público: valida tudo ANTES de tocar na licença', () => {
  it('sem aceite, e-mail ruim, senha curta: 400 e a licença continua disponível', async () => {
    const t = montar();
    const l = (await t.gerar()).corpo.licenca;
    for (const ruim of [{ aceitouTermos: false }, { aceitouTermos: undefined }, { email: 'sem-arroba' }, { senha: '123456789' }]) {
      expect((await t.cadastrar({ licenca: l, ...ruim })).status, JSON.stringify(ruim)).toBe(400);
    }
    expect(t.licencas()[0]!.redeemed_at ?? null).toBeNull();
    expect(t.auth.chamadas).toHaveLength(0);
  });
});

describe('R2 cadastro com licença válida', () => {
  it('cria o usuário com a versão dos termos, aplica plano e vencimento, grava o aceite e o admin_log, sem vazar nada', async () => {
    const t = montar();
    const l = (await t.gerar({ plano: 'premium', dias: 30 })).corpo;
    const r = await t.cadastrar({ licenca: l.licenca.toLowerCase(), email: 'Nova@Exemplo.com', senha: 'senha-nova-bem-longa', nome: 'Nova' });
    const texto = await r.text();
    expect(r.status).toBe(200);
    expect(JSON.parse(texto)).toEqual({ ok: true, email: 'nova@exemplo.com' });
    expect(texto).not.toContain('senha-nova');
    expect(texto).not.toContain(l.licenca);
    expect(t.auth.chamadas.at(-1)).toMatchObject({ email: 'nova@exemplo.com', nome: 'Nova', termsVersion: VERSAO_TERMOS });

    const user = t.auth.usuarios.find((u) => u.email === 'nova@exemplo.com')!;
    const conta = t.banco.linhas('account_members').find((m) => m.user_id === user.id)!.account_id as string;
    expect(t.contaDe(conta)).toMatchObject({ plan_id: 'premium', plan_expires_on: '2026-12-16', trial_ends_at: null });
    expect(t.licencas()[0]).toMatchObject({ redeemed_account_id: conta });
    expect(t.licencas()[0]!.redeemed_at).toBe(new Date(T0).toISOString());
    expect(t.banco.linhas('terms_acceptances').filter((x) => x.user_id === user.id)).toEqual([expect.objectContaining({ terms_version: VERSAO_TERMOS })]);
    const log = t.banco.linhas('admin_log').find((x) => x.action === 'resgatar_licenca')!;
    expect(log).toMatchObject({ actor_user_id: null, target_account_id: conta });
    expect(log.detail).toMatchObject({ plano: 'premium', dias: 30, vencimento: '2026-12-16', origem: 'cadastro' });
    expect(JSON.stringify(log)).not.toContain(l.licenca);
  });

  it('se o gatilho do banco não gravou o aceite, o worker grava (a falta da linha não passa em silêncio)', async () => {
    const t = montar({ semAceiteNoGatilho: true });
    const l = (await t.gerar()).corpo.licenca;
    expect((await t.cadastrar({ licenca: l, email: 'x@exemplo.com' })).status).toBe(200);
    const user = t.auth.usuarios.find((u) => u.email === 'x@exemplo.com')!;
    expect(t.banco.linhas('terms_acceptances').filter((x) => x.user_id === user.id)).toHaveLength(1);
  });

  it('aceita a licença digitada sem hífen e com espaços', async () => {
    const t = montar();
    const l = (await t.gerar()).corpo.licenca as string;
    expect((await t.cadastrar({ licenca: ` ${l.replaceAll('-', ' ')} ` })).status).toBe(200);
  });
});

describe('R3 falha ao criar o usuário devolve a licença', () => {
  it('e-mail já existe: 409, a licença volta a ficar disponível e serve para outro e-mail', async () => {
    const t = montar();
    const l = (await t.gerar()).corpo.licenca;
    const r = await t.cadastrar({ licenca: l, email: 'cliente-b@exemplo.com' });
    expect(r.status).toBe(409);
    expect(t.licencas()[0]).toMatchObject({ redeemed_at: null, redeemed_account_id: null });
    expect((await t.cadastrar({ licenca: l, email: 'outro@exemplo.com' })).status).toBe(200);
  });
  it('senha recusada pelo Supabase (400) e Auth fora do ar (502): a licença volta nos dois', async () => {
    for (const [codigo, status] of [['senha_fraca', 400], ['indisponivel', 502]] as const) {
      const t = montar({ falha: { ok: false, codigo } });
      const l = (await t.gerar()).corpo.licenca;
      expect((await t.cadastrar({ licenca: l })).status).toBe(status);
      expect(t.licencas()[0]!.redeemed_at ?? null).toBeNull();
    }
  });
});

describe('R4 resposta única para licença que não vale', () => {
  it('inexistente, mal formada, usada, revogada e expirada: mesmo status e mesmo corpo, byte a byte', async () => {
    const t = montar();
    const usada = (await t.gerar()).corpo.licenca;
    const rev = (await t.gerar()).corpo;
    const exp = (await t.gerar()).corpo;
    const inexistente = 'IF-AAAAA-BBBBB-CCCCC-DDDDD';
    await t.cadastrar({ licenca: usada });
    await t.pedir(A, 'POST', `/admin/licencas/${rev.id}/revogar`, {});
    t.licencas().find((l) => l.id === exp.id)!.redeemable_until = '2026-11-15';

    const respostas = new Set<string>();
    for (const licenca of [inexistente, 'lixo', '', usada, rev.licenca, exp.licenca, null, 42]) {
      respostas.add(await corpoEStatus(await t.cadastrar({ licenca })));
    }
    expect([...respostas]).toHaveLength(1);
    expect([...respostas][0]).toMatch(/^400 /);
    // e na renovação (autenticado) também
    const renovacao = new Set<string>();
    for (const licenca of [inexistente, 'lixo', usada, rev.licenca, exp.licenca, null]) renovacao.add(await corpoEStatus(await t.resgatar(B, licenca)));
    expect([...renovacao]).toHaveLength(1);
    expect([...renovacao][0]).toMatch(/^400 /);
    expect([...renovacao][0]).toBe([...respostas][0]);
  });

  it('a validade do resgate vale até o fim do dia (hoje ainda resgata; ontem não)', async () => {
    const t = montar();
    const hoje = (await t.gerar({ valida_ate: '2026-11-16' })).corpo.licenca;
    expect((await t.cadastrar({ licenca: hoje })).status).toBe(200);
    const amanha = (await t.gerar({ valida_ate: '2026-11-16' })).corpo.licenca;
    t.avancar(DIA); // 17/11
    expect((await t.cadastrar({ licenca: amanha })).status).toBe(400);
  });
});

describe('R5 resgate duplo simultâneo', () => {
  it('a mesma licença em duas requisições ao mesmo tempo: uma conta criada, a outra recebe a resposta genérica', async () => {
    for (let i = 0; i < 5; i++) {
      const t = montar();
      const l = (await t.gerar()).corpo.licenca;
      const antes = t.auth.usuarios.length;
      const [r1, r2] = await Promise.all([t.cadastrar({ licenca: l, email: 'um@exemplo.com' }), t.cadastrar({ licenca: l, email: 'dois@exemplo.com' })]);
      expect([r1.status, r2.status].sort()).toEqual([200, 400]);
      expect(t.auth.usuarios.length).toBe(antes + 1);
      expect(t.licencas()[0]!.redeemed_account_id).toBeTruthy();
    }
  });
  it('cadastro e renovação da mesma licença ao mesmo tempo: um só ganha', async () => {
    const t = montar();
    const l = (await t.gerar()).corpo.licenca;
    const [r1, r2] = await Promise.all([t.cadastrar({ licenca: l }), t.resgatar(B, l)]);
    expect([r1.status, r2.status].sort()).toEqual([200, 400]);
  });
  it('licença usada não resgata de novo (cadastro nem renovação)', async () => {
    const t = montar();
    const l = (await t.gerar()).corpo.licenca;
    expect((await t.cadastrar({ licenca: l })).status).toBe(200);
    expect((await t.cadastrar({ licenca: l })).status).toBe(400);
    expect((await t.resgatar(B, l)).status).toBe(400);
  });
});

describe('R6 renovação logado', () => {
  it('vencimento futuro, MESMO plano: soma os dias a ele e o plano continua', async () => {
    const t = montar({ vencimentoB: '2026-12-01' });
    t.contaDe(B.conta).trial_ends_at = '2026-11-20T00:00:00Z'; // fim do teste antigo não pode sobrar numa conta paga
    const l = (await t.gerar({ plano: 'basico', dias: 30 })).corpo.licenca;
    const r = await t.resgatar(B, l);
    expect(r.status).toBe(200);
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'basico', plan_expires_on: '2026-12-31', trial_ends_at: null });
    expect((await json(r)).assinatura).toMatchObject({ estado: 'ativa', vencimento: '2026-12-31', plano: 'Básico' });
    const log = t.banco.linhas('admin_log').find((x) => x.action === 'resgatar_licenca')!;
    expect(log).toMatchObject({ actor_user_id: B.user, target_account_id: B.conta });
    expect(log.detail).toMatchObject({ de: '2026-12-01', para: '2026-12-31', origem: 'renovacao' });
  });
  it('em carência e bloqueada: soma a partir de HOJE, não do vencimento antigo', async () => {
    for (const venc of ['2026-11-12', '2026-10-01']) {
      const t = montar({ vencimentoB: venc });
      const l = (await t.gerar({ dias: 30 })).corpo.licenca;
      expect((await t.resgatar(B, l)).status).toBe(200);
      // licença de OUTRO plano (premium sobre básico) vale porque o vencimento já passou; conta de hoje
      expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'premium', plan_expires_on: '2026-12-16' });
    }
  });
  it('conta sem vencimento (sem prazo) passa a ter prazo: hoje + dias', async () => {
    const t = montar({ vencimentoB: null });
    const l = (await t.gerar({ dias: 10 })).corpo.licenca;
    expect((await t.resgatar(B, l)).status).toBe(200);
    expect(t.contaDe(B.conta).plan_expires_on).toBe('2026-11-26');
  });
  it('conta Dono ou Cortesia: recusa SEM consumir a licença', async () => {
    const t = montar();
    const l = (await t.gerar()).corpo.licenca;
    expect((await t.resgatar(A, l)).status).toBe(409);
    t.contaDe(B.conta).plan_id = 'cortesia';
    expect((await t.resgatar(B, l)).status).toBe(409);
    expect(t.licencas()[0]!.redeemed_at ?? null).toBeNull();
    expect(t.contaDe(A.conta).plan_expires_on ?? null).toBeNull();
  });
  it('sem login → 401', async () => {
    const t = montar();
    expect((await t.pedir(null, 'POST', '/assinatura/resgatar', { licenca: 'x' })).status).toBe(401);
  });
});

describe('R7 duas licenças ao mesmo tempo na mesma conta: nenhum dia se perde', () => {
  it('30 + 10 dias sobre o vencimento de 01/12 = 10/01', async () => {
    for (let i = 0; i < 5; i++) {
      const t = montar({ vencimentoB: '2026-12-01' });
      const a = (await t.gerar({ plano: 'basico', dias: 30 })).corpo.licenca;
      const b = (await t.gerar({ plano: 'basico', dias: 10 })).corpo.licenca;
      const [r1, r2] = await Promise.all([t.resgatar(B, a), t.resgatar(B, b)]);
      expect([r1.status, r2.status]).toEqual([200, 200]);
      expect(t.contaDe(B.conta).plan_expires_on).toBe('2027-01-10');
    }
  });
});

describe('E licença de plano diferente só vale depois do vencimento (item 5a)', () => {
  const MSG = 'Você ainda tem o plano Básico ativo até 01/12. Use esta licença depois dessa data.';
  /** Quantas vezes o worker abriu a tabela `license_keys` durante `fn`: 1 = só a leitura prévia (nada reivindicado nem devolvido). */
  const acessosAsLicencas = async (t: ReturnType<typeof montar>, fn: () => Promise<unknown>) => {
    const original = t.banco.from.bind(t.banco);
    let n = 0;
    t.banco.from = ((tabela: string) => (tabela === 'license_keys' && n++, original(tabela))) as typeof t.banco.from;
    await fn();
    t.banco.from = original;
    return n;
  };
  const intacta = (t: ReturnType<typeof montar>) => {
    expect(t.licencas()[0]!.redeemed_at ?? null).toBeNull();
    expect(t.licencas()[0]!.redeemed_account_id ?? null).toBeNull();
  };

  it('plano diferente ANTES do vencimento: 409 com a mensagem, a conta não muda e a licença NÃO é gasta', async () => {
    const t = montar({ vencimentoB: '2026-12-01' });
    const l = (await t.gerar({ plano: 'premium', dias: 30 })).corpo.licenca;
    let r!: Response;
    // Só UM acesso à tabela de licenças (a leitura prévia): a licença nem chega a ser reivindicada e devolvida.
    expect(await acessosAsLicencas(t, async () => void (r = await t.resgatar(B, l)))).toBe(1);
    expect(r.status).toBe(409);
    expect(await json(r)).toEqual({ ok: false, erro: MSG });
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'basico', plan_expires_on: '2026-12-01' });
    intacta(t);
    expect(t.banco.linhas('admin_log').filter((x) => x.action === 'resgatar_licenca')).toHaveLength(0);
  });

  it('a mesma licença recusada continua valendo: depois do vencimento ela é aceita, conta de hoje e troca o plano', async () => {
    const t = montar({ vencimentoB: '2026-12-01' });
    const l = (await t.gerar({ plano: 'premium', dias: 30, valida_ate: '2027-01-31' })).corpo.licenca;
    expect((await t.resgatar(B, l)).status).toBe(409);
    t.avancar(20 * 24 * 3600_000); // 06/12: o plano básico venceu em 01/12
    const r = await t.resgatar(B, l);
    expect(r.status).toBe(200);
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'premium', plan_expires_on: '2027-01-05' });
    expect(t.licencas()[0]!.redeemed_account_id).toBe(B.conta);
  });

  it('plano MENOR antes do vencimento também recusa (não rebaixa)', async () => {
    const t = montar({ vencimentoB: '2026-12-01' });
    Object.assign(t.contaDe(B.conta), { plan_id: 'premium' });
    const l = (await t.gerar({ plano: 'basico' })).corpo.licenca;
    const r = await t.resgatar(B, l);
    expect(r.status).toBe(409);
    expect((await json(r)).erro).toBe('Você ainda tem o plano Premium ativo até 01/12. Use esta licença depois dessa data.');
    expect(t.contaDe(B.conta).plan_id).toBe('premium');
    intacta(t);
  });

  it('LIMITE do dia: vencimento = hoje (último dia de acesso) recusa; vencimento = ontem aceita', async () => {
    const hoje = montar({ vencimentoB: '2026-11-16' });
    const l1 = (await hoje.gerar({ plano: 'premium' })).corpo.licenca;
    const r1 = await hoje.resgatar(B, l1);
    expect(r1.status).toBe(409);
    expect((await json(r1)).erro).toContain('ativo até 16/11');
    expect(hoje.contaDe(B.conta).plan_id).toBe('basico');
    intacta(hoje);
    const ontem = montar({ vencimentoB: '2026-11-15' });
    const l2 = (await ontem.gerar({ plano: 'premium' })).corpo.licenca;
    expect((await ontem.resgatar(B, l2)).status).toBe(200);
    expect(ontem.contaDe(B.conta)).toMatchObject({ plan_id: 'premium', plan_expires_on: '2026-12-16' });
  });

  it('virada do dia em Brasília: 23:59 do dia do vencimento ainda recusa; 00:00 do dia seguinte aceita', async () => {
    const antes = montar({ vencimentoB: '2026-11-16' });
    antes.avancar(Date.parse('2026-11-17T02:59:59Z') - Date.parse('2026-11-16T15:00:00Z')); // 23:59:59 de 16/11 em Brasília
    expect((await antes.resgatar(B, (await antes.gerar({ plano: 'premium' })).corpo.licenca)).status).toBe(409);
    const depois = montar({ vencimentoB: '2026-11-16' });
    depois.avancar(Date.parse('2026-11-17T03:00:00Z') - Date.parse('2026-11-16T15:00:00Z')); // 00:00:00 de 17/11
    expect((await depois.resgatar(B, (await depois.gerar({ plano: 'premium' })).corpo.licenca)).status).toBe(200);
  });

  it('MESMO plano antes do vencimento continua somando, inclusive no último dia', async () => {
    const t = montar({ vencimentoB: '2026-11-16' });
    const l = (await t.gerar({ plano: 'basico', dias: 30 })).corpo.licenca;
    expect((await t.resgatar(B, l)).status).toBe(200);
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'basico', plan_expires_on: '2026-12-16' });
  });

  it('conta sem vencimento (teste gratuito): qualquer plano vale, a partir de hoje', async () => {
    const t = montar({ vencimentoB: null });
    Object.assign(t.contaDe(B.conta), { plan_id: 'trial' });
    expect((await t.resgatar(B, (await t.gerar({ plano: 'profissional', dias: 10 })).corpo.licenca)).status).toBe(200);
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'profissional', plan_expires_on: '2026-11-26' });
  });

  it('licença inválida continua com a resposta genérica (não vira "plano ainda ativo")', async () => {
    const t = montar({ vencimentoB: '2026-12-01' });
    const r = await t.resgatar(B, 'IF-AAAAA-AAAAA-AAAAA-AAAAA');
    expect(r.status).toBe(400);
    expect((await json(r)).erro).toBe(MENSAGEM_LICENCA_INVALIDA);
  });

  it('a recusa não conta como uso: duas tentativas seguidas dão a MESMA resposta e a licença segue livre', async () => {
    const t = montar({ vencimentoB: '2026-12-01' });
    const l = (await t.gerar({ plano: 'premium' })).corpo.licenca;
    const a = await corpoEStatus(await t.resgatar(B, l));
    const b = await corpoEStatus(await t.resgatar(B, l));
    expect(a).toBe(b);
    intacta(t);
  });

  it('CORRIDA depois da leitura: a conta é renovada entre a leitura e a reivindicação — a regra recusa DENTRO da gravação e a licença é DEVOLVIDA', async () => {
    // Conta vencida: a leitura prévia deixa passar uma licença de outro plano. Entre a leitura e a reivindicação, outra
    // renovação (mesmo plano) põe o vencimento no futuro.
    const t = montar({ vencimentoB: '2026-11-10' });
    const l = (await t.gerar({ plano: 'premium', dias: 30 })).corpo.licenca;
    const original = t.banco.from.bind(t.banco);
    let chamadas = 0;
    t.banco.from = ((tabela: string) => {
      if (tabela === 'license_keys' && ++chamadas === 2) t.contaDe(B.conta).plan_expires_on = '2026-12-20'; // 2ª leitura = a reivindicação
      return original(tabela);
    }) as typeof t.banco.from;
    const r = await t.resgatar(B, l);
    expect(r.status).toBe(409);
    expect((await json(r)).erro).toBe('Você ainda tem o plano Básico ativo até 20/12. Use esta licença depois dessa data.');
    expect(chamadas).toBeGreaterThanOrEqual(3); // leitura, reivindicação e a devolução
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'basico', plan_expires_on: '2026-12-20' });
    intacta(t); // reivindicada e DEVOLVIDA: redeemed_at e a conta voltaram a nulo
    expect(t.licencas()[0]!.revoked_at ?? null).toBeNull();
  });

  it('o plano da conta muda entre a leitura e a gravação (ex.: ajuste do administrador): a gravação não passa por cima, a regra é refeita e a licença é devolvida', async () => {
    const t = montar({ vencimentoB: '2026-12-01' });
    const l = (await t.gerar({ plano: 'basico', dias: 30 })).corpo.licenca; // mesmo plano da conta no começo
    const original = t.banco.from.bind(t.banco);
    t.banco.from = ((tabela: string) => {
      const q = original(tabela) as unknown as { update: (...a: unknown[]) => unknown };
      if (tabela !== 'accounts') return q;
      const update = q.update.bind(q);
      // o administrador troca o plano no instante em que a renovação vai gravar
      q.update = (...a: unknown[]) => ((t.contaDe(B.conta).plan_id = 'premium'), update(...a));
      return q;
    }) as unknown as typeof t.banco.from;
    const r = await t.resgatar(B, l);
    expect(r.status).toBe(409);
    expect((await json(r)).erro).toBe('Você ainda tem o plano Premium ativo até 01/12. Use esta licença depois dessa data.');
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'premium', plan_expires_on: '2026-12-01' });
    intacta(t);
  });

  it('duas licenças de planos diferentes ao mesmo tempo numa conta vencida: uma vale, a outra é recusada e continua disponível', async () => {
    for (let i = 0; i < 5; i++) {
      const t = montar({ vencimentoB: '2026-11-10' });
      const a = (await t.gerar({ plano: 'premium', dias: 30 })).corpo.licenca;
      const b = (await t.gerar({ plano: 'profissional', dias: 30 })).corpo.licenca;
      const [r1, r2] = await Promise.all([t.resgatar(B, a), t.resgatar(B, b)]);
      expect([r1.status, r2.status].sort()).toEqual([200, 409]);
      const usadas = t.licencas().filter((l) => l.redeemed_at);
      expect(usadas).toHaveLength(1); // a recusada NÃO ficou usada
      const vencedor = usadas[0]!;
      expect(t.contaDe(B.conta)).toMatchObject({ plan_id: vencedor.plan_id, plan_expires_on: '2026-12-16' });
    }
  });

  it('resgate duplo simultâneo da MESMA licença de outro plano (conta vencida): um só vencedor, uma só renovação', async () => {
    for (let i = 0; i < 5; i++) {
      const t = montar({ vencimentoB: '2026-11-10' });
      const l = (await t.gerar({ plano: 'premium', dias: 30 })).corpo.licenca;
      const [r1, r2] = await Promise.all([t.resgatar(B, l), t.resgatar(B, l)]);
      expect([r1.status, r2.status].sort()).toEqual([200, 400]);
      expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'premium', plan_expires_on: '2026-12-16' });
    }
  });
});

describe('R8 limite de tentativas (por IP, por licença e por conta)', () => {
  it('10 tentativas por IP em 15 min: a 11ª leva 429 mesmo com licença válida, sem consumir; depois da janela volta', async () => {
    const t = montar();
    const valida = (await t.gerar()).corpo.licenca;
    const ip = '203.0.113.7';
    for (let i = 0; i < 10; i++) expect((await t.cadastrar({ licenca: `IF-AAAAA-AAAAA-AAAAA-AAAA${'BCDEFGHJKM'[i]}` }, ip)).status).toBe(400);
    const r = await t.cadastrar({ licenca: valida }, ip);
    expect(r.status).toBe(429);
    expect(r.headers.get('retry-after')).toBe('900');
    expect(t.licencas()[0]!.redeemed_at ?? null).toBeNull();
    // outro IP não é afetado
    expect((await t.cadastrar({ licenca: 'lixo' }, '203.0.113.8')).status).toBe(400);
    t.avancar(15 * 60_000 + 1);
    expect((await t.cadastrar({ licenca: valida }, ip)).status).toBe(200);
  });
  it('5 tentativas por licença digitada, vindas de IPs diferentes: a 6ª leva 429, inclusive a licença válida', async () => {
    const t = montar();
    const valida = (await t.gerar()).corpo.licenca;
    // e-mail já existente: a licença volta a cada vez, mas cada tentativa conta
    for (let i = 0; i < 5; i++) expect((await t.cadastrar({ licenca: valida, email: 'cliente-b@exemplo.com' })).status).toBe(409);
    expect((await t.cadastrar({ licenca: valida, email: 'livre@exemplo.com' })).status).toBe(429);
    expect(t.licencas()[0]!.redeemed_at ?? null).toBeNull();
    t.avancar(15 * 60_000 + 1);
    expect((await t.cadastrar({ licenca: valida, email: 'livre@exemplo.com' })).status).toBe(200);
  });
  it('licença inventada repetida 6 vezes também esgota o balde dela', async () => {
    const t = montar();
    for (let i = 0; i < 5; i++) expect((await t.cadastrar({ licenca: 'IF-ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ' })).status).toBe(400);
    expect((await t.cadastrar({ licenca: 'IF-ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ' })).status).toBe(429);
  });
  it('erro de formulário (senha curta) não gasta o limite da licença', async () => {
    const t = montar();
    const valida = (await t.gerar()).corpo.licenca;
    for (let i = 0; i < 8; i++) expect((await t.cadastrar({ licenca: valida, senha: 'curta' })).status).toBe(400);
    expect((await t.cadastrar({ licenca: valida })).status).toBe(200);
  });
  it('logado: 10 tentativas por conta; a 11ª leva 429 e a licença válida não é consumida', async () => {
    const t = montar();
    const valida = (await t.gerar()).corpo.licenca;
    for (let i = 0; i < 10; i++) expect((await t.resgatar(B, `IF-AAAAA-AAAAA-AAAAA-AAAA${'BCDEFGHJKM'[i]}`)).status).toBe(400);
    expect((await t.resgatar(B, valida)).status).toBe(429);
    expect(t.licencas()[0]!.redeemed_at ?? null).toBeNull();
  });
});

describe('R9 a licença nunca aparece em log', () => {
  it('nenhuma saída do console, em nenhum fluxo (inclusive os que falham), contém a licença, a forma canônica ou o hash', async () => {
    const saidas = capturarConsole();
    const t = montar();
    const { corpo } = await t.gerar();
    const rev = (await t.gerar()).corpo;
    await t.cadastrar({ licenca: corpo.licenca, email: 'cliente-b@exemplo.com' }); // falha e devolve
    await t.cadastrar({ licenca: corpo.licenca.toLowerCase() }); // sucesso
    await t.cadastrar({ licenca: corpo.licenca }); // usada
    await t.pedir(A, 'POST', `/admin/licencas/${rev.id}/revogar`, {});
    await t.resgatar(B, rev.licenca); // revogada
    await t.resgatar(B, 'lixo');
    await t.pedir(A, 'GET', '/admin/licencas');
    const tudo = saidas.join('\n');
    for (const segredo of [corpo.licenca, corpo.licenca.toLowerCase(), rev.licenca, hashLicenca(CHAVE_LICENCA_TESTE, corpo.licenca), hashLicenca(CHAVE_LICENCA_TESTE, rev.licenca)]) {
      expect(tudo).not.toContain(segredo);
    }
  });
  it('segunda barreira: redigirTexto troca qualquer licença por [licença], com ou sem minúsculas', () => {
    const l = 'IF-ABCDE-FGHJK-MNPQR-STUVW';
    expect(redigirTexto(`erro com ${l} no meio`)).toBe('erro com [licença] no meio');
    expect(redigirTexto(`erro com ${l.toLowerCase()} no meio`)).toBe('erro com [licença] no meio');
    expect(redigirTexto('nada de licença aqui IF-12')).toBe('nada de licença aqui IF-12');
  });
});

describe('R3b caminhos de falha: a licença não vaza no log e o cliente não perde o que comprou sem aviso', () => {
  it('ativação do plano falha depois de criar o usuário: 500 com orientação de suporte; o log traz o id da licença, nunca a licença nem o hash', async () => {
    const saidas = capturarConsole();
    const t = montar({ semAceiteNoGatilho: true });
    // o aceite de reserva (garantirAceite) bate numa chave única: simula uma falha de banco depois do usuário criado
    t.banco.unicas.terms_acceptances = [['terms_version']];
    t.banco.linhas('terms_acceptances').push({ account_id: B.conta, user_id: B.user, terms_version: VERSAO_TERMOS });
    const l = (await t.gerar()).corpo.licenca;
    const r = await t.cadastrar({ licenca: l });
    expect(r.status).toBe(500);
    expect((await json(r)).erro).toMatch(/suporte/i);
    const tudo = saidas.join('\n');
    expect(tudo).toMatch(/ativação falhou/);
    expect(tudo).not.toContain(l);
    expect(tudo).not.toContain(hashLicenca(CHAVE_LICENCA_TESTE, l));
  });

  it('usuário criado sem conta (o gatilho do banco falhou): 500 com orientação de suporte; o log não traz a licença', async () => {
    const saidas = capturarConsole();
    const t = montar({ semConta: true });
    const l = (await t.gerar()).corpo.licenca;
    const r = await t.cadastrar({ licenca: l });
    expect(r.status).toBe(500);
    expect((await json(r)).erro).toMatch(/suporte/i);
    const tudo = saidas.join('\n');
    expect(tudo).toMatch(/criado sem conta/);
    expect(tudo).not.toContain(l);
    expect(tudo).not.toContain(hashLicenca(CHAVE_LICENCA_TESTE, l));
  });

  it('renovação que não consegue gravar na conta: 503 e a licença volta a ficar disponível', async () => {
    const t = montar();
    const l = (await t.gerar()).corpo.licenca;
    // a linha da conta some (o vínculo continua): a leitura do vencimento não acha a conta e a renovação desiste
    t.banco.tabelas.accounts = t.banco.linhas('accounts').filter((a) => a.id !== B.conta);
    const r = await t.resgatar(B, l);
    expect(r.status).toBe(503);
    // a conta nem foi lida: a licença nem foi tocada
    expect(t.licencas()[0]!.redeemed_at ?? null).toBeNull();
    expect(t.licencas()[0]!.redeemed_account_id ?? null).toBeNull();
  });
});

describe('R10 sem LICENSE_HMAC_KEY', () => {
  it('as rotas de licença respondem 503; o resto do worker continua', async () => {
    const t = montar({ chave: null });
    expect((await t.pedir(A, 'POST', '/admin/licencas', { plano: 'premium', dias: 30, valida_ate: '2026-12-16', rotulo: 'x' })).status).toBe(503);
    expect((await t.cadastrar({ licenca: 'IF-AAAAA-AAAAA-AAAAA-AAAAA' })).status).toBe(503);
    expect((await t.resgatar(B, 'IF-AAAAA-AAAAA-AAAAA-AAAAA')).status).toBe(503);
    expect((await t.pedir(A, 'GET', '/admin/contas')).status).toBe(200);
    expect((await t.pedir(B, 'GET', '/assinatura')).status).toBe(200);
  });
});

describe('CORS do cadastro público', () => {
  it('libera só o painel; outra origem não ganha o cabeçalho', async () => {
    const t = montar();
    const ok = await t.app.request('/licencas/cadastro', { method: 'OPTIONS', headers: { origin: 'https://painel-intelligentflow.netlify.app', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } });
    expect(ok.headers.get('access-control-allow-origin')).toBe('https://painel-intelligentflow.netlify.app');
    const ruim = await t.app.request('/licencas/cadastro', { method: 'OPTIONS', headers: { origin: 'https://site-malicioso.example', 'access-control-request-method': 'POST' } });
    expect(ruim.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('W1/W2/W6 bloqueio das rotas do painel', () => {
  const rotasDoPainel: [string, string, Corpo | undefined][] = [
    ['POST', '/history', {}],
    ['POST', '/automations/painel', {}],
    ['POST', '/groups', {}],
    ['GET', '/admin/contas', undefined],
  ];
  async function estados(t: ReturnType<typeof montar>) {
    const out: Record<string, number> = {};
    for (const [m, p, b] of rotasDoPainel) out[`${m} ${p}`] = (await t.pedir(B, m, p, b)).status;
    return out;
  }

  it('ativa e carência: rotas funcionam; no dia +8 tudo recusa com { bloqueada: true } menos GET /assinatura e o resgate', async () => {
    for (const [venc, bloqueia] of [['2026-11-16', false], ['2026-11-10', false], ['2026-11-09', false], ['2026-11-08', true], ['2026-01-01', true]] as const) {
      const t = montar({ vencimentoB: venc });
      const s = await estados(t);
      if (!bloqueia) {
        expect(s['POST /history'], venc).not.toBe(403);
        expect(s['POST /automations/painel'], venc).not.toBe(403);
      } else {
        const r = await t.pedir(B, 'POST', '/history', {});
        expect(r.status, venc).toBe(403);
        expect(await json(r)).toMatchObject({ ok: false, bloqueada: true });
        for (const [rota, status] of Object.entries(s)) expect(status, `${venc} ${rota}`).toBe(403);
        expect((await t.pedir(B, 'GET', '/assinatura')).status).toBe(200);
        expect((await t.pedir(B, 'POST', '/assinatura/resgatar', { licenca: 'lixo' })).status).toBe(400); // chegou na rota (400 genérico, não 403)
      }
    }
  });

  it('W2 GET /assinatura devolve estado, vencimento, dias restantes e plano nos três estados', async () => {
    const casos: [string, Corpo][] = [
      ['2026-12-01', { estado: 'ativa', vencimento: '2026-12-01', dias_restantes: null, sem_prazo: false, plano: 'Básico' }],
      ['2026-11-12', { estado: 'carencia', vencimento: '2026-11-12', dias_depois: 4, dias_restantes: 3 }],
      ['2026-11-09', { estado: 'carencia', dias_restantes: 0 }],
      ['2026-11-08', { estado: 'bloqueada', dias_depois: 8, dias_restantes: null }],
    ];
    for (const [venc, esperado] of casos) {
      const t = montar({ vencimentoB: venc });
      expect((await json(await t.pedir(B, 'GET', '/assinatura'))).assinatura, venc).toMatchObject(esperado);
    }
    const t = montar({ vencimentoB: null });
    expect((await json(await t.pedir(B, 'GET', '/assinatura'))).assinatura).toMatchObject({ estado: 'ativa', sem_prazo: true, vencimento: null });
    expect((await t.pedir(null, 'GET', '/assinatura')).status).toBe(401);
  });

  it('a virada de dia em Brasília bloqueia: 23:59:59 do dia +7 ainda passa; 00:00 do dia +8 recusa', async () => {
    const t = montar({ vencimentoB: '2026-11-09' });
    t.avancar(Date.parse('2026-11-17T02:59:59Z') - T0); // 23:59:59 de 16/11 em Brasília = dia +7
    expect((await t.pedir(B, 'POST', '/history', {})).status).not.toBe(403);
    t.avancar(1000); // 00:00:00 de 17/11 = dia +8
    expect((await t.pedir(B, 'POST', '/history', {})).status).toBe(403);
  });

  it('W6 renovar desbloqueia na requisição seguinte; os dados continuam lá', async () => {
    const t = montar({ vencimentoB: '2026-10-01' });
    t.banco.linhas('dispatch_groups').push({ id: randomUUID(), account_id: B.conta, name: 'Grupo guardado' });
    expect((await t.pedir(B, 'POST', '/history', {})).status).toBe(403);
    const l = (await t.gerar({ dias: 30 })).corpo.licenca;
    expect((await t.resgatar(B, l)).status).toBe(200);
    expect((await t.pedir(B, 'POST', '/history', {})).status).not.toBe(403);
    expect(t.banco.linhas('dispatch_groups').filter((g) => g.account_id === B.conta)).toHaveLength(1);
  });

  it('suspensa continua recusando como antes (a trava nova não a libera)', async () => {
    const t = montar();
    t.contaDe(B.conta).suspended_at = '2026-11-01T00:00:00Z';
    const r = await t.pedir(B, 'POST', '/history', {});
    expect(r.status).toBe(403);
    expect(await json(r)).toMatchObject({ suspensa: true });
    expect((await t.pedir(B, 'GET', '/assinatura')).status).toBe(403);
  });
});
