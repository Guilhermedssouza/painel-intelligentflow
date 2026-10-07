-- 0007 — Fase 4, parte A: automações por RODADAS, anti-ban por destino, dedupe por destino e modo geral.
--
-- 1. (e) Índice duplicado em dispatches apontado pelo Supabase Advisor: a 0006 criou `dispatches_conta_data`
--    com as mesmas colunas do índice da 0001 (`dispatches_account_id_created_at_idx`). Fica o da 0001.
-- 2. (b) dispatch_groups.max_informed_discount_pct: teto do desconto INFORMADO pela loja (Shopee), padrão 70.
-- 3. automations: uma por grupo de disparo (kind 'grupo') ou Mix; rodadas com intervalo (mín. 15 min), janela BRT,
--    itens por rodada POR CANAL, intervalo aleatório entre posts, switch "Enviar no WhatsApp" (desligado por padrão),
--    pausa automática e estado do rodízio de categorias do modo geral.
-- 4. automation_settings: tetos por destino (hora/dia, por canal), teto por instância WhatsApp e "Pausar todas".
-- 5. automation_runs: histórico de rodadas e trava "uma rodada por automação por vez" (índice único parcial).
-- 6. queue_items: origem (palavra/categoria que achou o item), rodada que reservou o item, quando foi rebuscado.
-- 7. dispatches: automação e rodada de cada envio; índice por destino (dedupe e tetos por destino).
-- 8. Automações, configurações e rodadas: navegador só LÊ (o worker valida e grava).
-- 9. Schema próprio do pg-boss (fila/agendador), fora do public e sem acesso de anon/authenticated.
-- Pode rodar mais de uma vez.

-- 1
drop index if exists dispatches_conta_data;

-- 2
alter table dispatch_groups add column if not exists max_informed_discount_pct numeric default 70;

-- 3
alter table automations drop constraint if exists automations_kind_check;
alter table automations add constraint automations_kind_check check (kind in ('mix', 'grupo', 'marketplace'));
alter table automations
  add column if not exists group_id uuid references dispatch_groups(id) on delete cascade,
  add column if not exists items_per_round_tg int not null default 10,
  add column if not exists items_per_round_wa int not null default 3,
  add column if not exists gap_tg_min_s int not null default 60,
  add column if not exists gap_tg_max_s int not null default 180,
  add column if not exists gap_wa_min_s int not null default 120,
  add column if not exists gap_wa_max_s int not null default 300,
  add column if not exists send_whatsapp boolean not null default false,
  add column if not exists paused_reason text,
  add column if not exists paused_at timestamptz,
  add column if not exists state jsonb not null default '{}',
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();
alter table automations alter column interval_min set default 180;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'automations_regras_rodada') then
    alter table automations add constraint automations_regras_rodada check (
      interval_min in (15, 20, 30, 45, 60, 120, 180, 240, 300)
      and items_per_round_tg between 0 and 50
      and items_per_round_wa between 0 and 20
      and gap_tg_min_s >= 60 and gap_tg_max_s >= gap_tg_min_s and gap_tg_max_s <= 900
      and gap_wa_min_s >= 120 and gap_wa_max_s >= gap_wa_min_s and gap_wa_max_s <= 1800
      and (kind <> 'grupo' or group_id is not null)
    ) not valid;
  end if;
end $$;
create unique index if not exists automations_uma_por_grupo on automations (group_id) where kind = 'grupo';
create index if not exists automations_proxima on automations (next_cycle_at) where dispatch_enabled;

-- 4
create table if not exists automation_settings (
  account_id uuid primary key references accounts(id) on delete cascade,
  paused_all boolean not null default false,
  paused_all_at timestamptz,
  cap_hour_tg int not null default 15 check (cap_hour_tg between 1 and 60),
  cap_hour_wa int not null default 6 check (cap_hour_wa between 1 and 30),
  cap_day_tg int not null default 60 check (cap_day_tg between 1 and 500),
  cap_day_wa int not null default 25 check (cap_day_wa between 1 and 200),
  cap_hour_wa_instance int not null default 20 check (cap_hour_wa_instance between 1 and 120),
  updated_at timestamptz not null default now()
);

-- 5
create table if not exists automation_runs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  automation_id uuid not null references automations(id) on delete cascade,
  trigger text not null check (trigger in ('agenda', 'manual')),
  scheduled_for timestamptz,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'rodando' check (status in ('rodando', 'concluida', 'interrompida', 'pausada', 'fim_da_janela', 'erro')),
  reason text,
  marketplaces marketplace[] not null default '{}',
  origins text[] not null default '{}',
  fetched int not null default 0,
  queued int not null default 0,
  sent_tg int not null default 0,
  sent_wa int not null default 0,
  discarded int not null default 0,
  discards jsonb not null default '[]',
  notes jsonb not null default '[]'
);
-- Trava: uma rodada por automação por vez (a segunda dá 23505 e o worker não começa).
create unique index if not exists automation_runs_uma_por_vez on automation_runs (automation_id) where status = 'rodando';
create index if not exists automation_runs_conta on automation_runs (account_id, started_at desc);
create index if not exists automation_runs_automacao on automation_runs (automation_id, started_at desc);

-- 6
alter table queue_items
  add column if not exists origin text,
  add column if not exists run_id uuid references automation_runs(id) on delete set null,
  add column if not exists refreshed_at timestamptz;

-- 7
alter table dispatches
  add column if not exists automation_id uuid references automations(id) on delete set null,
  add column if not exists run_id uuid references automation_runs(id) on delete set null;
create index if not exists dispatches_destino on dispatches (account_id, destination_id, created_at desc);

-- 8
alter table automations enable row level security;
alter table automation_groups enable row level security;
alter table automation_settings enable row level security;
alter table automation_runs enable row level security;

drop policy if exists membro_automations on automations;
drop policy if exists leitura_automations on automations;
create policy leitura_automations on automations for select using (is_member(account_id));

drop policy if exists via_automacao on automation_groups;
drop policy if exists leitura_automation_groups on automation_groups;
create policy leitura_automation_groups on automation_groups for select
  using (exists (select 1 from automations a where a.id = automation_id and is_member(a.account_id)));

drop policy if exists leitura_automation_settings on automation_settings;
create policy leitura_automation_settings on automation_settings for select using (is_member(account_id));

drop policy if exists leitura_automation_runs on automation_runs;
create policy leitura_automation_runs on automation_runs for select using (is_member(account_id));

revoke insert, update, delete, truncate on automations, automation_groups, automation_settings, automation_runs from anon, authenticated;
revoke all on automation_settings, automation_runs from anon;

-- 9
create schema if not exists pgboss;
revoke all on schema pgboss from public;
revoke all on schema pgboss from anon, authenticated;
alter default privileges in schema pgboss revoke all on tables from public;
alter default privileges in schema pgboss revoke all on functions from public;
alter default privileges in schema pgboss revoke all on sequences from public;
