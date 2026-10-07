import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { cifrar, decifrar, deBytea, lerChave, paraBytea } from '../src/cripto';

const chave = randomBytes(32);
const token = '123456789:AAH-token_de_teste_que_nao_existe_000000';

describe('AES-256-GCM', () => {
  it('ida e volta devolve o texto original', () => {
    const c = cifrar(token, chave, 'telegram:conta-a');
    expect(c.iv).toHaveLength(12);
    expect(c.tag).toHaveLength(16);
    expect(c.ciphertext.toString('utf8')).not.toContain('AAH');
    expect(decifrar(c, chave, 'telegram:conta-a')).toBe(token);
  });

  it('iv novo a cada cifragem', () => {
    expect(cifrar(token, chave, 'x').iv.equals(cifrar(token, chave, 'x').iv)).toBe(false);
  });

  it('chave errada falha', () => {
    const c = cifrar(token, chave, 'telegram:conta-a');
    expect(() => decifrar(c, randomBytes(32), 'telegram:conta-a')).toThrow();
  });

  it('segredo copiado para outra conta (contexto diferente) falha', () => {
    const c = cifrar(token, chave, 'telegram:conta-a');
    expect(() => decifrar(c, chave, 'telegram:conta-b')).toThrow();
  });

  it('ciphertext ou tag alterados falham', () => {
    const c = cifrar(token, chave, 'ctx');
    const alterado = Buffer.from(c.ciphertext);
    alterado[0] = alterado[0]! ^ 1;
    expect(() => decifrar({ ...c, ciphertext: alterado }, chave, 'ctx')).toThrow();
    expect(() => decifrar({ ...c, tag: randomBytes(16) }, chave, 'ctx')).toThrow();
  });

  it('passa pelo formato bytea do PostgREST sem perder bytes', () => {
    const c = cifrar(token, chave, 'ctx');
    const volta = { iv: deBytea(paraBytea(c.iv)), tag: deBytea(paraBytea(c.tag)), ciphertext: deBytea(paraBytea(c.ciphertext)) };
    expect(decifrar(volta, chave, 'ctx')).toBe(token);
  });

  it('CREDENTIALS_KEY precisa ter 32 bytes', () => {
    expect(() => lerChave(undefined)).toThrow();
    expect(() => lerChave(randomBytes(16).toString('base64'))).toThrow(/32 bytes/);
    expect(lerChave(chave.toString('base64'))).toHaveLength(32);
  });
});
