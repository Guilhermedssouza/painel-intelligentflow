// Fila e relógio das automações com pg-boss (12.33.5), no Postgres do Supabase, schema próprio "pgboss"
// (migration 0007: fora do public, sem acesso de anon/authenticated; CLAUDE.md regra 8).
//
// - fila 'tick': pg-boss agenda '* * * * *' (cron persistente no banco: sobrevive a reinício);
// - fila 'rodada': uma tarefa por rodada vencida (singletonKey = automação), sem nova tentativa
//   (repetir uma rodada pela metade mandaria post duplicado: quem retoma é a próxima rodada da agenda);
// - a trava de verdade é o índice único de automation_runs (uma rodada por automação por vez, mesmo com 2 workers).
//
// Sem DATABASE_URL o worker sobe igual, com um relógio em memória (setInterval de 60 s) e as rodadas em
// segundo plano no próprio processo: serve para desenvolvimento, NÃO para produção (aviso no log).

import { PgBoss } from 'pg-boss';
import { log } from '../log';
import type { PedidoRodada } from './agendador';
import { lerRodadasSimultaneas, RODADAS_SIMULTANEAS_PADRAO } from './parametros';

export const SCHEMA_PGBOSS = 'pgboss';
export const FILA_TICK = 'if-tick';
export const FILA_RODADA = 'if-rodada';
/** Rodada mais longa que isso é dada como perdida pelo pg-boss (a recuperação do boot fecha a linha da rodada). */
export const EXPIRA_RODADA_S = 4 * 3600;
/** Rodadas ao mesmo tempo neste processo (automações diferentes): padrão; o valor em uso vem de RODADAS_SIMULTANEAS. */
export const RODADAS_SIMULTANEAS = RODADAS_SIMULTANEAS_PADRAO;

/**
 * Intervalos do pg-boss (redução de egress do Supabase, 21/11/2026). Antes eram os padrões da biblioteca: consulta a cada 2 s
 * em cada fila (tick e rodada) + 5 s na fila interna do cron. Como as rodadas duram horas, 30 s de espera não muda nada
 * (a agenda é fixa em `decidirTick`: atraso não desloca horário nem cota).
 */
export const POLLING_FILA_S = 30;
/** Fila interna do cron do pg-boss (padrão 5 s; máximo aceito 45). Soma até 15 s de atraso ao tick; o tick roda 1x/min. */
export const POLLING_CRON_S = 15;
/**
 * Conexão ociosa do pool. O padrão do `pg` é 10 s: com consulta a cada 30 s o pool fecharia e reabriria a conexão
 * (TLS + `pgbouncer.get_auth` no pooler) a CADA consulta. 120 s > 30 s mantém as conexões persistentes.
 */
export const OCIOSA_POOL_MS = 120_000;

/** Opções do `new PgBoss(...)`: separadas para teste. TLS continua o da própria `connectionString` (sslmode). */
export function opcoesPgBoss(connectionString: string, cronWorkerIntervalSeconds = POLLING_CRON_S) {
  return {
    connectionString,
    schema: SCHEMA_PGBOSS,
    application_name: 'if-worker',
    max: 6,
    idleTimeoutMillis: OCIOSA_POOL_MS,
    keepAlive: true,
    cronWorkerIntervalSeconds,
  };
}

export interface Relogio {
  enfileirarRodada: (p: PedidoRodada) => Promise<void>;
  parar: () => Promise<void>;
  tipo: 'pgboss' | 'memoria';
}

export interface OpcoesRelogio {
  tick: () => Promise<unknown>;
  rodada: (p: PedidoRodada) => Promise<unknown>;
  /** Só para teste de integração (esperar 30 s por rodada deixaria o teste lento). */
  pollingS?: number;
  pollingCronS?: number;
  /** Rodadas ao mesmo tempo. Ausente = lê RODADAS_SIMULTANEAS do ambiente (padrão 4). */
  rodadasSimultaneas?: number;
}

/**
 * Liga RLS (sem policy) em todas as tabelas do schema pgboss. O pg-boss cria/migra as tabelas sozinho ao subir,
 * por isso isto roda a cada boot. O dono das tabelas (o usuário do DATABASE_URL) não é afetado pelo RLS.
 */
export const SQL_RLS_PGBOSS = `do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = '${SCHEMA_PGBOSS}' and not rowsecurity loop
    execute format('alter table %I.%I enable row level security', '${SCHEMA_PGBOSS}', t.tablename);
  end loop;
  revoke all on all tables in schema ${SCHEMA_PGBOSS} from anon, authenticated;
exception when undefined_object then null; -- Postgres sem os papéis do Supabase (teste local)
end $$`;

export async function iniciarRelogioPgBoss(connectionString: string, o: OpcoesRelogio): Promise<Relogio> {
  const rodadasSimultaneas = o.rodadasSimultaneas ?? lerRodadasSimultaneas(process.env, (m) => log.aviso(`[agendador] ${m}`));
  const boss = new PgBoss(opcoesPgBoss(connectionString, o.pollingCronS));
  boss.on('error', (e) => log.erro(`[pg-boss] ${(e as Error).message}`));
  await boss.start();
  await boss.getDb().executeSql(SQL_RLS_PGBOSS);
  for (const fila of [FILA_TICK, FILA_RODADA]) {
    if (!(await boss.getQueue(fila))) await boss.createQueue(fila, { policy: 'standard' });
  }
  await boss.schedule(FILA_TICK, '* * * * *', null, { tz: 'America/Sao_Paulo', retryLimit: 0, expireInSeconds: 300 });
  const pollingIntervalSeconds = o.pollingS ?? POLLING_FILA_S;
  await boss.work(FILA_TICK, { pollingIntervalSeconds }, async () => {
    await o.tick();
  });
  await boss.work<PedidoRodada>(FILA_RODADA, { localConcurrency: rodadasSimultaneas, pollingIntervalSeconds }, async (jobs) => {
    for (const j of jobs) await o.rodada(j.data);
  });
  log.info(`[agendador] pg-boss no schema "${SCHEMA_PGBOSS}": tick a cada minuto (consulta a fila a cada ${pollingIntervalSeconds} s), até ${rodadasSimultaneas} rodadas (RODADAS_SIMULTANEAS) ao mesmo tempo`);
  return {
    tipo: 'pgboss',
    enfileirarRodada: async (p) => {
      await boss.send(FILA_RODADA, p, { singletonKey: p.automacaoId, retryLimit: 0, expireInSeconds: EXPIRA_RODADA_S });
    },
    parar: () => boss.stop({ graceful: true, timeout: 10_000 }),
  };
}

/** Reserva sem DATABASE_URL: relógio em memória (não persiste; só para desenvolvimento). */
export function iniciarRelogioMemoria(o: OpcoesRelogio): Relogio {
  log.aviso('[agendador] DATABASE_URL não definida: agendador EM MEMÓRIA (sem pg-boss). Use só em desenvolvimento.');
  const emAndamento = new Set<string>();
  const t = setInterval(() => void o.tick().catch((e) => log.erro(`[agendador] tick: ${(e as Error).message}`)), 60_000);
  t.unref();
  return {
    tipo: 'memoria',
    enfileirarRodada: async (p) => {
      if (emAndamento.has(p.automacaoId)) return;
      emAndamento.add(p.automacaoId);
      void o
        .rodada(p)
        .catch((e) => log.erro(`[agendador] rodada: ${(e as Error).message}`))
        .finally(() => emAndamento.delete(p.automacaoId));
    },
    parar: async () => clearInterval(t),
  };
}
