// Item 4c, H — bônus por chave no worker: gerar, cadastro, renovação, regra E contra o plano pago, troca de plano,
// concessão manual, job de devolução e leitura segura do plano efetivo. Banco em memória SEM RLS; Auth falso.
// A conta A é a do administrador (Dono). A conta B é o cliente (Básico, vencimento 01/12/2026, "hoje" = 16/11/2026).

import { diaBrasiliaDe } from '@intelligentflow/core';
import { describe, expect, it } from 'vitest';
import { tick } from '../src/automacoes/agendador';
import { criarJobBonus, encerrarBonusVencidos } from '../src/bonus/job';
import { planoDaConta } from '../src/plano';
import { A, B } from './cenario';
import { esperarErros } from './guardaErros';
import { DIA, montar, T0, type Corpo } from './montarLicencas';

const GERAR_BONUS = { plano: 'basico', dias: 90, valida_ate: '2026-12-16', bonus_plano: 'premium', bonus_dias: 30 };

describe('H11 gerar licença com bônus', () => {
  it('grava o bônus na licença, mostra na lista e põe no log (sem a licença)', async () => {
    const t = montar();
    const { r, corpo } = await t.gerar(GERAR_BONUS);
    expect(r.status).toBe(200);
    expect(corpo.bonus).toEqual({ plano: 'premium', dias: 30 });
    expect(t.licencas()[0]).toMatchObject({ plan_id: 'basico', days: 90, bonus_plan_id: 'premium', bonus_days: 30 });
    const lista = (await (await t.pedir(A, 'GET', '/admin/licencas')).json()) as { licencas: Corpo[] };
    expect(lista.licencas[0]!.bonus).toEqual({ plano: 'premium', dias: 30 });
    expect((t.banco.linhas('admin_log')[0]!.detail as Corpo).bonus).toEqual({ plano: 'premium', dias: 30 });
    expect(JSON.stringify(t.banco.linhas('admin_log'))).not.toContain(corpo.licenca);
  });
  it('sem bônus continua igual (bonus nulo)', async () => {
    const t = montar();
    expect((await t.gerar()).corpo.bonus).toBeNull();
    expect(t.licencas()[0]).toMatchObject({ bonus_plan_id: null, bonus_days: null });
  });
  it('bônus inválido (igual, inferior, maior que o prazo, incompleto): 400 e nada gravado', async () => {
    const t = montar();
    for (const ruim of [{ bonus_plano: 'basico' }, { bonus_plano: 'trial' }, { bonus_dias: 91 }, { bonus_dias: 0 }, { bonus_plano: undefined }, { plano: 'premium', bonus_plano: 'basico' }]) {
      expect((await t.gerar({ ...GERAR_BONUS, ...ruim })).r.status, JSON.stringify(ruim)).toBe(400);
    }
    expect(t.licencas()).toHaveLength(0);
  });
  it('usuário comum não gera licença com bônus', async () => {
    const t = montar();
    expect((await t.pedir(B, 'POST', '/admin/licencas', { ...GERAR_BONUS, valida_ate: '2026-12-16', rotulo: 'x' })).status).toBe(403);
  });
});

describe('H3 cadastro com chave de bônus', () => {
  it('a conta nasce no plano do bônus, com plano pago, último dia, marca de bônus usado e vencimento do prazo pago', async () => {
    const t = montar();
    const l = (await t.gerar(GERAR_BONUS)).corpo;
    const r = await t.cadastrar({ licenca: l.licenca, email: 'promo@exemplo.com' });
    expect(r.status).toBe(200);
    const user = t.auth.usuarios.find((u) => u.email === 'promo@exemplo.com')!;
    const conta = t.banco.linhas('account_members').find((m) => m.user_id === user.id)!.account_id as string;
    expect(t.contaDe(conta)).toMatchObject({ plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: '2026-12-16', plan_expires_on: '2027-02-14', trial_ends_at: null });
    expect(t.contaDe(conta).bonus_used_at).toBe(new Date(T0).toISOString());
    const log = t.banco.linhas('admin_log').find((x) => x.action === 'resgatar_licenca')!;
    expect(log.detail).toMatchObject({ bonus: { plano: 'premium', dias: 30, ate: '2026-12-16' }, origem: 'cadastro' });
  });
  it('licença sem bônus: conta sem nenhum campo de bônus', async () => {
    const t = montar();
    const l = (await t.gerar({ plano: 'basico', dias: 30 })).corpo;
    await t.cadastrar({ licenca: l.licenca, email: 'sem@exemplo.com' });
    const user = t.auth.usuarios.find((u) => u.email === 'sem@exemplo.com')!;
    const conta = t.contaDe(t.banco.linhas('account_members').find((m) => m.user_id === user.id)!.account_id as string);
    expect(conta).toMatchObject({ plan_id: 'basico' });
    expect(conta.paid_plan_id ?? null).toBeNull();
    expect(conta.bonus_used_at ?? null).toBeNull();
  });
});

describe('H4 renovação com bônus', () => {
  it('conta que nunca usou: vale, o bônus começa hoje e fica dentro do novo vencimento', async () => {
    const t = montar();
    const l = (await t.gerar({ plano: 'basico', dias: 30, bonus_plano: 'premium', bonus_dias: 10 })).corpo;
    const r = await t.resgatar(B, l.licenca);
    expect(r.status).toBe(200);
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: '2026-11-26', plan_expires_on: '2026-12-31' });
    expect(t.contaDe(B.conta).bonus_used_at).toBe(new Date(T0).toISOString());
    expect(t.licencas()[0]!.redeemed_account_id).toBe(B.conta);
  });

  it('um bônus por conta: com bônus já usado recusa (409, mensagem em PT-BR) SEM gastar a licença, sem log e sem mexer na conta', async () => {
    const t = montar();
    t.contaDe(B.conta).bonus_used_at = '2026-06-01T12:00:00.000Z'; // já usou um bônus antes (e acabou)
    const l = (await t.gerar({ plano: 'basico', dias: 30, bonus_plano: 'premium', bonus_dias: 10 })).corpo;
    const antes = JSON.stringify(t.contaDe(B.conta));
    const atualizacoesAntes = t.banco.consultas.filter((c) => c.tabela === 'license_keys' && c.op === 'update').length;
    const r = await t.resgatar(B, l.licenca);
    expect(r.status).toBe(409);
    expect((await json(r)).erro).toMatch(/já usou o bônus.*um por conta/);
    // a recusa vem ANTES de reivindicar: a licença nem é tocada (nenhum update na tabela)
    expect(t.banco.consultas.filter((c) => c.tabela === 'license_keys' && c.op === 'update').length).toBe(atualizacoesAntes);
    expect(t.licencas()[0]!.redeemed_at ?? null).toBeNull();
    expect(t.licencas()[0]!.redeemed_account_id ?? null).toBeNull();
    expect(JSON.stringify(t.contaDe(B.conta))).toBe(antes);
    expect(t.banco.linhas('admin_log').filter((x) => x.action === 'resgatar_licenca')).toHaveLength(0);
    // a mesma licença continua servindo para quem nunca usou
    const t2 = montar();
    const l2 = (await t2.gerar({ plano: 'basico', dias: 30, bonus_plano: 'premium', bonus_dias: 10 })).corpo;
    expect((await t2.resgatar(B, l2.licenca)).status).toBe(200);
  });

  it('com bônus em andamento: recusa sem gastar a licença', async () => {
    const t = montar();
    Object.assign(t.contaDe(B.conta), { plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: '2026-11-30', bonus_used_at: '2026-11-10T12:00:00.000Z' });
    const l = (await t.gerar({ plano: 'basico', dias: 30, bonus_plano: 'premium', bonus_dias: 10 })).corpo;
    const r = await t.resgatar(B, l.licenca);
    expect(r.status).toBe(409);
    expect((await json(r)).erro).toMatch(/bônus em andamento/);
    expect(t.licencas()[0]!.redeemed_at ?? null).toBeNull();
  });

  it('duas licenças com bônus resgatadas AO MESMO TEMPO na mesma conta: um só bônus; a perdedora volta a ficar disponível', async () => {
    const t = montar();
    const l1 = (await t.gerar({ plano: 'basico', dias: 30, bonus_plano: 'premium', bonus_dias: 10 })).corpo;
    const l2 = (await t.gerar({ plano: 'basico', dias: 30, bonus_plano: 'premium', bonus_dias: 20 })).corpo;
    const [r1, r2] = await Promise.all([t.resgatar(B, l1.licenca), t.resgatar(B, l2.licenca)]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    expect(t.licencas().filter((l) => l.redeemed_at)).toHaveLength(1);
    expect(t.contaDe(B.conta).plan_expires_on).toBe('2026-12-31'); // só os dias de uma licença
    expect(t.banco.linhas('admin_log').filter((x) => x.action === 'resgatar_licenca')).toHaveLength(1);
  });
});

describe('H4 regra E compara com o plano PAGO (nunca com o do bônus)', () => {
  const emBonus = (t: ReturnType<typeof montar>) =>
    Object.assign(t.contaDe(B.conta), { plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: '2026-12-10', bonus_used_at: '2026-11-10T12:00:00.000Z', plan_expires_on: '2027-01-15' });

  it('licença Premium (plano diferente do pago) antes do vencimento: recusa citando o plano PAGO e sem gastar a licença', async () => {
    const t = montar();
    emBonus(t);
    const l = (await t.gerar({ plano: 'premium', dias: 30 })).corpo;
    const r = await t.resgatar(B, l.licenca);
    expect(r.status).toBe(409);
    expect((await json(r)).erro).toBe('Você ainda tem o plano Básico ativo até 15/01. Use esta licença depois dessa data.');
    expect(t.licencas()[0]!.redeemed_at ?? null).toBeNull();
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'premium', paid_plan_id: 'basico', plan_expires_on: '2027-01-15' });
  });

  it('licença do plano pago (Básico) soma dias e deixa a conta no bônus', async () => {
    const t = montar();
    emBonus(t);
    const l = (await t.gerar({ plano: 'basico', dias: 30 })).corpo;
    expect((await t.resgatar(B, l.licenca)).status).toBe(200);
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: '2026-12-10', plan_expires_on: '2027-02-14' });
  });

  it('bônus vencido que o job ainda não devolveu NÃO impede a regra: o plano pago é o que conta', async () => {
    const t = montar();
    Object.assign(t.contaDe(B.conta), { plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: '2026-11-10', bonus_used_at: '2026-10-01T12:00:00.000Z', plan_expires_on: '2026-12-01' });
    const l = (await t.gerar({ plano: 'premium', dias: 30 })).corpo;
    expect((await t.resgatar(B, l.licenca)).status).toBe(409); // ainda tem o Básico pago até 01/12
  });
});

describe('H6 administrador troca o plano durante o bônus: o bônus acaba, sem plano pago velho', () => {
  it('zera plano pago e fim do bônus, mantém a marca de bônus usado e registra', async () => {
    const t = montar();
    Object.assign(t.contaDe(B.conta), { plan_id: 'profissional', paid_plan_id: 'basico', bonus_ends_on: '2026-12-10', bonus_used_at: '2026-11-10T12:00:00.000Z' });
    const r = await t.pedir(A, 'POST', `/admin/contas/${B.conta}/plano`, { plano: 'premium' });
    expect(r.status).toBe(200);
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'premium', paid_plan_id: null, bonus_ends_on: null, bonus_used_at: '2026-11-10T12:00:00.000Z' });
    const log = t.banco.linhas('admin_log').find((x) => x.action === 'trocar_plano')!;
    expect(log.detail).toMatchObject({ de: 'profissional', para: 'premium', bonus_encerrado: true, plano_pago_antes: 'basico', bonus_ate: '2026-12-10' });
  });
  it('sem bônus, o log não fala em bônus', async () => {
    const t = montar();
    await t.pedir(A, 'POST', `/admin/contas/${B.conta}/plano`, { plano: 'premium' });
    expect(t.banco.linhas('admin_log').find((x) => x.action === 'trocar_plano')!.detail).not.toHaveProperty('bonus_encerrado');
  });
});

describe('H7 concessão manual de bônus', () => {
  it('15 dias de Premium: conta no Premium, plano pago guardado, vale como bônus usado, fica no log', async () => {
    const t = montar();
    const r = await t.pedir(A, 'POST', `/admin/contas/${B.conta}/bonus`, { plano: 'premium', dias: 15 });
    expect(r.status).toBe(200);
    expect(await json(r)).toMatchObject({ ok: true, bonus: { plano: 'premium', dias: 15, ate: '2026-12-01' } });
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: '2026-12-01', plan_expires_on: '2026-12-01' });
    expect(t.contaDe(B.conta).bonus_used_at).toBe(new Date(T0).toISOString());
    expect(t.banco.linhas('admin_log').find((x) => x.action === 'conceder_bonus')).toMatchObject({ actor_user_id: A.user, target_account_id: B.conta });
  });
  it('um por conta: o segundo pedido (e licença com bônus depois dele) é recusado', async () => {
    const t = montar();
    expect((await t.pedir(A, 'POST', `/admin/contas/${B.conta}/bonus`, { plano: 'premium', dias: 5 })).status).toBe(200);
    expect((await t.pedir(A, 'POST', `/admin/contas/${B.conta}/bonus`, { plano: 'premium', dias: 5 })).status).toBe(409);
    const l = (await t.gerar({ plano: 'basico', dias: 30, bonus_plano: 'premium', bonus_dias: 5 })).corpo;
    expect((await t.resgatar(B, l.licenca)).status).toBe(409);
  });
  it('não prorroga o vencimento: 15 dias dentro (vence em 15), 16 recusa', async () => {
    const t = montar();
    expect((await t.pedir(A, 'POST', `/admin/contas/${B.conta}/bonus`, { plano: 'premium', dias: 16 })).status).toBe(409);
    expect(t.contaDe(B.conta).bonus_used_at ?? null).toBeNull();
  });
  it('conta vencida, conta de administrador, usuário comum e conta inexistente', async () => {
    const t = montar({ vencimentoB: '2026-11-10' });
    expect((await t.pedir(A, 'POST', `/admin/contas/${B.conta}/bonus`, { plano: 'premium', dias: 1 })).status).toBe(409);
    expect((await t.pedir(A, 'POST', `/admin/contas/${A.conta}/bonus`, { plano: 'premium', dias: 1 })).status).toBe(409);
    expect((await t.pedir(B, 'POST', `/admin/contas/${B.conta}/bonus`, { plano: 'premium', dias: 1 })).status).toBe(403);
    expect((await t.pedir(A, 'POST', `/admin/contas/00000000-0000-4000-8000-000000000000/bonus`, { plano: 'premium', dias: 1 })).status).toBe(404);
  });
});

describe('H: ajustar o vencimento não pode cortar um bônus ativo', () => {
  it('data antes do último dia do bônus: 409 e nada muda; a partir do último dia: passa', async () => {
    const t = montar();
    Object.assign(t.contaDe(B.conta), { plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: '2026-12-10', bonus_used_at: '2026-11-10T12:00:00.000Z' });
    const r = await t.pedir(A, 'POST', `/admin/contas/${B.conta}/vencimento`, { vencimento: '2026-12-09' });
    expect(r.status).toBe(409);
    expect(t.contaDe(B.conta).plan_expires_on).toBe('2026-12-01');
    expect((await t.pedir(A, 'POST', `/admin/contas/${B.conta}/vencimento`, { vencimento: '2026-12-10' })).status).toBe(200);
  });
});

describe('H8 job de devolução do plano pago', () => {
  const comBonusAte = (t: ReturnType<typeof montar>, ate: string) =>
    Object.assign(t.contaDe(B.conta), { plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: ate, bonus_used_at: '2026-10-01T12:00:00.000Z' });
  const log = (t: ReturnType<typeof montar>) => t.banco.linhas('admin_log').filter((x) => x.action === 'encerrar_bonus');

  it('limite: no último dia (inclusive) NÃO encerra; no dia seguinte encerra', async () => {
    const t = montar();
    comBonusAte(t, '2026-11-16'); // hoje
    expect(await encerrarBonusVencidos(t.banco, T0)).toEqual({ encerradas: 0 });
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: '2026-11-16' });
    expect(await encerrarBonusVencidos(t.banco, T0 + DIA)).toEqual({ encerradas: 1 });
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'basico', paid_plan_id: null, bonus_ends_on: null });
  });
  it('a marca de bônus usado fica, e o log registra de qual plano para qual, sem ator', async () => {
    const t = montar();
    comBonusAte(t, '2026-11-15');
    await encerrarBonusVencidos(t.banco, T0);
    expect(t.contaDe(B.conta).bonus_used_at).toBe('2026-10-01T12:00:00.000Z');
    expect(log(t)).toEqual([expect.objectContaining({ actor_user_id: null, target_account_id: B.conta, detail: expect.objectContaining({ plano_bonus: 'premium', plano_pago: 'basico', bonus_ate: '2026-11-15', origem: 'job' }) })]);
  });
  it('idempotente: a segunda rodada não muda nada nem registra de novo', async () => {
    const t = montar();
    comBonusAte(t, '2026-11-15');
    await encerrarBonusVencidos(t.banco, T0);
    const depois = JSON.stringify(t.banco.tabelas);
    expect(await encerrarBonusVencidos(t.banco, T0)).toEqual({ encerradas: 0 });
    expect(JSON.stringify(t.banco.tabelas)).toBe(depois);
    expect(log(t)).toHaveLength(1);
  });
  it('duas rodadas ao mesmo tempo: a conta é acertada e registrada uma vez só', async () => {
    const t = montar();
    comBonusAte(t, '2026-11-15');
    const r = await Promise.all([encerrarBonusVencidos(t.banco, T0), encerrarBonusVencidos(t.banco, T0)]);
    expect(r.reduce((s, x) => s + x.encerradas, 0)).toBe(1);
    expect(log(t)).toHaveLength(1);
    expect(t.contaDe(B.conta).plan_id).toBe('basico');
  });
  it('não toca em bônus ativo nem em conta sem bônus', async () => {
    const t = montar();
    comBonusAte(t, '2026-11-20');
    await encerrarBonusVencidos(t.banco, T0);
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'premium', paid_plan_id: 'basico' });
    expect(t.contaDe(A.conta)).toMatchObject({ plan_id: 'owner' });
    expect(log(t)).toHaveLength(0);
  });
  it('acerta várias contas de uma vez e escreve o log numa só inserção', async () => {
    const t = montar();
    comBonusAte(t, '2026-11-15');
    for (let i = 0; i < 5; i++) t.banco.linhas('accounts').push({ id: `00000000-0000-4000-8000-00000000010${i}`, plan_id: 'premium', paid_plan_id: 'profissional', bonus_ends_on: '2026-11-01', bonus_used_at: '2026-10-01T12:00:00.000Z' });
    const inserts = () => t.banco.consultas.filter((c) => c.tabela === 'admin_log' && c.op === 'insert').length;
    const antes = inserts();
    expect(await encerrarBonusVencidos(t.banco, T0)).toEqual({ encerradas: 6 });
    expect(inserts() - antes).toBe(1);
    expect(log(t)).toHaveLength(6);
  });
  it('no tick: roda uma vez por hora e de novo na hora seguinte; falha do job não derruba o tick', async () => {
    esperarErros(/\[agendador\] devolução do plano depois do bônus: banco fora/); // a falha injetada é o objeto do teste
    const t = montar();
    comBonusAte(t, '2026-11-15');
    let agora = T0;
    const job = criarJobBonus({ db: t.banco, agora: () => agora });
    expect(await job()).toEqual({ encerradas: 1 });
    comBonusAte(t, '2026-11-15'); // outra conta volta a ficar pendente na mesma hora: o job não repete
    expect(await job()).toBeNull();
    agora = T0 + 3_600_000;
    expect(await job()).toEqual({ encerradas: 1 });
    // o tick chama o job (e sobrevive a um job que falha)
    const chamadas: number[] = [];
    await tick({ db: t.banco, agora: () => agora, enfileirarRodada: async () => undefined, bonus: async () => void chamadas.push(1) });
    await tick({ db: t.banco, agora: () => agora, enfileirarRodada: async () => undefined, bonus: async () => { throw new Error('banco fora'); } });
    expect(chamadas).toHaveLength(1);
  });
});

describe('H10 leitura segura: com o job DESLIGADO, o plano pago volta no dia seguinte ao último dia', () => {
  const premiumNoBonus = (t: ReturnType<typeof montar>, ate: string) =>
    Object.assign(t.contaDe(B.conta), { plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: ate, bonus_used_at: '2026-10-01T12:00:00.000Z' });
  it('planoDaConta: último dia = Premium (sem limites); dia seguinte = Básico (3 grupos), sem rodar job nenhum', async () => {
    const t = montar();
    premiumNoBonus(t, '2026-11-16');
    expect((await planoDaConta(t.banco, B.conta, T0)).max_groups).toBeNull();
    expect((await planoDaConta(t.banco, B.conta, T0 + DIA)).max_groups).toBe(3);
    expect((await planoDaConta(t.banco, B.conta, T0 + DIA)).features).not.toContain('links');
    expect(t.contaDe(B.conta).plan_id).toBe('premium'); // a tabela ainda diz Premium: quem corrige é a leitura
  });
  it('virada em Brasília: 23:59:59 do último dia ainda é Premium; 00:00:00 do seguinte já é o plano pago', async () => {
    const t = montar();
    premiumNoBonus(t, '2026-11-16');
    expect((await planoDaConta(t.banco, B.conta, Date.parse('2026-11-17T02:59:59Z'))).max_groups).toBeNull();
    expect((await planoDaConta(t.banco, B.conta, Date.parse('2026-11-17T03:00:00Z'))).max_groups).toBe(3);
  });
  it('a rota que exige recurso do plano recusa no dia seguinte (a trava HTTP também lê o plano efetivo)', async () => {
    const t = montar();
    premiumNoBonus(t, '2026-11-16');
    t.contaDe(B.conta).plan_expires_on = '2027-02-01';
    expect((await t.pedir(B, 'POST', '/links', { destination_url: 'https://exemplo.com', slug: 'abc' })).status).not.toBe(403);
    t.avancar(DIA);
    expect((await t.pedir(B, 'POST', '/links', { destination_url: 'https://exemplo.com', slug: 'abc' })).status).toBe(403);
  });
  it('GET /assinatura já mostra o plano pago no dia seguinte', async () => {
    const t = montar();
    premiumNoBonus(t, '2026-11-16');
    t.contaDe(B.conta).plan_expires_on = '2027-02-01';
    expect((await json(await t.pedir(B, 'GET', '/assinatura'))).assinatura).toMatchObject({ plano_id: 'premium', plano: 'Premium' });
    t.avancar(DIA);
    expect((await json(await t.pedir(B, 'GET', '/assinatura'))).assinatura).toMatchObject({ plano_id: 'basico', plano: 'Básico' });
    expect(diaBrasiliaDe(t.agora())).toBe('2026-11-17');
  });
});

describe('H9/H11 /admin: bônus na lista e alerta de bônus que não voltou', () => {
  it('lista mostra o plano efetivo, o pago e o bônus; bônus ativo não alerta', async () => {
    const t = montar();
    Object.assign(t.contaDe(B.conta), { plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: '2026-12-10', bonus_used_at: '2026-11-10T12:00:00.000Z' });
    const corpo = await json(await t.pedir(A, 'GET', '/admin/contas'));
    const b = corpo.contas.find((x: Corpo) => x.id === B.conta);
    expect(b).toMatchObject({ plano: 'premium', plano_pago: 'basico', plano_pago_nome: 'Básico', bonus: { estado: 'ativo', ate: '2026-12-10', sem_voltar: false }, bonus_usado: true });
    expect(corpo.alertas.bonus_vencido_sem_voltar).toBe(0);
  });
  it('bônus vencido e job parado há mais de 2 h: alerta, e a lista já mostra o plano PAGO', async () => {
    const t = montar();
    Object.assign(t.contaDe(B.conta), { plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: '2026-11-15', bonus_used_at: '2026-11-01T12:00:00.000Z' });
    const corpo = await json(await t.pedir(A, 'GET', '/admin/contas'));
    expect(corpo.alertas.bonus_vencido_sem_voltar).toBe(1);
    expect(corpo.contas.find((x: Corpo) => x.id === B.conta)).toMatchObject({ plano: 'basico', bonus: { estado: 'vencido', sem_voltar: true } });
  });
  it('depois que o job roda, o alerta some', async () => {
    const t = montar();
    Object.assign(t.contaDe(B.conta), { plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: '2026-11-15', bonus_used_at: '2026-11-01T12:00:00.000Z' });
    await encerrarBonusVencidos(t.banco, T0);
    expect((await json(await t.pedir(A, 'GET', '/admin/contas'))).alertas.bonus_vencido_sem_voltar).toBe(0);
  });
});

/** Roda `antes` no instante exato em que o worker vai gravar em `accounts` (uma só vez): simula a corrida entre a leitura e a gravação. */
function antesDoUpdateEmAccounts(t: ReturnType<typeof montar>, antes: () => void) {
  const original = t.banco.from.bind(t.banco);
  let feito = false;
  t.banco.from = ((tabela: string) => {
    const q = original(tabela) as unknown as { update: (...a: unknown[]) => unknown };
    if (tabela !== 'accounts') return q;
    const update = q.update.bind(q);
    q.update = (...a: unknown[]) => {
      if (!feito) {
        feito = true;
        antes();
      }
      return update(...a);
    };
    return q;
  }) as unknown as typeof t.banco.from;
}

describe('corridas entre a leitura e a gravação (as guardas dos updates)', () => {
  const emBonus = (t: ReturnType<typeof montar>, ate = '2026-12-10') =>
    Object.assign(t.contaDe(B.conta), { plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: ate, bonus_used_at: '2026-10-01T12:00:00.000Z', plan_expires_on: '2027-01-15' });

  it('job: o administrador troca o plano (encerra o bônus) no instante da gravação: o job não desfaz a escolha dele', async () => {
    const t = montar();
    emBonus(t, '2026-11-15');
    antesDoUpdateEmAccounts(t, () => Object.assign(t.contaDe(B.conta), { plan_id: 'premium', paid_plan_id: null, bonus_ends_on: null })); // admin pôs Premium de verdade
    expect(await encerrarBonusVencidos(t.banco, T0)).toEqual({ encerradas: 0 });
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'premium', paid_plan_id: null });
    expect(t.banco.linhas('admin_log').filter((x) => x.action === 'encerrar_bonus')).toHaveLength(0);
  });

  it('job: o bônus é estendido no instante da gravação (último dia passa a ser futuro): o job não encerra', async () => {
    const t = montar();
    emBonus(t, '2026-11-15');
    antesDoUpdateEmAccounts(t, () => void (t.contaDe(B.conta).bonus_ends_on = '2026-12-20'));
    expect(await encerrarBonusVencidos(t.banco, T0)).toEqual({ encerradas: 0 });
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: '2026-12-20' });
  });

  it('renovação: o administrador encerra o bônus (Premium de verdade) entre a leitura e a gravação: a renovação não ressuscita o bônus; a licença é devolvida', async () => {
    const t = montar();
    emBonus(t);
    const l = (await t.gerar({ plano: 'basico', dias: 30 })).corpo.licenca;
    antesDoUpdateEmAccounts(t, () => Object.assign(t.contaDe(B.conta), { plan_id: 'premium', paid_plan_id: null, bonus_ends_on: null }));
    const r = await t.resgatar(B, l);
    expect(r.status).toBe(409); // agora o plano pago é Premium até 15/01: licença Básica é de outro plano
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'premium', paid_plan_id: null, bonus_ends_on: null, plan_expires_on: '2027-01-15' });
    expect(t.licencas()[0]!.redeemed_at ?? null).toBeNull();
  });

  it('renovação com bônus: a marca de bônus usado aparece entre a leitura e a gravação (só ela muda): um só bônus, a licença é devolvida', async () => {
    const t = montar();
    const l = (await t.gerar({ plano: 'basico', dias: 30, bonus_plano: 'premium', bonus_dias: 10 })).corpo.licenca;
    antesDoUpdateEmAccounts(t, () => void (t.contaDe(B.conta).bonus_used_at = '2026-11-16T14:59:00.000Z'));
    const r = await t.resgatar(B, l);
    expect(r.status).toBe(409);
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'basico', plan_expires_on: '2026-12-01' });
    expect(t.contaDe(B.conta).paid_plan_id ?? null).toBeNull();
    expect(t.licencas()[0]!.redeemed_at ?? null).toBeNull();
  });

  it('concessão manual: a marca de bônus usado aparece entre a leitura e a gravação: 409 e nada muda', async () => {
    const t = montar();
    antesDoUpdateEmAccounts(t, () => void (t.contaDe(B.conta).bonus_used_at = '2026-11-16T14:59:00.000Z'));
    const r = await t.pedir(A, 'POST', `/admin/contas/${B.conta}/bonus`, { plano: 'premium', dias: 5 });
    expect(r.status).toBe(409);
    expect(t.contaDe(B.conta)).toMatchObject({ plan_id: 'basico' });
    expect(t.banco.linhas('admin_log').filter((x) => x.action === 'conceder_bonus')).toHaveLength(0);
  });
});

async function json(r: Response): Promise<Corpo> {
  return (await r.json()) as Corpo;
}
