import { describe, expect, it } from 'vitest';
import { confirmaExclusao, MENSAGEM_CONTA_SUSPENSA, situacaoDaConta, validarSuspensao } from '../src';

describe('validarSuspensao', () => {
  it('exige o booleano e guarda o motivo só ao suspender', () => {
    expect(validarSuspensao({ suspender: true, motivo: '  falta de pagamento ' })).toEqual({ ok: true, suspender: true, motivo: 'falta de pagamento' });
    expect(validarSuspensao({ suspender: true })).toEqual({ ok: true, suspender: true, motivo: null });
    expect(validarSuspensao({ suspender: false, motivo: 'x' })).toEqual({ ok: true, suspender: false, motivo: null });
    expect(validarSuspensao({ suspender: 'sim' })).toMatchObject({ ok: false });
    expect(validarSuspensao(null)).toMatchObject({ ok: false });
    expect(validarSuspensao({ suspender: true, motivo: 'x'.repeat(201) })).toMatchObject({ ok: false });
  });
});

describe('confirmaExclusao', () => {
  it('só com o e-mail exato da conta (sem diferença de maiúsculas/espaços)', () => {
    expect(confirmaExclusao(' Amigo@Exemplo.com ', 'amigo@exemplo.com')).toBe(true);
    expect(confirmaExclusao('amigo@exemplo.co', 'amigo@exemplo.com')).toBe(false);
    expect(confirmaExclusao('', 'amigo@exemplo.com')).toBe(false);
    expect(confirmaExclusao(undefined, 'amigo@exemplo.com')).toBe(false);
  });
  it('conta sem e-mail conhecido nunca é confirmada', () => {
    expect(confirmaExclusao('', null)).toBe(false);
    expect(confirmaExclusao('qualquer', null)).toBe(false);
  });
});

// Migration 0021: conta suspensa não é mais lida pelo navegador. O painel distingue os três casos pelo que o RLS devolve.
describe('situacaoDaConta', () => {
  it('vínculo com a conta visível → ok', () => {
    expect(situacaoDaConta({ accounts: { id: 'a', name: 'Conta' } })).toBe('ok');
    expect(situacaoDaConta({ accounts: [{ id: 'a' }] })).toBe('ok');
  });
  it('vínculo sem conta visível → suspensa (o RLS escondeu a conta)', () => {
    expect(situacaoDaConta({ accounts: null })).toBe('suspensa');
    expect(situacaoDaConta({})).toBe('suspensa');
    expect(situacaoDaConta({ accounts: [] })).toBe('suspensa');
  });
  it('sem vínculo → sem_conta (não é suspensão)', () => {
    expect(situacaoDaConta(null)).toBe('sem_conta');
    expect(situacaoDaConta(undefined)).toBe('sem_conta');
  });
  it('a mensagem manda falar com o suporte, sem citar motivo interno', () => {
    expect(MENSAGEM_CONTA_SUSPENSA).toContain('suspensa');
    expect(MENSAGEM_CONTA_SUSPENSA).toContain('suporte');
  });
});
