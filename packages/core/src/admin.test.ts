import { describe, expect, it } from 'vitest';
import { ehPlanoAtribuivel, gerarSenha, PLANOS_ATRIBUIVEIS, planoSemVencimento, validarNovoUsuario } from './admin';

const ok = { email: 'Amigo@Gmail.com ', senha: 'uma-senha-forte-1', nome: ' João ', plano: 'cortesia' };

describe('plano atribuível', () => {
  it('aceita só os planos da lista e nunca o Dono', () => {
    for (const p of PLANOS_ATRIBUIVEIS) expect(ehPlanoAtribuivel(p)).toBe(true);
    expect(ehPlanoAtribuivel('owner')).toBe(false);
    expect(ehPlanoAtribuivel('Cortesia')).toBe(false);
    expect(ehPlanoAtribuivel('')).toBe(false);
    expect(ehPlanoAtribuivel(undefined)).toBe(false);
    expect(ehPlanoAtribuivel({ toString: () => 'cortesia' })).toBe(false);
  });

  it('só o teste tem vencimento', () => {
    expect(planoSemVencimento('trial')).toBe(false);
    for (const p of ['basico', 'profissional', 'premium', 'cortesia'] as const) expect(planoSemVencimento(p)).toBe(true);
  });
});

describe('validarNovoUsuario', () => {
  it('normaliza e-mail (minúsculo, sem espaço) e nome', () => {
    const r = validarNovoUsuario(ok);
    expect(r).toEqual({ ok: true, valor: { email: 'amigo@gmail.com', senha: 'uma-senha-forte-1', nome: 'João', plano: 'cortesia' } });
  });

  it('sem nome usa a parte do e-mail antes do @', () => {
    const r = validarNovoUsuario({ ...ok, nome: '   ' });
    expect(r.ok && r.valor.nome).toBe('amigo');
  });

  it.each(['', 'sem-arroba', 'a@b', 'a b@c.com', '<x>@c.com', 'a@@c.com', 42, null, undefined])('recusa e-mail %j', (email) => {
    const r = validarNovoUsuario({ ...ok, email });
    expect(r).toEqual({ ok: false, erro: 'E-mail inválido.' });
  });

  it('recusa e-mail enorme', () => {
    expect(validarNovoUsuario({ ...ok, email: `${'a'.repeat(250)}@b.com` }).ok).toBe(false);
  });

  it('senha: mínimo 10, máximo 72 bytes, sem espaço nas pontas', () => {
    expect(validarNovoUsuario({ ...ok, senha: '123456789' }).ok).toBe(false);
    expect(validarNovoUsuario({ ...ok, senha: '1234567890' }).ok).toBe(true);
    expect(validarNovoUsuario({ ...ok, senha: 'a'.repeat(72) }).ok).toBe(true);
    expect(validarNovoUsuario({ ...ok, senha: 'a'.repeat(73) }).ok).toBe(false);
    // 40 letras com acento = 80 bytes: passaria em "length", mas o bcrypt cortaria
    expect(validarNovoUsuario({ ...ok, senha: 'ã'.repeat(40) }).ok).toBe(false);
    expect(validarNovoUsuario({ ...ok, senha: ' 1234567890' }).ok).toBe(false);
    expect(validarNovoUsuario({ ...ok, senha: '1234567890 ' }).ok).toBe(false);
    expect(validarNovoUsuario({ ...ok, senha: 12345678901 }).ok).toBe(false);
  });

  it('a mensagem de erro nunca repete a senha', () => {
    const r = validarNovoUsuario({ ...ok, senha: 'curta' });
    expect(JSON.stringify(r)).not.toContain('curta');
  });

  it('nome longo e plano inválido', () => {
    expect(validarNovoUsuario({ ...ok, nome: 'x'.repeat(61) }).ok).toBe(false);
    expect(validarNovoUsuario({ ...ok, plano: 'owner' })).toEqual({ ok: false, erro: 'Plano inválido.' });
    expect(validarNovoUsuario({ ...ok, plano: undefined })).toEqual({ ok: false, erro: 'Plano inválido.' });
  });

  it('corpo que não é objeto', () => {
    for (const corpo of [null, undefined, 'x', 3, []]) expect(validarNovoUsuario(corpo).ok).toBe(false);
  });
});

describe('gerarSenha', () => {
  it('usa só o alfabeto de 64 símbolos e tem o tamanho dos bytes', () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
    const s = gerarSenha(bytes);
    expect(s).toHaveLength(256);
    expect(s).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('cada símbolo sai com a mesma frequência (sem viés)', () => {
    const s = gerarSenha(Uint8Array.from({ length: 256 }, (_, i) => i));
    const cont = new Map<string, number>();
    for (const ch of s) cont.set(ch, (cont.get(ch) ?? 0) + 1);
    expect(cont.size).toBe(64);
    expect(new Set(cont.values())).toEqual(new Set([4]));
  });

  it('16 bytes cumprem o mínimo de senha', () => {
    const s = gerarSenha(new Uint8Array(16).fill(7));
    expect(validarNovoUsuario({ ...ok, senha: s }).ok).toBe(true);
  });
});
