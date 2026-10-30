import { describe, expect, it } from 'vitest';
import { confirmaExclusao, validarSuspensao } from '../src';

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
