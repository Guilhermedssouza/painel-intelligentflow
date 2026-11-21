import { describe, expect, it } from 'vitest';
import { OCIOSA_POOL_MS, opcoesPgBoss, POLLING_CRON_S, POLLING_FILA_S } from '../src/automacoes/fila';

describe('opções do pg-boss (egress do Supabase)', () => {
  it('consulta as filas a cada 30 s e a do cron a cada 15 s (máximo aceito pela biblioteca: 45)', () => {
    expect(POLLING_FILA_S).toBe(30);
    expect(POLLING_CRON_S).toBeGreaterThan(5);
    expect(POLLING_CRON_S).toBeLessThanOrEqual(45);
  });
  it('conexão ociosa dura mais que o intervalo: sem reconectar (TLS + get_auth) a cada consulta', () => {
    const o = opcoesPgBoss('postgres://u:s@h:5432/postgres?sslmode=no-verify');
    expect(o.idleTimeoutMillis).toBe(OCIOSA_POOL_MS);
    expect(o.idleTimeoutMillis).toBeGreaterThan(POLLING_FILA_S * 1000);
    expect(o.keepAlive).toBe(true);
    expect(o.schema).toBe('pgboss');
    expect(o.connectionString).toContain('sslmode=no-verify'); // TLS continua o da URL, intacto
  });
});
