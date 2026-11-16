// Item 4c, H — bônus por chave: plano efetivo, último dia inclusive, um por conta, regra E contra o plano pago,
// renovação com bônus sem gastar a chave, concessão manual e alerta de bônus que não voltou. Nomes citam o critério.
import { describe, expect, it } from 'vitest';
import {
  ajusteCortaBonus,
  bonusVencidoSemVoltar,
  decidirRenovacaoComBonus,
  diasRestantesDoBonus,
  estadoBonus,
  fimDoBonus,
  gravarContaNova,
  MENSAGEM_BONUS_ATIVO,
  MENSAGEM_BONUS_JA_USADO,
  planoEfetivo,
  planoPago,
  planoSuperior,
  validarBonusDaLicenca,
  validarConcessaoBonus,
  validarNovaLicenca,
} from '../src';

const hoje = '2026-11-16';
const meioDia = (dia: string) => Date.parse(`${dia}T15:00:00Z`);
/** Conta Básica com Premium de bônus até 16/12 (inclusive), vencimento em 15/02/2027. */
const emBonus = { planId: 'premium', paidPlanId: 'basico', bonusEndsOn: '2026-12-16', bonusUsedAt: '2026-11-16T15:00:00Z', vencimento: '2027-02-14', nomePlano: 'Básico' };
const semBonus = { planId: 'basico', paidPlanId: null, bonusEndsOn: null, bonusUsedAt: null, vencimento: '2026-12-01', nomePlano: 'Básico' };

describe('H2 último dia do bônus é inclusive (plano efetivo)', () => {
  it('véspera e o próprio último dia: plano do bônus; no dia seguinte: plano pago', () => {
    expect(planoEfetivo(emBonus, '2026-12-15')).toBe('premium');
    expect(planoEfetivo(emBonus, '2026-12-16')).toBe('premium');
    expect(planoEfetivo(emBonus, '2026-12-17')).toBe('basico');
    expect(planoEfetivo(emBonus, '2027-06-01')).toBe('basico');
  });
  it('estado: ativo até o último dia, vencido depois, nenhum sem bônus', () => {
    expect(estadoBonus(emBonus, '2026-12-16')).toBe('ativo');
    expect(estadoBonus(emBonus, '2026-12-17')).toBe('vencido');
    expect(estadoBonus(semBonus, '2099-01-01')).toBe('nenhum');
  });
  it('o plano pago é o mesmo antes e depois do fim do bônus; sem bônus é o próprio plano', () => {
    for (const d of ['2026-11-20', '2026-12-16', '2026-12-17']) expect(planoPago(emBonus, d), d).toBe('basico');
    expect(planoPago(semBonus, hoje)).toBe('basico');
  });
  it('data do bônus quebrada falha fechando: vale o plano pago', () => {
    for (const lixo of [null, undefined, 'lixo', '2026-02-30']) {
      expect(planoEfetivo({ ...emBonus, bonusEndsOn: lixo }, hoje), String(lixo)).toBe('basico');
    }
  });
  it('um bônus de 30 dias começado em 16/11 vai até 16/12 (convenção hoje + dias); 1 dia = até amanhã', () => {
    expect(fimDoBonus('2026-11-16', 30)).toBe('2026-12-16');
    expect(fimDoBonus('2026-11-16', 1)).toBe('2026-11-17');
    expect(fimDoBonus('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('dias restantes: 0 no último dia, null depois e sem bônus', () => {
    expect(diasRestantesDoBonus(emBonus, '2026-12-16')).toBe(0);
    expect(diasRestantesDoBonus(emBonus, '2026-12-09')).toBe(7);
    expect(diasRestantesDoBonus(emBonus, '2026-12-17')).toBeNull();
    expect(diasRestantesDoBonus(semBonus, hoje)).toBeNull();
  });
});

describe('H9 alerta de bônus que não voltou: 2 horas depois da virada', () => {
  it('01:59:59 não alerta; 02:00:00 do dia seguinte ao último dia alerta', () => {
    expect(bonusVencidoSemVoltar(emBonus, Date.parse('2026-12-17T04:59:59Z'))).toBe(false); // 01:59:59 BRT
    expect(bonusVencidoSemVoltar(emBonus, Date.parse('2026-12-17T05:00:00Z'))).toBe(true); // 02:00:00 BRT
  });
  it('no último dia (bônus ativo) nunca alerta; sem bônus nunca alerta; data quebrada alerta', () => {
    expect(bonusVencidoSemVoltar(emBonus, Date.parse('2026-12-17T02:59:00Z'))).toBe(false); // ainda 16/12 em Brasília
    expect(bonusVencidoSemVoltar(semBonus, Date.parse('2030-01-01T00:00:00Z'))).toBe(false);
    expect(bonusVencidoSemVoltar({ ...emBonus, bonusEndsOn: 'lixo' }, meioDia(hoje))).toBe(true);
  });
});

describe('H2 validar o bônus ao gerar a licença', () => {
  const v = (plano: string, dias: number, c: Record<string, unknown>) => validarBonusDaLicenca(plano, dias, c);
  it('sem os dois campos: sem bônus; com um só: erro', () => {
    expect(v('basico', 90, {})).toEqual({ ok: true, valor: null });
    expect(v('basico', 90, { bonus_plano: '', bonus_dias: null })).toEqual({ ok: true, valor: null });
    expect(v('basico', 90, { bonus_plano: 'premium' }).ok).toBe(false);
    expect(v('basico', 90, { bonus_dias: 30 }).ok).toBe(false);
  });
  it('Básico de 90 dias com 30 dias de Premium', () => {
    expect(v('basico', 90, { bonus_plano: 'premium', bonus_dias: 30 })).toEqual({ ok: true, valor: { plano: 'premium', dias: 30 } });
  });
  it('o plano do bônus tem de ser vendável, diferente e superior', () => {
    for (const p of ['basico', 'trial', 'cortesia', 'owner', 'ouro', 7]) expect(v('basico', 90, { bonus_plano: p, bonus_dias: 30 }).ok, String(p)).toBe(false);
    expect(v('premium', 90, { bonus_plano: 'basico', bonus_dias: 30 }).ok).toBe(false); // inferior
    expect(v('premium', 90, { bonus_plano: 'premium', bonus_dias: 30 }).ok).toBe(false); // igual
    expect(v('profissional', 90, { bonus_plano: 'premium', bonus_dias: 30 }).ok).toBe(true);
    expect(planoSuperior('premium', 'trial')).toBe(false);
  });
  it('dias do bônus: de 1 até os dias da licença (limites)', () => {
    expect(v('basico', 90, { bonus_plano: 'premium', bonus_dias: 0 }).ok).toBe(false);
    expect(v('basico', 90, { bonus_plano: 'premium', bonus_dias: 1 }).ok).toBe(true);
    expect(v('basico', 90, { bonus_plano: 'premium', bonus_dias: 90 }).ok).toBe(true);
    expect(v('basico', 90, { bonus_plano: 'premium', bonus_dias: 91 }).ok).toBe(false);
    for (const d of [1.5, '30', NaN, -5]) expect(v('basico', 90, { bonus_plano: 'premium', bonus_dias: d }).ok, String(d)).toBe(false);
  });
  it('o corpo de gerar leva o bônus junto', () => {
    const base = { plano: 'basico', dias: 90, valida_ate: '2026-12-16', rotulo: 'Maria' };
    expect(validarNovaLicenca({ ...base, bonus_plano: 'premium', bonus_dias: 30 }, meioDia(hoje))).toMatchObject({ ok: true, valor: { bonus: { plano: 'premium', dias: 30 } } });
    expect(validarNovaLicenca(base, meioDia(hoje))).toMatchObject({ ok: true, valor: { bonus: null } });
    expect(validarNovaLicenca({ ...base, bonus_plano: 'basico', bonus_dias: 30 }, meioDia(hoje)).ok).toBe(false);
  });
});

describe('H3 cadastro com chave de bônus', () => {
  it('a conta nasce no plano do bônus, com o plano pago, o último dia do bônus e o vencimento do prazo pago', () => {
    expect(gravarContaNova({ plano: 'basico', dias: 90, bonus: { plano: 'premium', dias: 30 } }, hoje)).toEqual({
      vencimento: '2027-02-14',
      gravar: { planId: 'premium', paidPlanId: 'basico', bonusEndsOn: '2026-12-16', iniciaBonus: true },
      bonus: { plano: 'premium', dias: 30, ate: '2026-12-16' },
    });
  });
  it('sem bônus: plano da licença, nada de bônus', () => {
    expect(gravarContaNova({ plano: 'basico', dias: 30 }, hoje)).toEqual({ vencimento: '2026-12-16', gravar: { planId: 'basico', paidPlanId: null, bonusEndsOn: null, iniciaBonus: false }, bonus: null });
  });
  it('bônus inválido que escapou do banco não vira bônus (falha fechando)', () => {
    expect(gravarContaNova({ plano: 'premium', dias: 30, bonus: { plano: 'basico', dias: 10 } }, hoje).bonus).toBeNull();
    expect(gravarContaNova({ plano: 'basico', dias: 30, bonus: { plano: 'premium', dias: 31 } }, hoje).bonus).toBeNull();
  });
});

describe('H4 renovação com bônus', () => {
  const licBonus = { plano: 'basico', dias: 90, bonus: { plano: 'premium', dias: 30 } };
  it('conta que nunca usou bônus: vale, o bônus começa HOJE e fica dentro do novo vencimento', () => {
    const r = decidirRenovacaoComBonus(semBonus, licBonus, hoje);
    expect(r).toMatchObject({ ok: true, vencimento: '2027-03-01', gravar: { planId: 'premium', paidPlanId: 'basico', bonusEndsOn: '2026-12-16', iniciaBonus: true }, bonus: { ate: '2026-12-16' } });
    if (r.ok) expect(r.gravar.bonusEndsOn! <= r.vencimento).toBe(true);
  });
  it('um bônus por conta: com bônus ativo recusa; com bônus já usado (e encerrado) recusa; sem gastar nada', () => {
    const ativo = decidirRenovacaoComBonus(emBonus, licBonus, hoje);
    expect(ativo).toEqual({ ok: false, erro: MENSAGEM_BONUS_ATIVO });
    const usado = decidirRenovacaoComBonus({ ...semBonus, bonusUsedAt: '2026-01-10T12:00:00Z' }, licBonus, hoje);
    expect(usado).toEqual({ ok: false, erro: MENSAGEM_BONUS_JA_USADO });
    expect(MENSAGEM_BONUS_JA_USADO).toMatch(/um por conta/);
  });
  it('bônus vencido que o job ainda não devolveu conta como usado', () => {
    expect(decidirRenovacaoComBonus({ ...emBonus, bonusEndsOn: '2026-11-10' }, licBonus, hoje)).toEqual({ ok: false, erro: MENSAGEM_BONUS_JA_USADO });
  });
  it('bônus_used_at preenchido sozinho (sem estado de bônus) já recusa', () => {
    expect(decidirRenovacaoComBonus({ ...semBonus, bonusUsedAt: '2026-01-10T12:00:00Z' }, licBonus, hoje).ok).toBe(false);
  });
  it('licença com bônus de plano diferente do pago e conta ainda em dia: a regra E recusa antes (não é "bônus usado")', () => {
    const r = decidirRenovacaoComBonus(semBonus, { plano: 'premium', dias: 90, bonus: undefined }, hoje);
    expect(r.ok).toBe(false);
  });
  it('licença com bônus inválido (escapou do banco) é recusada', () => {
    expect(decidirRenovacaoComBonus(semBonus, { plano: 'premium', dias: 30, bonus: { plano: 'basico', dias: 5 } }, hoje).ok).toBe(false);
    expect(decidirRenovacaoComBonus({ ...semBonus, planId: 'premium', nomePlano: 'Premium' }, { plano: 'premium', dias: 30, bonus: { plano: 'premium', dias: 5 } }, hoje).ok).toBe(false);
  });
});

describe('H4 regra E compara com o plano PAGO, nunca com o plano do bônus', () => {
  it('conta Básica em bônus de Premium: licença Premium é de OUTRO plano (o pago é Básico) e recusa até o vencimento', () => {
    const r = decidirRenovacaoComBonus(emBonus, { plano: 'premium', dias: 30 }, hoje);
    expect(r).toEqual({ ok: false, erro: 'Você ainda tem o plano Básico ativo até 14/02. Use esta licença depois dessa data.' });
  });
  it('licença Básica (o plano pago) soma ao vencimento e NÃO tira a conta do bônus', () => {
    const r = decidirRenovacaoComBonus(emBonus, { plano: 'basico', dias: 30 }, hoje);
    expect(r).toMatchObject({ ok: true, vencimento: '2027-03-16', trocaPlano: false, gravar: { planId: 'premium', paidPlanId: 'basico', bonusEndsOn: '2026-12-16', iniciaBonus: false }, bonus: null });
  });
  it('depois do vencimento, qualquer plano vale: o bônus (já vencido) some e a conta vai para o plano da licença', () => {
    const vencida = { ...emBonus, vencimento: '2026-12-20', bonusEndsOn: '2026-12-16' };
    const r = decidirRenovacaoComBonus(vencida, { plano: 'premium', dias: 30 }, '2026-12-21');
    expect(r).toMatchObject({ ok: true, vencimento: '2027-01-20', trocaPlano: true, gravar: { planId: 'premium', paidPlanId: null, bonusEndsOn: null, iniciaBonus: false } });
  });
  it('limite do vencimento com bônus: no dia do vencimento recusa, no dia seguinte aceita', () => {
    const c = { ...emBonus, vencimento: '2026-12-16' };
    expect(decidirRenovacaoComBonus(c, { plano: 'premium', dias: 30 }, '2026-12-16').ok).toBe(false);
    expect(decidirRenovacaoComBonus(c, { plano: 'premium', dias: 30 }, '2026-12-17').ok).toBe(true);
  });
  it('sem a mutação: o plano temporário (Premium) NÃO é o plano que a mensagem cita', () => {
    const r = decidirRenovacaoComBonus(emBonus, { plano: 'profissional', dias: 30 }, hoje);
    expect(r.ok === false && r.erro).toContain('plano Básico');
  });
  it('conta no teste gratuito (sem vencimento) com licença de bônus: vale, e o plano pago vira o da licença', () => {
    const r = decidirRenovacaoComBonus({ planId: 'trial', vencimento: null }, { plano: 'basico', dias: 30, bonus: { plano: 'premium', dias: 10 } }, hoje);
    expect(r).toMatchObject({ ok: true, gravar: { planId: 'premium', paidPlanId: 'basico', bonusEndsOn: '2026-11-26' } });
  });
  it('mesmo plano pago, bônus ativo e vencimento curto: o bônus é cortado no novo vencimento (nunca passa dele)', () => {
    const c = { planId: 'premium', paidPlanId: 'basico', bonusEndsOn: '2027-03-01', bonusUsedAt: 'x', vencimento: null, nomePlano: 'Básico' };
    const r = decidirRenovacaoComBonus(c, { plano: 'basico', dias: 5 }, hoje);
    expect(r).toMatchObject({ ok: true, vencimento: '2026-11-21', gravar: { planId: 'premium', paidPlanId: 'basico', bonusEndsOn: '2026-11-21' } });
  });
  it('conta owner/cortesia continua recusando, com ou sem bônus na licença', () => {
    expect(decidirRenovacaoComBonus({ planId: 'owner', vencimento: null }, { plano: 'basico', dias: 30, bonus: { plano: 'premium', dias: 5 } }, hoje).ok).toBe(false);
  });
});

describe('H7 concessão manual de bônus', () => {
  const conta = { planId: 'basico', paidPlanId: null, bonusEndsOn: null, bonusUsedAt: null, vencimento: '2026-12-31' };
  it('15 dias de Premium numa conta Básica: até hoje + 15', () => {
    expect(validarConcessaoBonus({ plano: 'premium', dias: 15 }, conta, hoje)).toEqual({ ok: true, valor: { plano: 'premium', dias: 15, ate: '2026-12-01' } });
  });
  it('um por conta: já usou, ou tem bônus ativo, ou vencido pendente: recusa', () => {
    expect(validarConcessaoBonus({ plano: 'premium', dias: 5 }, { ...conta, bonusUsedAt: '2026-01-01T00:00:00Z' }, hoje).ok).toBe(false);
    expect(validarConcessaoBonus({ plano: 'premium', dias: 5 }, emBonus, hoje).ok).toBe(false);
  });
  it('não prorroga o vencimento: no limite (dias = dias até o vencimento) vale, um a mais não', () => {
    expect(validarConcessaoBonus({ plano: 'premium', dias: 45 }, conta, hoje).ok).toBe(true); // 16/11 + 45 = 31/12
    const r = validarConcessaoBonus({ plano: 'premium', dias: 46 }, conta, hoje);
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.erro).toContain('no máximo 45 dias');
  });
  it('vence hoje, já venceu ou data quebrada: recusa; sem prazo: aceita', () => {
    expect(validarConcessaoBonus({ plano: 'premium', dias: 1 }, { ...conta, vencimento: hoje }, hoje).ok).toBe(false);
    expect(validarConcessaoBonus({ plano: 'premium', dias: 1 }, { ...conta, vencimento: '2026-11-15' }, hoje).ok).toBe(false);
    expect(validarConcessaoBonus({ plano: 'premium', dias: 1 }, { ...conta, vencimento: 'lixo' }, hoje).ok).toBe(false);
    expect(validarConcessaoBonus({ plano: 'premium', dias: 10 }, { ...conta, vencimento: null }, hoje).ok).toBe(true);
  });
  it('só plano vendável e superior; owner, cortesia e teste gratuito não recebem', () => {
    expect(validarConcessaoBonus({ plano: 'basico', dias: 5 }, conta, hoje).ok).toBe(false);
    expect(validarConcessaoBonus({ plano: 'trial', dias: 5 }, conta, hoje).ok).toBe(false);
    for (const planId of ['owner', 'cortesia', 'trial']) expect(validarConcessaoBonus({ plano: 'premium', dias: 5 }, { ...conta, planId, vencimento: null }, hoje).ok, planId).toBe(false);
  });
  it('dias: inteiro de 1 a 730', () => {
    for (const d of [0, -1, 1.5, '5', 731, null]) expect(validarConcessaoBonus({ plano: 'premium', dias: d }, { ...conta, vencimento: null }, hoje).ok, String(d)).toBe(false);
  });
});

describe('H: ajustar o vencimento não deixa o bônus passar do prazo', () => {
  it('antes do último dia do bônus: recusa; no último dia ou depois: aceita; sem prazo: aceita', () => {
    expect(ajusteCortaBonus(emBonus, '2026-12-15', hoje)).toMatch(/16\/12\/2026/);
    expect(ajusteCortaBonus(emBonus, '2026-12-16', hoje)).toBeNull();
    expect(ajusteCortaBonus(emBonus, '2027-01-01', hoje)).toBeNull();
    expect(ajusteCortaBonus(emBonus, null, hoje)).toBeNull();
    expect(ajusteCortaBonus(semBonus, '2026-11-01', hoje)).toBeNull();
  });
});
