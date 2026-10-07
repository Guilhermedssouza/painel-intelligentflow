import { describe, expect, it } from 'vitest';
import { redigir, redigirTexto } from '../src/log';

describe('logger redige segredos', () => {
  it('chaves sensíveis em objetos', () => {
    expect(redigir({ app_secret: 'x', secret: 'y', cookie: 'z', token: 't', app_key: 'k', tracking_id: 'default', aninhado: { Authorization: 'a' } })).toEqual({
      app_secret: '[redigido]',
      secret: '[redigido]',
      cookie: '[redigido]',
      token: '[redigido]',
      app_key: '[redigido]',
      tracking_id: 'default',
      aninhado: { Authorization: '[redigido]' },
    });
  });
  it('chave=valor dentro de texto e URL', () => {
    const t = redigirTexto('falhou https://api-sg.aliexpress.com/sync?app_key=512345&sign=ABC&app_secret=SEG token: 123:AA cookie="ssid=1"');
    for (const s of ['512345', 'ABC', 'SEG', '123:AA', 'ssid=1']) expect(t).not.toContain(s);
    expect(redigirTexto('SHA256 Credential=183, Timestamp=1, Signature=abcdef')).not.toMatch(/183|abcdef/);
  });
});
