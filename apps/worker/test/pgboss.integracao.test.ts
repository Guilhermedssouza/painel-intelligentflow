// Integração REAL com o pg-boss num Postgres (só roda com PG_TESTE_URL; ver supabase/tests/README.md).
// Confere: schema "pgboss", RLS ligado em todas as tabelas dele, cron do tick gravado no banco (persiste),
// rodada enfileirada chega ao executor, e reiniciar o relógio não duplica a agenda.
import { describe, expect, it } from 'vitest';
import pg from 'pg';
import { FILA_TICK, iniciarRelogioPgBoss, SCHEMA_PGBOSS } from '../src/automacoes/fila';

const url = process.env.PG_TESTE_URL;

describe.skipIf(!url)('pg-boss no Postgres (integração)', () => {
  it('sobe no schema pgboss com RLS, grava o cron e entrega a rodada', async () => {
    const recebidas: unknown[] = [];
    let r = await iniciarRelogioPgBoss(url!, { tick: async () => undefined, rodada: async (p) => void recebidas.push(p), pollingS: 1, pollingCronS: 5 });
    await r.enfileirarRodada({ contaId: 'c', automacaoId: 'a1', programada: 1 });
    for (let i = 0; i < 40 && !recebidas.length; i++) await new Promise((ok) => setTimeout(ok, 250));
    expect(recebidas).toEqual([{ contaId: 'c', automacaoId: 'a1', programada: 1 }]);
    await r.parar();

    // reinicia: a agenda continua uma só
    r = await iniciarRelogioPgBoss(url!, { tick: async () => undefined, rodada: async () => undefined });
    const c = new pg.Client({ connectionString: url });
    await c.connect();
    const semRls = await c.query(`select tablename from pg_tables where schemaname = $1 and not rowsecurity`, [SCHEMA_PGBOSS]);
    const tabelas = await c.query(`select count(*)::int as n from pg_tables where schemaname = $1`, [SCHEMA_PGBOSS]);
    const agenda = await c.query(`select name, cron, timezone from ${SCHEMA_PGBOSS}.schedule`);
    const noPublic = await c.query(`select count(*)::int as n from pg_tables where schemaname = 'public' and tablename in ('job','schedule','queue','version')`);
    await c.end();
    await r.parar();
    expect(tabelas.rows[0].n).toBeGreaterThan(0);
    expect(semRls.rows).toEqual([]);
    expect(noPublic.rows[0].n).toBe(0);
    expect(agenda.rows).toEqual([expect.objectContaining({ name: FILA_TICK, cron: '* * * * *', timezone: 'America/Sao_Paulo' })]);
  }, 30_000);
});
