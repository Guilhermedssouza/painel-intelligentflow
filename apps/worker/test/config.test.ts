import { describe, expect, it } from 'vitest';
import { lerConfig } from '../src/config';

const BASE = {
  SUPABASE_URL: 'https://x.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'k',
  CREDENTIALS_KEY: Buffer.alloc(32, 1).toString('base64'),
  PUBLIC_API_URL: 'https://api.exemplo.invalid/',
};

describe('lerConfig — WhatsApp', () => {
  it('sem EVOLUTION_API_KEY o worker sobe igual (WhatsApp desligado, Telegram segue)', () => {
    const c = lerConfig({ ...BASE });
    expect(c.evolution).toBeUndefined();
    expect(c.urlWebhookWa).toBe('http://if-worker:3000');
  });

  it('com a chave, usa http://evolution:8080 por padrão', () => {
    expect(lerConfig({ ...BASE, EVOLUTION_API_KEY: 'abc' }).evolution).toEqual({ url: 'http://evolution:8080', apiKey: 'abc' });
    expect(lerConfig({ ...BASE, EVOLUTION_API_KEY: 'abc', EVOLUTION_URL: 'http://outra:9090/' }).evolution?.url).toBe('http://outra:9090');
  });
});
