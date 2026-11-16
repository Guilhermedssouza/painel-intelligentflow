// Item 4c, J — botão "Reembolsar": prazo de 7 dias corridos a partir da venda, bloqueio da conta com o motivo "reembolso",
// registro no log, confirmação digitada fora do prazo, sem apagar nada, só administrador. Banco em memória sem RLS.
import { describe, expect, it } from 'vitest';
import { A, B } from './cenario';
import { DIA, montar, type Corpo } from './montarLicencas';

const json = async (r: Response) => (await r.json()) as Corpo;
const CORPO = { motivo: 'Não gostou do painel', valor: 'R$ 49,90 via Pix' };

/** Gera uma licença vendida em `vendida_em`, usada pela conta B (cliente). */
async function licencaUsadaPorB(t: ReturnType<typeof montar>, vendida_em: string) {
  const l = (await t.gerar({ plano: 'basico', dias: 30, vendida_em })).corpo;
  expect((await t.resgatar(B, l.licenca)).status).toBe(200);
  return l.id as string;
}
const reembolsar = (t: ReturnType<typeof montar>, id: string, corpo: Corpo = CORPO, quem = A) => t.pedir(quem, 'POST', `/admin/licencas/${id}/reembolsar`, corpo);

describe('J2 só administrador', () => {
  it('usuário comum 403 e deslogado 401; nada muda', async () => {
    const t = montar();
    const id = await licencaUsadaPorB(t, '2026-11-16');
    const antes = JSON.stringify(t.banco.tabelas);
    expect((await reembolsar(t, id, CORPO, B)).status).toBe(403);
    expect((await t.pedir(null, 'POST', `/admin/licencas/${id}/reembolsar`, CORPO)).status).toBe(401);
    expect(JSON.stringify(t.banco.tabelas)).toBe(antes);
  });
  it('corpo sem motivo ou sem valor: 400; id que não é uuid: 400; licença que não existe: 404', async () => {
    const t = montar();
    const id = await licencaUsadaPorB(t, '2026-11-16');
    for (const ruim of [{}, { motivo: 'x' }, { valor: 'x' }, { motivo: ' ', valor: 'x' }]) expect((await reembolsar(t, id, ruim)).status, JSON.stringify(ruim)).toBe(400);
    expect((await reembolsar(t, 'nao-e-uuid')).status).toBe(400);
    expect((await reembolsar(t, '00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });
});

describe('J3 dentro do prazo', () => {
  it('licença usada: marca o reembolso, SUSPENDE a conta com o motivo "reembolso", registra tudo e não apaga nada', async () => {
    const t = montar();
    const id = await licencaUsadaPorB(t, '2026-11-12');
    const contaAntes = { ...t.contaDe(B.conta) };
    const r = await reembolsar(t, id);
    expect(r.status).toBe(200);
    expect(await json(r)).toMatchObject({ ok: true, conta_bloqueada: true, fora_do_prazo: false });
    const lic = t.licencas().find((l) => l.id === id)!;
    expect(lic.refunded_at).toBe(new Date(t.agora()).toISOString());
    expect(lic.redeemed_at).toBeTruthy(); // continua usada
    expect(lic.revoked_at ?? null).toBeNull(); // não é "revogada": o banco proíbe usada+revogada
    const conta = t.contaDe(B.conta);
    expect(conta).toMatchObject({ suspended_reason: 'reembolso', suspended_at: new Date(t.agora()).toISOString() });
    // não apaga nem altera os dados da conta
    expect({ ...conta, suspended_at: undefined, suspended_reason: undefined }).toEqual({ ...contaAntes, suspended_at: undefined, suspended_reason: undefined });
    expect(t.banco.linhas('channel_telegram').some((x) => x.account_id === B.conta)).toBe(true);
    const log = t.banco.linhas('admin_log').find((x) => x.action === 'reembolsar_licenca')!;
    expect(log).toMatchObject({ actor_user_id: A.user, target_account_id: B.conta });
    expect(log.detail).toMatchObject({
      licenca_id: id,
      motivo: 'Não gostou do painel',
      valor: 'R$ 49,90 via Pix',
      data: new Date(t.agora()).toISOString(),
      vendida_em: '2026-11-12',
      reembolso_ate: '2026-11-19',
      dentro_do_prazo: true,
      fora_do_prazo: false,
      conta_bloqueada: true,
    });
    expect(JSON.stringify(log)).not.toMatch(/IF-[A-Z0-9]{5}-/); // a licença nunca vai ao log
  });
  it('o cliente reembolsado é barrado de verdade (a suspensão existente recusa as rotas dele)', async () => {
    const t = montar();
    const id = await licencaUsadaPorB(t, '2026-11-16');
    expect((await t.pedir(B, 'GET', '/assinatura')).status).toBe(200);
    await reembolsar(t, id);
    const r = await t.pedir(B, 'GET', '/assinatura');
    expect(r.status).toBe(403);
    expect(await json(r)).toMatchObject({ suspensa: true });
  });
  it('LIMITE: venda há 7 dias ainda é dentro do prazo (sem confirmação); há 8 dias é fora', async () => {
    const dentro = montar();
    expect((await reembolsar(dentro, await licencaUsadaPorB(dentro, '2026-11-09'))).status).toBe(200); // 16/11 − 7
    const fora = montar();
    const r = await reembolsar(fora, await licencaUsadaPorB(fora, '2026-11-08')); // 16/11 − 8
    expect(r.status).toBe(409);
    expect(await json(r)).toMatchObject({ exige_confirmacao: true, reembolso_ate: '2026-11-15', dias_de_atraso: 1 });
  });
  it('licença NÃO usada: é revogada junto, sem conta para bloquear; o reembolso fica registrado', async () => {
    const t = montar();
    const l = (await t.gerar({ vendida_em: '2026-11-16' })).corpo;
    const r = await reembolsar(t, l.id);
    expect(await json(r)).toMatchObject({ ok: true, conta_bloqueada: false });
    expect(t.licencas()[0]).toMatchObject({ refunded_at: new Date(t.agora()).toISOString(), revoked_at: new Date(t.agora()).toISOString() });
    expect(t.banco.linhas('admin_log').find((x) => x.action === 'reembolsar_licenca')).toMatchObject({ target_account_id: null });
    expect(t.contaDe(B.conta).suspended_at ?? null).toBeNull();
    // a licença revogada não serve mais para cadastrar ninguém
    expect((await t.cadastrar({ licenca: l.licenca })).status).toBe(400);
  });
  it('licença antiga sem data de venda: o prazo conta do dia em que foi gerada', async () => {
    const t = montar();
    const l = (await t.gerar()).corpo;
    const linha = t.licencas().find((x) => x.id === l.id)!;
    linha.sold_on = null;
    linha.created_at = new Date(t.agora() - 7 * DIA).toISOString(); // gerada há 7 dias: último dia
    expect((await reembolsar(t, l.id)).status).toBe(200);
    const t2 = montar();
    const l2 = (await t2.gerar()).corpo;
    const linha2 = t2.licencas().find((x) => x.id === l2.id)!;
    linha2.sold_on = null;
    linha2.created_at = new Date(t2.agora() - 8 * DIA).toISOString();
    expect((await reembolsar(t2, l2.id)).status).toBe(409);
  });
});

describe('J4 fora do prazo: confirmação digitada', () => {
  it('sem a palavra: 409 com o aviso e NADA muda (nem conta, nem licença, nem log)', async () => {
    const t = montar();
    const id = await licencaUsadaPorB(t, '2026-10-01');
    const antes = JSON.stringify(t.banco.tabelas);
    for (const corpo of [CORPO, { ...CORPO, confirmacao: 'sim' }, { ...CORPO, confirmacao: '' }]) {
      const r = await reembolsar(t, id, corpo);
      expect(r.status).toBe(409);
      expect((await json(r)).erro).toMatch(/digite REEMBOLSAR/);
    }
    expect(JSON.stringify(t.banco.tabelas)).toBe(antes);
  });
  it('com a palavra: segue, bloqueia, e o log marca "fora do prazo"', async () => {
    const t = montar();
    const id = await licencaUsadaPorB(t, '2026-10-01');
    const r = await reembolsar(t, id, { ...CORPO, confirmacao: ' reembolsar ' });
    expect(await json(r)).toMatchObject({ ok: true, fora_do_prazo: true, conta_bloqueada: true });
    expect(t.banco.linhas('admin_log').find((x) => x.action === 'reembolsar_licenca')!.detail).toMatchObject({ fora_do_prazo: true, dentro_do_prazo: false });
    expect(t.contaDe(B.conta).suspended_reason).toBe('reembolso');
  });
});

describe('J5 uma vez só, sem corrida e sem nada pela metade', () => {
  it('reembolsar de novo: 409 e nenhum segundo log', async () => {
    const t = montar();
    const id = await licencaUsadaPorB(t, '2026-11-16');
    expect((await reembolsar(t, id)).status).toBe(200);
    const r = await reembolsar(t, id);
    expect(r.status).toBe(409);
    expect((await json(r)).erro).toMatch(/já foi reembolsada/);
    expect(t.banco.linhas('admin_log').filter((x) => x.action === 'reembolsar_licenca')).toHaveLength(1);
  });
  it('dois cliques ao mesmo tempo: um só ganha, um só log', async () => {
    for (let i = 0; i < 5; i++) {
      const t = montar();
      const id = await licencaUsadaPorB(t, '2026-11-16');
      const [r1, r2] = await Promise.all([reembolsar(t, id), reembolsar(t, id)]);
      expect([r1.status, r2.status].sort()).toEqual([200, 409]);
      expect(t.banco.linhas('admin_log').filter((x) => x.action === 'reembolsar_licenca')).toHaveLength(1);
    }
  });
  it('se bloquear a conta falha, o reembolso NÃO fica marcado, a resposta é erro e não há log', async () => {
    const t = montar();
    const id = await licencaUsadaPorB(t, '2026-11-16');
    const original = t.banco.from.bind(t.banco);
    t.banco.from = ((tabela: string) => {
      const q = original(tabela) as unknown as { update: (...a: unknown[]) => unknown };
      if (tabela === 'accounts') q.update = () => { throw new Error('banco fora do ar'); };
      return q;
    }) as unknown as typeof t.banco.from;
    const r = await reembolsar(t, id);
    expect(r.status).toBeGreaterThanOrEqual(500);
    t.banco.from = original as typeof t.banco.from;
    expect(t.licencas().find((l) => l.id === id)!.refunded_at ?? null).toBeNull();
    expect(t.contaDe(B.conta).suspended_at ?? null).toBeNull();
    expect(t.banco.linhas('admin_log').filter((x) => x.action === 'reembolsar_licenca')).toHaveLength(0);
    // e dá para tentar de novo
    expect((await reembolsar(t, id)).status).toBe(200);
  });
  it('conta que já estava suspensa por outro motivo: passa a "reembolso" e o log guarda o motivo anterior', async () => {
    const t = montar();
    const id = await licencaUsadaPorB(t, '2026-11-16');
    Object.assign(t.contaDe(B.conta), { suspended_at: '2026-11-15T10:00:00.000Z', suspended_reason: 'falta de pagamento' });
    await reembolsar(t, id);
    expect(t.contaDe(B.conta).suspended_reason).toBe('reembolso');
    expect(t.banco.linhas('admin_log').find((x) => x.action === 'reembolsar_licenca')!.detail).toMatchObject({ suspensao_anterior: 'falta de pagamento' });
  });
  it('licença de conta de administrador: recusa e não muda nada', async () => {
    const t = montar();
    const id = await licencaUsadaPorB(t, '2026-11-16');
    t.banco.linhas('platform_admins').push({ user_id: B.user });
    const antes = JSON.stringify(t.banco.tabelas);
    expect((await reembolsar(t, id)).status).toBe(409);
    expect(JSON.stringify(t.banco.tabelas)).toBe(antes);
  });
  it('conta já excluída: o reembolso é marcado, sem conta para bloquear', async () => {
    const t = montar();
    const id = await licencaUsadaPorB(t, '2026-11-16');
    t.licencas().find((l) => l.id === id)!.redeemed_account_id = null; // o banco zera ao excluir a conta
    expect(await json(await reembolsar(t, id))).toMatchObject({ ok: true, conta_bloqueada: false });
    expect(t.licencas().find((l) => l.id === id)!.refunded_at).toBeTruthy();
  });
});

describe('J6 a lista de licenças mostra o reembolso', () => {
  it('status "reembolsada", dentro do prazo e quantas outras licenças a conta usou (o bloqueio atinge a conta inteira)', async () => {
    const t = montar();
    const id1 = await licencaUsadaPorB(t, '2026-11-16');
    await licencaUsadaPorB(t, '2026-10-01'); // renovação antiga: a conta tem duas licenças
    let lista = (await json(await t.pedir(A, 'GET', '/admin/licencas'))).licencas as Corpo[];
    expect(lista.find((l) => l.id === id1)).toMatchObject({ status: 'usada', reembolso_dentro_do_prazo: true, outras_na_conta: 1, reembolsada_em: null });
    expect(lista.find((l) => l.id !== id1)).toMatchObject({ reembolso_dentro_do_prazo: false, outras_na_conta: 1 });
    await reembolsar(t, id1);
    lista = (await json(await t.pedir(A, 'GET', '/admin/licencas'))).licencas as Corpo[];
    expect(lista.find((l) => l.id === id1)).toMatchObject({ status: 'reembolsada', outras_na_conta: 1 });
    expect(lista.find((l) => l.id !== id1)).toMatchObject({ outras_na_conta: 0 });
  });
});
