// Item 4c, I — o que o worker devolve para a tela do bônus: confirmação no cadastro e ao colar a chave, faixa e aviso reforçado
// em GET /assinatura. Os textos e as datas são do core (testados lá); aqui se confere a ligação e o que NÃO vaza.
import { describe, expect, it } from 'vitest';
import { B } from './cenario';
import { DIA, montar, type Corpo } from './montarLicencas';

const COM_BONUS = { plano: 'basico', dias: 90, valida_ate: '2026-12-16', bonus_plano: 'premium', bonus_dias: 30 };
const json = async (r: Response) => (await r.json()) as Corpo;

describe('I1 confirmação do bônus', () => {
  it('cadastro: a resposta traz o texto com as datas reais e nenhum segredo', async () => {
    const t = montar();
    const l = (await t.gerar(COM_BONUS)).corpo;
    const r = await t.cadastrar({ licenca: l.licenca });
    const corpo = await json(r);
    expect(corpo.aviso_bonus).toBe('Plano Básico ativado, com Premium grátis até 16/12. Depois dessa data a conta volta para o Básico.');
    expect(JSON.stringify(corpo)).not.toContain(l.licenca);
  });
  it('colar a chave (renovação): confirmação com a data do último dia do bônus', async () => {
    const t = montar();
    const l = (await t.gerar({ plano: 'basico', dias: 30, bonus_plano: 'premium', bonus_dias: 10 })).corpo;
    const corpo = await json(await t.resgatar(B, l.licenca));
    expect(corpo.aviso_bonus).toBe('Plano Básico ativado, com Premium grátis até 26/11. Depois dessa data a conta volta para o Básico.');
    expect(corpo.assinatura.bonus).toMatchObject({ plano_bonus: 'Premium', plano_pago: 'Básico', ate: '2026-11-26', dias_restantes: 10, aviso: null });
  });
  it('licença sem bônus: nenhuma chave de bônus na resposta (formato antigo preservado)', async () => {
    const t = montar();
    const l = (await t.gerar({ plano: 'basico', dias: 30 })).corpo;
    const corpo = await json(await t.resgatar(B, l.licenca));
    expect(corpo).not.toHaveProperty('aviso_bonus');
    expect(corpo.assinatura.bonus).toBeNull();
  });
});

describe('I2/I3 GET /assinatura durante o bônus', () => {
  const emBonus = (t: ReturnType<typeof montar>, ate: string) =>
    Object.assign(t.contaDe(B.conta), { plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: ate, bonus_used_at: '2026-11-01T12:00:00.000Z', plan_expires_on: '2027-02-01' });

  it('faixa fixa com a data; o aviso reforçado só aparece nos últimos 7 dias e lista o que se perde (calculado dos planos do banco)', async () => {
    const t = montar();
    emBonus(t, '2026-12-16'); // faltam 30 dias
    let a = (await json(await t.pedir(B, 'GET', '/assinatura'))).assinatura;
    expect(a.bonus).toMatchObject({ texto_faixa: 'Premium promocional até 16/12. Depois volta para o Básico.', dias_restantes: 30, aviso: null });
    t.avancar(23 * DIA); // 09/12: 7 dias
    a = (await json(await t.pedir(B, 'GET', '/assinatura'))).assinatura;
    expect(a.bonus.dias_restantes).toBe(7);
    expect(a.bonus.aviso.titulo).toBe('Faltam 7 dias para o Premium promocional acabar.');
    expect(a.bonus.aviso.perdas).toContain('Links inteligentes (recurso do plano Premium)');
    expect(a.bonus.aviso.perdas).toContain('Grupos de disparo: de ilimitado para 3 grupos');
  });
  it('um recurso que o plano pago passa a ter some da lista (a lista vem dos planos, não de um texto fixo)', async () => {
    const t = montar();
    emBonus(t, '2026-11-20');
    t.banco.linhas('plans').find((p) => p.id === 'basico')!.features = ['links'];
    const a = (await json(await t.pedir(B, 'GET', '/assinatura'))).assinatura;
    expect(a.bonus.aviso.perdas.some((p: string) => p.startsWith('Links'))).toBe(false);
    expect(a.bonus.aviso.perdas.some((p: string) => p.startsWith('Campanhas'))).toBe(true);
  });
  it('no último dia ainda mostra; no dia seguinte a faixa some e o plano é o pago (mesmo com o job desligado)', async () => {
    const t = montar();
    emBonus(t, '2026-11-16');
    const hoje = (await json(await t.pedir(B, 'GET', '/assinatura'))).assinatura;
    expect(hoje.bonus).toMatchObject({ dias_restantes: 0, aviso: { titulo: 'Hoje é o último dia do Premium promocional.' } });
    t.avancar(DIA);
    const amanha = (await json(await t.pedir(B, 'GET', '/assinatura'))).assinatura;
    expect(amanha.bonus).toBeNull();
    expect(amanha).toMatchObject({ plano_id: 'basico', plano: 'Básico' });
  });
  it('conta sem bônus: bonus nulo', async () => {
    const t = montar();
    expect((await json(await t.pedir(B, 'GET', '/assinatura'))).assinatura.bonus).toBeNull();
  });
});
