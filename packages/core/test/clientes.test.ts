// Item 4c, K — gestão de clientes: ficha, busca, filtros, ordem, alertas e histórico (puro). Nomes citam o critério.
import { describe, expect, it } from 'vitest';
import {
  calcularAlertas,
  camposAlterados,
  contaCasaBusca,
  descreverHistorico,
  filtrarClientes,
  FICHA_VAZIA,
  ordenarClientes,
  validarFicha,
  vencendoEmBreve,
  type LinhaCliente,
} from '../src';

const hoje = '2026-11-16';
const meioDia = Date.parse('2026-11-16T15:00:00Z');
const base: LinhaCliente = {
  id: 'x',
  nome: 'Conta',
  email: null,
  plano: 'basico',
  criada_em: '2026-10-01T12:00:00Z',
  ultimo_login: null,
  vencimento: '2026-12-31',
  assinatura: { estado: 'ativa', sem_prazo: false },
  suspensa: false,
  administrador: false,
  bonus: null,
  ficha: null,
};
const conta = (extra: Partial<LinhaCliente>): LinhaCliente => ({ ...base, ...extra });

describe('K6 ficha do cliente', () => {
  it('limpa, aparando e guardando o WhatsApp só em dígitos; campo vazio vira nulo', () => {
    expect(validarFicha({ nome: '  Maria Souza ', whatsapp: '+55 (24) 99951-2371', email_contato: ' MARIA@Exemplo.com ', origem: 'Indicação', notas: '' })).toEqual({
      ok: true,
      valor: { nome: 'Maria Souza', whatsapp: '5524999512371', email_contato: 'maria@exemplo.com', origem: 'Indicação', notas: null },
    });
    expect(validarFicha({})).toEqual({ ok: true, valor: FICHA_VAZIA });
    expect(validarFicha(null)).toEqual({ ok: true, valor: FICHA_VAZIA });
  });
  it('limites: nome 120, origem 80, notas 2000, WhatsApp de 10 a 15 números', () => {
    expect(validarFicha({ nome: 'x'.repeat(120) }).ok).toBe(true);
    expect(validarFicha({ nome: 'x'.repeat(121) }).ok).toBe(false);
    expect(validarFicha({ origem: 'x'.repeat(80) }).ok).toBe(true);
    expect(validarFicha({ origem: 'x'.repeat(81) }).ok).toBe(false);
    expect(validarFicha({ notas: 'x'.repeat(2000) }).ok).toBe(true);
    expect(validarFicha({ notas: 'x'.repeat(2001) }).ok).toBe(false);
    expect(validarFicha({ whatsapp: '1'.repeat(10) }).ok).toBe(true);
    expect(validarFicha({ whatsapp: '1'.repeat(9) }).ok).toBe(false);
    expect(validarFicha({ whatsapp: '1'.repeat(15) }).ok).toBe(true);
    expect(validarFicha({ whatsapp: '1'.repeat(16) }).ok).toBe(false);
    expect(validarFicha({ whatsapp: 'sem número' }).ok).toBe(false);
  });
  it('e-mail de contato inválido e tipos errados são recusados', () => {
    expect(validarFicha({ email_contato: 'sem-arroba' }).ok).toBe(false);
    for (const campo of ['nome', 'whatsapp', 'email_contato', 'origem', 'notas']) expect(validarFicha({ [campo]: 5 }).ok, campo).toBe(false);
  });
  it('quais campos mudaram (só os nomes, nunca o dado)', () => {
    const antes = { ...FICHA_VAZIA, nome: 'Ana', whatsapp: '5524999512371' };
    expect(camposAlterados(antes, { ...antes, notas: 'vip' })).toEqual(['notas']);
    expect(camposAlterados(null, { ...FICHA_VAZIA, nome: 'Ana' })).toEqual(['nome']);
    expect(camposAlterados(antes, antes)).toEqual([]);
  });
});

describe('K2 busca por nome, e-mail e WhatsApp', () => {
  const maria = conta({ nome: 'Loja da Maria', email: 'maria.login@exemplo.com', ficha: { nome: 'Maria Souza', whatsapp: '5524999512371', email_contato: 'contato@maria.com', origem: null, notas: null } });
  it('nome da conta e da ficha, sem diferença de maiúscula nem de acento', () => {
    for (const q of ['maria', 'MARIA', 'souza', 'loja da', 'Mária']) expect(contaCasaBusca(maria, q), q).toBe(true);
    expect(contaCasaBusca(maria, 'joão')).toBe(false);
    expect(contaCasaBusca(conta({ nome: 'José Antônio' }), 'jose antonio')).toBe(true); // acento no dado, sem acento na busca
  });
  it('e-mail de login e de contato', () => {
    expect(contaCasaBusca(maria, 'maria.login@')).toBe(true);
    expect(contaCasaBusca(maria, 'contato@maria')).toBe(true);
    expect(contaCasaBusca(maria, 'outro@')).toBe(false);
  });
  it('WhatsApp por pedaço, com ou sem formatação; letras junto de números não casam com o telefone', () => {
    for (const q of ['99951', '(24) 99951-2371', '+55 24 99951 2371', '2371']) expect(contaCasaBusca(maria, q), q).toBe(true);
    expect(contaCasaBusca(maria, '12')).toBe(false); // menos de 3 dígitos
    expect(contaCasaBusca(maria, 'ana2371')).toBe(false);
    expect(contaCasaBusca(maria, '9999999')).toBe(false);
  });
  it('busca vazia casa tudo; conta sem ficha só casa por nome e e-mail', () => {
    expect(contaCasaBusca(base, '   ')).toBe(true);
    expect(contaCasaBusca(base, '99951')).toBe(false);
  });
});

describe('K2/K5 vencendo em 7 dias: 7 dentro, 8 fora', () => {
  const v = (venc: string | null, extra: Partial<LinhaCliente> = {}) => vencendoEmBreve(conta({ vencimento: venc, ...extra }), hoje);
  it('limites', () => {
    expect(v('2026-11-16')).toBe(true); // vence hoje
    expect(v('2026-11-23')).toBe(true); // hoje + 7
    expect(v('2026-11-24')).toBe(false); // hoje + 8
    expect(v('2026-11-15')).toBe(false); // já venceu (carência)
  });
  it('sem prazo, em carência, bloqueada e data quebrada nunca "vencem em breve"', () => {
    expect(v(null, { assinatura: { estado: 'ativa', sem_prazo: true } })).toBe(false);
    expect(v('2026-11-20', { assinatura: { estado: 'carencia', sem_prazo: false } })).toBe(false);
    expect(v('lixo')).toBe(false);
  });
});

describe('K2 filtros e plano', () => {
  const lista = [
    conta({ id: 'a', plano: 'basico', vencimento: '2026-11-20' }),
    conta({ id: 'b', plano: 'premium', suspensa: true }),
    conta({ id: 'c', plano: 'premium', bonus: { estado: 'ativo', ate: '2026-12-01', sem_voltar: false } }),
    conta({ id: 'd', plano: 'basico', assinatura: { estado: 'bloqueada', sem_prazo: false }, vencimento: '2026-10-01' }),
    conta({ id: 'e', plano: 'owner', assinatura: { estado: 'ativa', sem_prazo: true }, vencimento: null }),
  ];
  const ids = (p: Parameters<typeof filtrarClientes>[1]) => filtrarClientes(lista, p, hoje).map((c) => c.id);
  it('cada filtro devolve só o que promete', () => {
    expect(ids({ filtro: 'vencendo_7d' })).toEqual(['a']);
    expect(ids({ filtro: 'suspensas' })).toEqual(['b']);
    expect(ids({ filtro: 'em_bonus' })).toEqual(['c']);
    expect(ids({ filtro: 'bloqueadas' })).toEqual(['d']);
    expect(ids({})).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
  it('plano e filtro se combinam; bônus vencido não conta como "em bônus"', () => {
    expect(ids({ plano: 'premium' })).toEqual(['b', 'c']);
    expect(ids({ plano: 'premium', filtro: 'em_bonus' })).toEqual(['c']);
    expect(ids({ plano: 'basico', filtro: 'suspensas' })).toEqual([]);
    expect(filtrarClientes([conta({ bonus: { estado: 'vencido', ate: '2026-11-01', sem_voltar: true } })], { filtro: 'em_bonus' }, hoje)).toEqual([]);
  });
  it('conta sem prazo nunca aparece em "bloqueadas"', () => {
    expect(filtrarClientes([conta({ assinatura: { estado: 'bloqueada', sem_prazo: true } })], { filtro: 'bloqueadas' }, hoje)).toEqual([]);
  });
});

describe('K2 ordenação', () => {
  const l = [
    conta({ id: 'sem-prazo', vencimento: null, assinatura: { estado: 'ativa', sem_prazo: true }, criada_em: '2026-01-01T00:00:00Z', ultimo_login: null }),
    conta({ id: 'longe', vencimento: '2027-05-01', criada_em: '2026-03-01T00:00:00Z', ultimo_login: '2026-11-01T00:00:00Z' }),
    conta({ id: 'perto', vencimento: '2026-11-18', criada_em: '2026-05-01T00:00:00Z', ultimo_login: '2026-11-15T00:00:00Z' }),
    conta({ id: 'quebrada', vencimento: 'lixo', criada_em: 'lixo', ultimo_login: 'lixo' }),
  ];
  const ids = (o: Parameters<typeof ordenarClientes>[1]) => ordenarClientes(l, o).map((c) => c.id);
  it('vencimento: o que vence primeiro vem primeiro; sem prazo e data quebrada por último, na ordem original', () => {
    expect(ids('vencimento')).toEqual(['perto', 'longe', 'sem-prazo', 'quebrada']);
  });
  it('criada em: a mais nova primeiro', () => {
    expect(ids('criada_em')).toEqual(['perto', 'longe', 'sem-prazo', 'quebrada']);
  });
  it('último acesso: o mais recente primeiro; quem nunca entrou (ou dado quebrado) por último', () => {
    expect(ids('ultimo_acesso')).toEqual(['perto', 'longe', 'sem-prazo', 'quebrada']);
  });
  it('não altera a lista original', () => {
    const copia = l.map((c) => c.id);
    ordenarClientes(l, 'vencimento');
    expect(l.map((c) => c.id)).toEqual(copia);
  });
});

describe('K5 alertas do topo (sobre todas as contas, administrador fora)', () => {
  it('conta cada tipo; bônus terminando: 3 dias dentro, 4 fora', () => {
    const bonusEm = (ate: string) => conta({ bonus: { estado: 'ativo', ate, sem_voltar: false } });
    const a = calcularAlertas(
      [
        conta({ vencimento: '2026-11-20' }),
        conta({ vencimento: '2026-11-23' }), // +7 dentro
        conta({ vencimento: '2026-11-24' }), // +8 fora
        conta({ bonus: { estado: 'vencido', ate: '2026-11-10', sem_voltar: true } }),
        conta({ assinatura: { estado: 'bloqueada', sem_prazo: false } }),
        conta({ assinatura: { estado: 'bloqueada', sem_prazo: true } }),
        bonusEm('2026-11-16'), // último dia: dentro
        bonusEm('2026-11-19'), // 3 dias: dentro
        bonusEm('2026-11-20'), // 4 dias: fora
        conta({ administrador: true, vencimento: '2026-11-17', assinatura: { estado: 'bloqueada', sem_prazo: false } }),
      ],
      meioDia,
    );
    expect(a).toEqual({ vencendo_7d: 2 /* 20/11 e 23/11; 24/11 (+8) fica fora; as demais vencem em 31/12 */, bonus_vencido_sem_voltar: 1, bloqueadas: 1, bonus_terminando_3d: 2 });
  });
  it('lista vazia', () => {
    expect(calcularAlertas([], meioDia)).toEqual({ vencendo_7d: 0, bonus_vencido_sem_voltar: 0, bloqueadas: 0, bonus_terminando_3d: 0 });
  });
});

describe('K6 histórico a partir do log de administração', () => {
  const d = (action: string, detail: Record<string, unknown>) => descreverHistorico({ action, created_at: '2026-11-16T12:00:00Z', detail });
  it('licença usada (cadastro e renovação) com plano, dias, vencimento e bônus', () => {
    expect(d('resgatar_licenca', { origem: 'cadastro', plano: 'basico', dias: 90, vencimento: '2027-02-14', bonus: { plano: 'premium', dias: 30, ate: '2026-12-16' }, rotulo: 'Maria' })).toMatchObject({
      tipo: 'licenca',
      titulo: 'Licença usada no cadastro',
      detalhe: 'Plano Básico, 90 dias, vence em 14/02/2027, bônus Premium até 16/12/2026, (licença de Maria)',
    });
    expect(d('resgatar_licenca', { origem: 'renovacao', plano: 'premium', dias: 30, para: '2026-12-31' })).toMatchObject({ titulo: 'Licença usada na renovação', detalhe: 'Plano Premium, 30 dias, vence em 31/12/2026' });
  });
  it('troca de plano (com bônus encerrado), suspensão, reativação, bônus, vencimento, ficha', () => {
    expect(d('trocar_plano', { de: 'profissional', para: 'premium', bonus_encerrado: true, bonus_ate: '2026-12-10' })).toMatchObject({ tipo: 'plano', detalhe: 'Profissional → Premium (encerrou o bônus que ia até 10/12/2026)' });
    expect(d('suspender_conta', { motivo: 'reembolso' })).toMatchObject({ tipo: 'suspensao', titulo: 'Conta suspensa', detalhe: 'Motivo: reembolso' });
    expect(d('suspender_conta', { motivo: null })).toMatchObject({ detalhe: 'Sem motivo informado' });
    expect(d('reativar_conta', {})).toMatchObject({ titulo: 'Conta reativada' });
    expect(d('conceder_bonus', { plano_bonus: 'premium', dias: 15, ate: '2026-12-01' })).toMatchObject({ tipo: 'bonus', detalhe: 'Premium por 15 dias, até 01/12/2026' });
    expect(d('encerrar_bonus', { plano_bonus: 'premium', plano_pago: 'basico' })).toMatchObject({ tipo: 'bonus', detalhe: 'Premium → Básico' });
    expect(d('ajustar_vencimento', { de: null, para: '2026-12-31' })).toMatchObject({ tipo: 'vencimento', detalhe: 'sem prazo → 31/12/2026' });
    expect(d('editar_ficha', { campos: ['nome', 'notas'] })).toMatchObject({ tipo: 'ficha', detalhe: 'Campos: nome, notas' });
  });
  it('reembolso mostra valor e motivo, e avisa quando foi fora do prazo', () => {
    expect(d('reembolsar_licenca', { valor: 'R$ 49,90', motivo: 'não gostou', fora_do_prazo: false })).toMatchObject({ tipo: 'reembolso', titulo: 'Reembolso', detalhe: 'Valor: R$ 49,90. Motivo: não gostou' });
    expect(d('reembolsar_licenca', { valor: 'R$ 49,90', motivo: 'defeito', fora_do_prazo: true }).titulo).toBe('Reembolso (fora do prazo de 7 dias)');
  });
  it('ação desconhecida e detalhe quebrado não derrubam nada', () => {
    expect(d('algo_novo', {})).toMatchObject({ tipo: 'outro', titulo: 'algo_novo' });
    expect(descreverHistorico({ action: 'trocar_plano', created_at: 'x', detail: null })).toMatchObject({ tipo: 'plano' });
  });
});
