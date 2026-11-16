// Item 4a — estado da assinatura, renovação e validações. Os nomes citam o critério (docs/03-FASES.md).
import { describe, expect, it } from 'vitest';
import {
  DIAS_CARENCIA,
  decidirRenovacao,
  MENSAGEM_CONTA_SEM_PRAZO,
  formatarDia,
  rotuloEstadoAssinatura,
  textoCarencia,
  novoVencimento,
  situacaoAssinatura,
  statusDaLicenca,
  validarAjusteVencimento,
  validarCadastroComLicenca,
  validarNovaLicenca,
} from '../src';

/** Meio-dia em Brasília de um dia: longe da virada. */
const meioDia = (dia: string) => Date.parse(`${dia}T15:00:00Z`);
const sit = (venc: string | null, hoje: string, planId = 'basico') => situacaoAssinatura({ planId, vencimento: venc }, meioDia(hoje));

describe('E1 limites da carência (vencimento 2026-11-10)', () => {
  it('véspera e o próprio dia: ativa', () => {
    expect(sit('2026-11-10', '2026-11-09').estado).toBe('ativa');
    expect(sit('2026-11-10', '2026-11-10').estado).toBe('ativa');
  });
  it('+1 dia: carência; +7 dias: ainda carência; +8 dias: bloqueada', () => {
    expect(sit('2026-11-10', '2026-11-11').estado).toBe('carencia');
    expect(sit('2026-11-10', '2026-11-17').estado).toBe('carencia');
    expect(sit('2026-11-10', '2026-11-18').estado).toBe('bloqueada');
    expect(sit('2026-11-10', '2027-03-01').estado).toBe('bloqueada');
  });
  it('a carência é de 7 dias', () => {
    expect(DIAS_CARENCIA).toBe(7);
  });
});

describe('E2 dias restantes', () => {
  it('7 − dias depois; último dia de carência = 0; fora da carência = null', () => {
    expect(sit('2026-11-10', '2026-11-11').diasRestantes).toBe(6);
    expect(sit('2026-11-10', '2026-11-14').diasRestantes).toBe(3);
    expect(sit('2026-11-10', '2026-11-17').diasRestantes).toBe(0);
    expect(sit('2026-11-10', '2026-11-10').diasRestantes).toBeNull();
    expect(sit('2026-11-10', '2026-11-18').diasRestantes).toBeNull();
  });
});

describe('E3 sem prazo, planos isentos e data malformada', () => {
  it('sem vencimento (null ou ausente) = ativa sem prazo', () => {
    expect(sit(null, '2030-01-01')).toMatchObject({ estado: 'ativa', semPrazo: true, vencimento: null });
    expect(situacaoAssinatura({ planId: 'basico' }, meioDia('2030-01-01')).estado).toBe('ativa');
  });
  it('owner e cortesia são ativas mesmo com data vencida há um ano', () => {
    expect(sit('2025-01-01', '2026-11-16', 'owner')).toMatchObject({ estado: 'ativa', semPrazo: true });
    expect(sit('2025-01-01', '2026-11-16', 'cortesia')).toMatchObject({ estado: 'ativa', semPrazo: true });
    expect(sit('2025-01-01', '2026-11-16', 'premium').estado).toBe('bloqueada');
  });
  it('data que não existe ou tipo errado = bloqueada (nunca acesso de graça por defeito)', () => {
    for (const ruim of ['2026-02-30', 'ontem', '', 20261110, {}]) {
      expect(situacaoAssinatura({ planId: 'basico', vencimento: ruim }, meioDia('2026-11-16')).estado).toBe('bloqueada');
    }
  });
});

describe('E4 virada do dia em Brasília', () => {
  it('23:59:59 BRT ainda é o dia do vencimento; 00:00:00 BRT já é carência', () => {
    const ultimoSegundo = Date.parse('2026-11-11T02:59:59Z'); // 23:59:59 do dia 10 em Brasília
    const primeiro = Date.parse('2026-11-11T03:00:00Z'); // 00:00:00 do dia 11
    expect(situacaoAssinatura({ planId: 'basico', vencimento: '2026-11-10' }, ultimoSegundo).estado).toBe('ativa');
    expect(situacaoAssinatura({ planId: 'basico', vencimento: '2026-11-10' }, primeiro).estado).toBe('carencia');
  });
  it('a virada do bloqueio também é em Brasília (dia +8 às 00:00 BRT)', () => {
    expect(situacaoAssinatura({ planId: 'basico', vencimento: '2026-11-10' }, Date.parse('2026-11-18T02:59:59Z')).estado).toBe('carencia');
    expect(situacaoAssinatura({ planId: 'basico', vencimento: '2026-11-10' }, Date.parse('2026-11-18T03:00:00Z')).estado).toBe('bloqueada');
  });
});

describe('E5 renovação', () => {
  it('sem vencimento: hoje + dias', () => {
    expect(novoVencimento(null, 30, '2026-11-16')).toBe('2026-12-16');
  });
  it('vencimento futuro: soma ao vencimento; vencimento hoje: soma a hoje', () => {
    expect(novoVencimento('2026-12-01', 30, '2026-11-16')).toBe('2026-12-31');
    expect(novoVencimento('2026-11-16', 30, '2026-11-16')).toBe('2026-12-16');
  });
  it('vencimento ontem (carência) e bloqueado: a partir de hoje', () => {
    expect(novoVencimento('2026-11-15', 30, '2026-11-16')).toBe('2026-12-16');
    expect(novoVencimento('2026-01-01', 30, '2026-11-16')).toBe('2026-12-16');
  });
  it('virada de mês, de ano e 29/02/2028', () => {
    expect(novoVencimento(null, 30, '2026-12-15')).toBe('2027-01-14');
    expect(novoVencimento(null, 1, '2028-02-28')).toBe('2028-02-29');
    expect(novoVencimento(null, 2, '2028-02-28')).toBe('2028-03-01');
    expect(novoVencimento('2026-12-31', 1, '2026-11-16')).toBe('2027-01-01');
  });
  it('vencimento malformado é tratado como vencido (soma a hoje)', () => {
    expect(novoVencimento('2026-02-30', 10, '2026-11-16')).toBe('2026-11-26');
  });
});

describe('E6 validação de gerar licença', () => {
  const agora = meioDia('2026-11-16');
  const ok = { plano: 'premium', dias: 30, valida_ate: '2026-12-16', rotulo: ' Maria ' };
  it('aceita o corpo certo e apara o rótulo', () => {
    expect(validarNovaLicenca(ok, agora)).toEqual({ ok: true, valor: { plano: 'premium', dias: 30, validaAte: '2026-12-16', rotulo: 'Maria', vendidaEm: '2026-11-16', bonus: null } });
  });
  it('só planos vendáveis', () => {
    for (const p of ['trial', 'cortesia', 'owner', 'x', undefined]) expect(validarNovaLicenca({ ...ok, plano: p }, agora).ok).toBe(false);
  });
  it('dias: inteiro de 1 a 730', () => {
    for (const d of [0, -1, 731, 1.5, '30', null, NaN]) expect(validarNovaLicenca({ ...ok, dias: d }, agora).ok).toBe(false);
    expect(validarNovaLicenca({ ...ok, dias: 1 }, agora).ok).toBe(true);
    expect(validarNovaLicenca({ ...ok, dias: 730 }, agora).ok).toBe(true);
  });
  it('validade do resgate: de hoje até hoje+365', () => {
    expect(validarNovaLicenca({ ...ok, valida_ate: '2026-11-15' }, agora).ok).toBe(false);
    expect(validarNovaLicenca({ ...ok, valida_ate: '2026-11-16' }, agora).ok).toBe(true);
    expect(validarNovaLicenca({ ...ok, valida_ate: '2027-11-16' }, agora).ok).toBe(true);
    expect(validarNovaLicenca({ ...ok, valida_ate: '2027-11-17' }, agora).ok).toBe(false);
    expect(validarNovaLicenca({ ...ok, valida_ate: '2026-02-30' }, agora).ok).toBe(false);
  });
  it('rótulo: de 1 a 80 caracteres', () => {
    for (const r of ['', '   ', 'x'.repeat(81), undefined]) expect(validarNovaLicenca({ ...ok, rotulo: r }, agora).ok).toBe(false);
    expect(validarNovaLicenca({ ...ok, rotulo: 'x'.repeat(80) }, agora).ok).toBe(true);
  });
});

describe('A5 validação do ajuste de vencimento', () => {
  const agora = meioDia('2026-11-16');
  it('null (sem prazo) e datas na faixa', () => {
    expect(validarAjusteVencimento({ vencimento: null }, agora)).toEqual({ ok: true, valor: { vencimento: null } });
    expect(validarAjusteVencimento({ vencimento: '2026-11-16' }, agora).ok).toBe(true);
    expect(validarAjusteVencimento({ vencimento: '2025-11-16' }, agora).ok).toBe(true);
    expect(validarAjusteVencimento({ vencimento: '2029-11-20' }, agora).ok).toBe(true);
  });
  it('recusa fora da faixa, malformada e ausente', () => {
    for (const v of ['2025-11-15', '2029-11-21', '2026-02-30', 'amanhã', undefined, 5]) expect(validarAjusteVencimento({ vencimento: v }, agora).ok).toBe(false);
  });
});

describe('A3 status da licença', () => {
  const base = { revoked_at: null, redeemed_at: null, redeemable_until: '2026-11-16' };
  it('disponível até o dia da validade, expirada no dia seguinte', () => {
    expect(statusDaLicenca(base, '2026-11-16')).toBe('disponivel');
    expect(statusDaLicenca(base, '2026-11-17')).toBe('expirada');
  });
  it('usada e revogada ganham de expirada', () => {
    expect(statusDaLicenca({ ...base, redeemed_at: 'x' }, '2030-01-01')).toBe('usada');
    expect(statusDaLicenca({ ...base, revoked_at: 'x' }, '2030-01-01')).toBe('revogada');
  });
});

describe('R1 cadastro com licença', () => {
  const ok = { licenca: 'IF-X', email: ' Ana@Exemplo.com ', senha: 'senha-bem-longa', nome: 'Ana', aceitouTermos: true };
  it('normaliza o e-mail e devolve o resto', () => {
    expect(validarCadastroComLicenca(ok)).toEqual({ ok: true, valor: { licenca: 'IF-X', email: 'ana@exemplo.com', senha: 'senha-bem-longa', nome: 'Ana' } });
  });
  it('sem aceite (ausente, false, "true") recusa', () => {
    for (const a of [undefined, false, 'true', 1]) expect(validarCadastroComLicenca({ ...ok, aceitouTermos: a }).ok).toBe(false);
  });
  it('e-mail e senha fracos recusam, com a regra da Administração (10 caracteres)', () => {
    expect(validarCadastroComLicenca({ ...ok, email: 'sem-arroba' }).ok).toBe(false);
    expect(validarCadastroComLicenca({ ...ok, senha: '123456789' }).ok).toBe(false);
    expect(validarCadastroComLicenca({ ...ok, senha: '1234567890' }).ok).toBe(true);
  });
  it('a licença mal formada passa por aqui (a resposta genérica é do worker)', () => {
    expect(validarCadastroComLicenca({ ...ok, licenca: 'lixo' }).ok).toBe(true);
  });
});

describe('textos da tela de assinatura', () => {
  it('formatarDia troca a ordem sem fuso; data inexistente vira traço', () => {
    expect(formatarDia('2026-12-01')).toBe('01/12/2026');
    expect(formatarDia('2028-02-29')).toBe('29/02/2028');
    for (const ruim of ['2026-02-30', 'x', '', null, undefined]) expect(formatarDia(ruim)).toBe('—');
  });
  it('textoCarencia: último dia, 1 dia e vários', () => {
    expect(textoCarencia(0)).toMatch(/último dia/);
    expect(textoCarencia(1)).toBe('Falta 1 dia para o painel e os envios ficarem bloqueados.');
    expect(textoCarencia(6)).toBe('Faltam 6 dias para o painel e os envios ficarem bloqueados.');
  });
  it('rotuloEstadoAssinatura', () => {
    expect(rotuloEstadoAssinatura('ativa', true)).toBe('Sem prazo');
    expect(rotuloEstadoAssinatura('ativa', false)).toBe('Em dia');
    expect(rotuloEstadoAssinatura('carencia', false)).toBe('Em carência');
    expect(rotuloEstadoAssinatura('bloqueada', false)).toBe('Bloqueada');
  });
});

describe('decidirRenovacao: licença de plano diferente só depois do vencimento (item 5a, E)', () => {
  const hoje = '2026-11-16';
  const conta = (vencimento: string | null, planId: string | null = 'premium') => ({ planId, nomePlano: 'Premium', vencimento });
  const lic = (plano: string, dias = 30) => ({ plano, dias });

  it('MESMO plano soma os dias ao vencimento que ainda não passou', () => {
    expect(decidirRenovacao(conta('2026-12-01'), lic('premium'), hoje)).toEqual({ ok: true, vencimento: '2026-12-31', trocaPlano: false });
  });

  it('MESMO plano no último dia (vencimento = hoje): soma ao vencimento, não a partir de hoje + 1', () => {
    expect(decidirRenovacao(conta('2026-11-16'), lic('premium'), hoje)).toEqual({ ok: true, vencimento: '2026-12-16', trocaPlano: false });
  });

  it('MESMO plano já vencido (carência ou bloqueio): conta a partir de hoje', () => {
    expect(decidirRenovacao(conta('2026-11-15'), lic('premium'), hoje)).toEqual({ ok: true, vencimento: '2026-12-16', trocaPlano: false });
    expect(decidirRenovacao(conta('2026-01-01'), lic('premium'), hoje)).toEqual({ ok: true, vencimento: '2026-12-16', trocaPlano: false });
  });

  it('plano DIFERENTE antes do vencimento: recusa, com o plano e o dia na mensagem', () => {
    const r = decidirRenovacao(conta('2026-12-01'), lic('basico'), hoje);
    expect(r).toEqual({ ok: false, erro: 'Você ainda tem o plano Premium ativo até 01/12. Use esta licença depois dessa data.' });
  });

  it('plano DIFERENTE (maior ou menor) recusa igual: não dá para subir nem descer no meio do período', () => {
    expect(decidirRenovacao(conta('2026-12-01', 'basico'), lic('premium'), hoje).ok).toBe(false);
    expect(decidirRenovacao(conta('2026-12-01', 'premium'), lic('basico'), hoje).ok).toBe(false);
    expect(decidirRenovacao(conta('2026-12-01', 'profissional'), lic('premium'), hoje).ok).toBe(false);
  });

  it('LIMITE do dia: no dia do vencimento (último dia de acesso) recusa; no dia seguinte aceita', () => {
    const noDia = decidirRenovacao(conta('2026-11-16'), lic('basico'), hoje);
    expect(noDia).toEqual({ ok: false, erro: 'Você ainda tem o plano Premium ativo até 16/11. Use esta licença depois dessa data.' });
    expect(decidirRenovacao(conta('2026-11-17'), lic('basico'), hoje).ok).toBe(false); // véspera do último dia
    expect(decidirRenovacao(conta('2026-11-15'), lic('basico'), hoje)).toEqual({ ok: true, vencimento: '2026-12-16', trocaPlano: true });
  });

  it('plano DIFERENTE depois do vencimento (carência e bloqueio): vale, conta de hoje e troca o plano', () => {
    for (const venc of ['2026-11-15', '2026-11-09', '2026-11-08', '2026-06-01']) {
      expect(decidirRenovacao(conta(venc), lic('basico', 10), hoje)).toEqual({ ok: true, vencimento: '2026-11-26', trocaPlano: true });
    }
  });

  it('o resultado não conta os dias que sobravam do plano antigo (nada de ganhar plano maior com dias do menor)', () => {
    // 20 dias sobrando no Básico + licença Premium de 30: recusa; não vira Premium até 16/12 + 20.
    expect(decidirRenovacao(conta('2026-12-06', 'basico'), lic('premium'), hoje).ok).toBe(false);
  });

  it('sem vencimento (teste gratuito ou conta paga ainda sem data): qualquer plano vale, a partir de hoje', () => {
    expect(decidirRenovacao(conta(null, 'trial'), lic('basico'), hoje)).toEqual({ ok: true, vencimento: '2026-12-16', trocaPlano: true });
    expect(decidirRenovacao(conta(null, 'premium'), lic('premium'), hoje)).toEqual({ ok: true, vencimento: '2026-12-16', trocaPlano: false });
    expect(decidirRenovacao(conta(null, 'basico'), lic('premium'), hoje).ok).toBe(true);
  });

  it('data malformada (a conta já está bloqueada): aceita, a partir de hoje', () => {
    expect(decidirRenovacao(conta('2026-02-30'), lic('basico'), hoje)).toEqual({ ok: true, vencimento: '2026-12-16', trocaPlano: true });
    // texto que ordena DEPOIS de hoje não pode passar por vencimento futuro
    for (const lixo of ['lixo', '9999-99-99', '2026-13-01']) expect(decidirRenovacao(conta(lixo), lic('basico'), hoje)).toEqual({ ok: true, vencimento: '2026-12-16', trocaPlano: true });
  });

  it('conta owner ou cortesia continua recusando, mesmo plano ou outro, com ou sem data', () => {
    for (const planId of ['owner', 'cortesia']) {
      for (const venc of [null, '2026-12-01', '2026-01-01']) {
        for (const plano of ['basico', 'premium']) {
          expect(decidirRenovacao(conta(venc, planId), lic(plano), hoje)).toEqual({ ok: false, erro: MENSAGEM_CONTA_SEM_PRAZO });
        }
      }
    }
  });

  it('sem nome do plano usa o id; sem nenhum dos dois, "atual"', () => {
    expect(decidirRenovacao({ planId: 'basico', vencimento: '2026-12-01' }, lic('premium'), hoje)).toEqual({ ok: false, erro: expect.stringContaining('plano basico ativo') });
    expect(decidirRenovacao({ planId: null, vencimento: '2026-12-01' }, lic('premium'), hoje)).toEqual({ ok: false, erro: expect.stringContaining('plano atual ativo') });
  });

  it('virada de ano e dia 29/02: a data da mensagem e o novo vencimento seguem o calendário', () => {
    expect(decidirRenovacao(conta('2027-01-05'), lic('basico'), '2026-12-31')).toEqual({ ok: false, erro: 'Você ainda tem o plano Premium ativo até 05/01. Use esta licença depois dessa data.' });
    expect(decidirRenovacao(conta('2028-02-27'), lic('basico', 2), '2028-02-28')).toEqual({ ok: true, vencimento: '2028-03-01', trocaPlano: true });
  });
});
