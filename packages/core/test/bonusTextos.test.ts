// Item 4c, I — avisos da promoção: datas e textos (nomes citam o critério).
import { describe, expect, it } from 'vitest';
import { avisoFimDoBonus, DIAS_AVISO_FIM_DO_BONUS, perdasAoVoltar, ROTULO_RECURSO, situacaoBonus, textoBonusAtivado, textoFaixaBonus, type PlanoParaComparar } from '../src';

const basico: PlanoParaComparar = { id: 'basico', nome: 'Básico', features: [], max_groups: 3, max_marketplaces: 3, max_dispatches_day: 50, min_interval_min: 60 };
const premium: PlanoParaComparar = {
  id: 'premium',
  nome: 'Premium',
  features: ['transmissao', 'monitoramento', 'links', 'paginas_ponte', 'campanhas'],
  max_groups: null,
  max_marketplaces: null,
  max_dispatches_day: null,
  min_interval_min: 15,
};
const profissional: PlanoParaComparar = { id: 'profissional', nome: 'Profissional', features: ['transmissao', 'monitoramento'], max_groups: 10, max_marketplaces: 4, max_dispatches_day: null, min_interval_min: 15 };
const planos = [basico, profissional, premium];

describe('I1 confirmação ao colar a chave e no cadastro', () => {
  it('com datas reais, no formato pedido', () => {
    expect(textoBonusAtivado('Básico', 'Premium', '2026-12-16')).toBe('Plano Básico ativado, com Premium grátis até 16/12. Depois dessa data a conta volta para o Básico.');
    expect(textoBonusAtivado('Profissional', 'Premium', '2027-01-05')).toBe('Plano Profissional ativado, com Premium grátis até 05/01. Depois dessa data a conta volta para o Profissional.');
  });
});

describe('I2 faixa fixa durante o bônus', () => {
  it('"Premium promocional até DD/MM. Depois volta para o Básico."', () => {
    expect(textoFaixaBonus('Básico', 'Premium', '2026-12-16')).toBe('Premium promocional até 16/12. Depois volta para o Básico.');
  });
});

describe('I3 o que a conta perde é CALCULADO pela diferença entre os planos', () => {
  it('Premium → Básico: recursos que o Básico não tem e limites que ficam menores', () => {
    expect(perdasAoVoltar(premium, basico)).toEqual([
      'Transmissão (recurso do plano Premium)',
      'Monitoramento de grupos (recurso do plano Premium)',
      'Links inteligentes (recurso do plano Premium)',
      'Páginas ponte (recurso do plano Premium)',
      'Campanhas (recurso do plano Premium)',
      'Grupos de disparo: de ilimitado para 3 grupos',
      'Lojas conectadas: de ilimitado para 3 lojas',
      'Posts por dia: de ilimitado para 50',
      'Intervalo mínimo entre rodadas: de 15 min para 1 h',
    ]);
  });
  it('Premium → Profissional: só links, páginas ponte, campanhas e os limites que mudam (posts por dia ilimitado nos dois: nada)', () => {
    expect(perdasAoVoltar(premium, profissional)).toEqual([
      'Links inteligentes (recurso do plano Premium)',
      'Páginas ponte (recurso do plano Premium)',
      'Campanhas (recurso do plano Premium)',
      'Grupos de disparo: de ilimitado para 10 grupos',
      'Lojas conectadas: de ilimitado para 4 lojas',
    ]);
  });
  it('a lista muda se o plano muda (nada escrito à mão): tirar um recurso do Básico ou dar um a ele altera a lista', () => {
    const comLinks = { ...basico, features: ['links'] };
    expect(perdasAoVoltar(premium, comLinks).some((p) => p.startsWith('Links'))).toBe(false);
    expect(perdasAoVoltar(premium, basico).some((p) => p.startsWith('Links'))).toBe(true);
    expect(perdasAoVoltar(premium, { ...basico, max_groups: 7 })).toContain('Grupos de disparo: de ilimitado para 7 grupos');
  });
  it('planos iguais ou pago maior no limite: nada a perder', () => {
    expect(perdasAoVoltar(premium, premium)).toEqual([]);
    expect(perdasAoVoltar(basico, premium)).toEqual([]);
  });
  it('limite que só difere para menos aparece; 1 grupo no singular; recurso desconhecido usa o próprio nome', () => {
    expect(perdasAoVoltar({ ...basico, max_groups: 5 }, { ...basico, max_groups: 1 })).toEqual(['Grupos de disparo: de 5 grupos para 1 grupo']);
    expect(perdasAoVoltar({ ...basico, features: ['novo_recurso'] }, basico)).toEqual(['novo_recurso (recurso do plano Básico)']);
  });
  it('todo recurso do tipo PlanFeature tem rótulo', () => {
    expect(Object.keys(ROTULO_RECURSO).sort()).toEqual(['campanhas', 'links', 'monitoramento', 'paginas_ponte', 'transmissao']);
  });
});

describe('I3 aviso reforçado nos últimos 7 dias', () => {
  const aviso = (d: number | null) => avisoFimDoBonus(d, 'Básico', 'Premium', '2026-12-16', ['Links inteligentes (recurso do plano Premium)']);
  it('janela: 7 dias dentro, 8 fora; último dia (0) dentro; negativo e nulo fora', () => {
    expect(DIAS_AVISO_FIM_DO_BONUS).toBe(7);
    expect(aviso(7)).not.toBeNull();
    expect(aviso(8)).toBeNull();
    expect(aviso(0)).not.toBeNull();
    expect(aviso(-1)).toBeNull();
    expect(aviso(null)).toBeNull();
  });
  it('títulos no singular, plural e último dia', () => {
    expect(aviso(0)!.titulo).toBe('Hoje é o último dia do Premium promocional.');
    expect(aviso(1)!.titulo).toBe('Falta 1 dia para o Premium promocional acabar.');
    expect(aviso(5)!.titulo).toBe('Faltam 5 dias para o Premium promocional acabar.');
  });
  it('o texto cita a data real e a lista do que se perde vai junto', () => {
    const a = aviso(3)!;
    expect(a.texto).toContain('16/12');
    expect(a.texto).toContain('volta para o Básico');
    expect(a.perdas).toEqual(['Links inteligentes (recurso do plano Premium)']);
  });
  it('sem nada a perder, o texto não promete lista', () => {
    const a = avisoFimDoBonus(2, 'Profissional', 'Premium', '2026-12-16', [])!;
    expect(a.perdas).toEqual([]);
    expect(a.texto).toBe('Depois de 16/12 a conta volta para o Profissional.');
  });
});

describe('I4 situação do bônus para a tela', () => {
  const conta = { planId: 'premium', paidPlanId: 'basico', bonusEndsOn: '2026-12-16', bonusUsedAt: '2026-11-16T15:00:00Z' };
  it('durante o bônus: faixa e dias restantes; aviso só a partir de 7 dias do fim', () => {
    const s = situacaoBonus(conta, '2026-11-20', planos)!;
    expect(s).toMatchObject({ plano_bonus: 'Premium', plano_pago: 'Básico', ate: '2026-12-16', dias_restantes: 26, texto_faixa: 'Premium promocional até 16/12. Depois volta para o Básico.', aviso: null });
    expect(situacaoBonus(conta, '2026-12-09', planos)!.aviso).not.toBeNull(); // 7 dias
    expect(situacaoBonus(conta, '2026-12-08', planos)!.aviso).toBeNull(); // 8 dias
  });
  it('no último dia ainda aparece (0 dias); no dia seguinte não aparece mais', () => {
    expect(situacaoBonus(conta, '2026-12-16', planos)).toMatchObject({ dias_restantes: 0, aviso: { titulo: 'Hoje é o último dia do Premium promocional.' } });
    expect(situacaoBonus(conta, '2026-12-17', planos)).toBeNull();
  });
  it('sem bônus, ou sem a linha de algum plano para dar nome: null (nada de plano errado na tela)', () => {
    expect(situacaoBonus({ planId: 'basico' }, '2026-11-20', planos)).toBeNull();
    expect(situacaoBonus(conta, '2026-11-20', [basico])).toBeNull();
    expect(situacaoBonus(conta, '2026-11-20', [premium])).toBeNull();
  });
});
