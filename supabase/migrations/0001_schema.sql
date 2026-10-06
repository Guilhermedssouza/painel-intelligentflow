-- Painel IntelligentFlow — schema inicial
-- Multiusuário desde o início: toda tabela de dado tem account_id + RLS.

create extension if not exists pgcrypto;

-- ============ Contas, membros, planos ============
create table plans (
  id text primary key,                         -- 'trial','basico','profissional','premium','owner'
  name text not null,
  price_month_cents int,
  price_year_cents int,
  max_groups int,                              -- null = ilimitado
  max_marketplaces int,
  max_dispatches_day int,
  min_interval_min int not null default 60,
  ai_offers_month int not null default 0,
  features text[] not null default '{}',       -- 'transmissao','monitoramento','links','paginas_ponte','meta_ads','campanhas','business','ia'
  active boolean not null default true
);

insert into plans (id,name,price_month_cents,max_groups,max_marketplaces,max_dispatches_day,min_interval_min,ai_offers_month,features) values
 ('trial','Teste Gratuito',0,1,1,50,60,0,'{}'),
 ('basico','Básico',2700,3,3,50,60,0,'{}'),
 ('profissional','Profissional',5700,10,4,null,15,500,'{transmissao,monitoramento,ia}'),
 ('premium','Premium',9700,null,null,null,15,2000,'{transmissao,monitoramento,ia,links,paginas_ponte,meta_ads,campanhas,business}'),
 ('owner','Dono',null,null,null,null,15,100000,'{transmissao,monitoramento,ia,links,paginas_ponte,meta_ads,campanhas,business}');

create table accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  plan_id text not null references plans(id) default 'trial',
  trial_ends_at timestamptz default now() + interval '7 days',
  plan_renews_at timestamptz,
  whatsapp_instance text unique,               -- 'if-xxxxxxxx'
  timezone text not null default 'America/Sao_Paulo',
  created_at timestamptz not null default now()
);

create table account_members (
  account_id uuid references accounts(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner','admin','member')),
  primary key (account_id, user_id)
);

create table profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  last_login_at timestamptz,
  created_at timestamptz not null default now()
);

create or replace function is_member(acc uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from account_members where account_id = acc and user_id = auth.uid());
$$;

-- ============ Marketplaces (credenciais cifradas) ============
create type marketplace as enum ('amazon','mercadolivre','shopee','aliexpress','kabum','nike','adidas','temu','shein');

create table marketplace_credentials (
  account_id uuid references accounts(id) on delete cascade,
  marketplace marketplace not null,
  public_fields jsonb not null default '{}',   -- ex.: {"tag":"meunome-20"} (não sensível, pode mostrar)
  secret_ciphertext bytea,                     -- AES-256-GCM, só worker/edge leem
  secret_iv bytea,
  secret_tag bytea,
  status text not null default 'nao_configurado' check (status in ('nao_configurado','conectado','erro','manutencao')),
  last_test_at timestamptz,
  last_test_ok boolean,
  last_error text,
  updated_at timestamptz not null default now(),
  primary key (account_id, marketplace)
);
-- O painel lê por esta view (sem os campos cifrados)
-- view com privilégio do dono, filtrada por membro (o painel não acessa a tabela direto)
create view marketplace_status as
  select account_id, marketplace, public_fields, status, last_test_at, last_test_ok, last_error, updated_at,
         secret_ciphertext is not null as configured
  from marketplace_credentials
  where is_member(account_id);

-- ============ Canais ============
create table channel_whatsapp (
  account_id uuid primary key references accounts(id) on delete cascade,
  instance_name text not null,
  status text not null default 'desconectado' check (status in ('desconectado','conectando','conectado')),
  phone text,
  profile_name text,
  updated_at timestamptz not null default now()
);

create table channel_telegram (
  account_id uuid primary key references accounts(id) on delete cascade,
  bot_username text,
  token_ciphertext bytea, token_iv bytea, token_tag bytea,
  webhook_secret text default encode(gen_random_bytes(16),'hex'),
  status text not null default 'desconectado',
  updated_at timestamptz not null default now()
);

create type channel_kind as enum ('whatsapp','telegram');

create table destinations (                    -- grupos WA e grupos/canais TG conhecidos
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  channel channel_kind not null,
  external_id text not null,                   -- jid do grupo WA (xxx@g.us) ou chat_id TG
  name text,
  participants int,
  invite_url text,
  is_admin boolean,
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (account_id, channel, external_id)
);

-- ============ Grupos de disparo ============
create table dispatch_groups (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  name text not null,
  marketplaces marketplace[] not null default '{}',
  mode text not null default 'automatico' check (mode in ('manual','automatico')),
  filters_enabled boolean not null default true,
  min_discount_pct numeric default 20,
  max_discount_pct numeric default 80,
  min_sales int,
  min_price_cents int,
  max_price_cents int,
  min_rating numeric default 4.0,
  min_reviews int default 50,
  ml_categories jsonb not null default '[]',   -- [{"id":"MLB1051","subs":["MLB1055",...]}] até 3 x 5
  ml_promotion_type text default 'todas' check (ml_promotion_type in ('todas','relampago','do_dia')),
  amazon_category text default 'all',
  shopee_category text default 'all',
  keywords_required text[] not null default '{}',
  keywords_blocked text[] not null default '{}',
  max_offers_day int not null default 10,
  peak_hours int[] not null default '{}',      -- vazio = qualquer hora da janela
  dedupe_days int not null default 7,
  extra_texts jsonb not null default '{}',     -- {"amazon":"🌟 Seja Prime...","shopee":"..."}
  template text not null,
  template_preset text,                        -- 'oferta_direta','urgencia','casual','simples','mercado','variantes','padrao_if'
  image_mode text not null default 'foto' check (image_mode in ('foto','card','nenhuma')),
  ai_copy boolean not null default false,
  require_approval boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table dispatch_group_destinations (
  group_id uuid references dispatch_groups(id) on delete cascade,
  destination_id uuid references destinations(id) on delete cascade,
  primary key (group_id, destination_id)
);

-- ============ Automações ============
create table automations (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  kind text not null check (kind in ('mix','marketplace')),
  marketplace marketplace,                     -- null quando kind = 'mix'
  mix_marketplaces marketplace[] not null default '{}',  -- vazio = todas conectadas
  fetch_enabled boolean not null default true,
  dispatch_enabled boolean not null default false,
  interval_min int not null default 60,
  window_start time not null default '08:00',
  window_end time not null default '22:00',
  last_fetch_at timestamptz,
  last_dispatch_at timestamptz,
  next_cycle_at timestamptz,
  unique (account_id, kind, marketplace)
);

create table automation_groups (
  automation_id uuid references automations(id) on delete cascade,
  group_id uuid references dispatch_groups(id) on delete cascade,
  primary key (automation_id, group_id)
);

-- ============ Fila e envios ============
create table queue_items (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  group_id uuid not null references dispatch_groups(id) on delete cascade,
  marketplace marketplace not null,
  external_id text not null,
  title text not null,
  url text not null,
  affiliate_url text,
  image_url text,
  card_url text,
  price_cents int not null,
  original_price_cents int,
  discount_pct numeric,
  coupon text,
  installments jsonb,
  unit_price jsonb,
  rating numeric,
  reviews int,
  sales int,
  custom_text text,                            -- texto editado à mão na fila/produção
  source text not null default 'automacao' check (source in ('automacao','busca_manual','disparo_manual','extensao')),
  status text not null default 'pendente' check (status in ('pendente','aprovado','enviando','enviado','falhou','pulado')),
  position int,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index on queue_items (account_id, group_id, status, created_at);
create index queue_dedupe on queue_items (group_id, marketplace, external_id, created_at desc);  -- dedupe por dedupe_days é feita no worker

create table dispatches (                      -- um por destino
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  queue_item_id uuid references queue_items(id) on delete set null,
  group_id uuid references dispatch_groups(id) on delete set null,
  destination_id uuid references destinations(id) on delete set null,
  channel channel_kind not null,
  marketplace marketplace,
  title text,
  rendered_text text,
  status text not null check (status in ('enviado','falhou')),
  error text,
  external_message_id text,
  created_at timestamptz not null default now()
);
create index on dispatches (account_id, created_at desc);

-- ============ Convite automático ============
create table invite_settings (
  account_id uuid primary key references accounts(id) on delete cascade,
  active boolean not null default false,
  destination_ids uuid[] not null default '{}',
  message text not null default 'Chama a galera! Entra no nosso grupo de ofertas: {link}',
  interval_seconds int not null default 30,
  hours int[] not null default '{}',
  updated_at timestamptz not null default now()
);

-- ============ Transmissão ============
create table broadcasts (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  text text not null,
  image_url text,
  destination_ids uuid[] not null default '{}',  -- vazio = todos
  scheduled_at timestamptz,
  interval_seconds int not null default 20,
  status text not null default 'rascunho' check (status in ('rascunho','agendada','enviando','concluida','falhou')),
  created_at timestamptz not null default now()
);

-- ============ Links, páginas ponte, campanhas, Meta Ads ============
create table smart_links (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  slug text not null unique,
  name text,
  targets jsonb not null default '[]',          -- [{"type":"wa_group","destination_id":..., "max_participants":1000}, {"type":"url","url":...}]
  rotation text not null default 'enche_e_passa' check (rotation in ('enche_e_passa','aleatorio','unico')),
  utm jsonb not null default '{}',
  bridge_page_id uuid,
  created_at timestamptz not null default now()
);

create table link_clicks (
  id bigserial primary key,
  link_id uuid not null references smart_links(id) on delete cascade,
  clicked_at timestamptz not null default now(),
  utm jsonb, referrer text, user_agent text, device text, country text
);

create table bridge_pages (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  slug text not null unique,
  title text, body text, image_url text, button_text text default 'Entrar no grupo',
  theme jsonb not null default '{}',
  meta_pixel_id text, ga_id text,
  created_at timestamptz not null default now()
);

create table meta_ad_accounts (
  account_id uuid references accounts(id) on delete cascade,
  ad_account_id text not null,
  name text,
  token_ciphertext bytea, token_iv bytea, token_tag bytea,
  primary key (account_id, ad_account_id)
);

create table meta_ad_spend (                   -- insights diários importados
  account_id uuid references accounts(id) on delete cascade,
  ad_account_id text, campaign_id text, campaign_name text,
  day date, spend_cents int, clicks int, impressions int,
  primary key (account_id, campaign_id, day)
);

create table campaigns (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  name text not null,
  meta_campaign_id text,
  smart_link_id uuid references smart_links(id) on delete set null,
  destination_ids uuid[] not null default '{}',
  starts_on date, ends_on date,
  created_at timestamptz not null default now()
);

-- ============ Monitoramento ============
create table group_member_events (
  id bigserial primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  destination_id uuid not null references destinations(id) on delete cascade,
  action text not null check (action in ('entrou','saiu','removido','promovido','rebaixado')),
  participant_hash text,                       -- hash do número, não o número
  at timestamptz not null default now()
);
create table group_daily_stats (
  destination_id uuid references destinations(id) on delete cascade,
  day date,
  participants int, joins int, leaves int,
  primary key (destination_id, day)
);

-- ============ Avisos ============
create table alerts (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  level text not null check (level in ('critico','atencao','info')),
  code text not null,                          -- 'sem_marketplace','wa_desconectado','cookie_ml_expirado',...
  message text not null,
  action_label text, action_href text,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index alerts_abertos on alerts (account_id, code) where resolved_at is null;

-- ============ IA (uso) ============
create table ai_usage (
  account_id uuid references accounts(id) on delete cascade,
  month date,
  offers int not null default 0,
  primary key (account_id, month)
);

-- ============ RLS ============
do $$
declare t text;
begin
  foreach t in array array[
    'marketplace_credentials','channel_whatsapp','channel_telegram','destinations','dispatch_groups',
    'automations','queue_items','dispatches','invite_settings','broadcasts','smart_links','bridge_pages',
    'meta_ad_accounts','meta_ad_spend','campaigns','group_member_events','alerts','ai_usage']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy membro_%1$s on %1$I for all using (is_member(account_id)) with check (is_member(account_id))', t);
  end loop;
end $$;

alter table accounts enable row level security;
create policy membro_accounts on accounts for select using (is_member(id));
create policy dono_update_accounts on accounts for update using (is_member(id));

alter table account_members enable row level security;
create policy proprio_membro on account_members for select using (user_id = auth.uid());

alter table profiles enable row level security;
create policy proprio_perfil on profiles for all using (user_id = auth.uid()) with check (user_id = auth.uid());

alter table plans enable row level security;
create policy planos_publicos on plans for select using (true);

-- tabelas filhas: acesso pelo grupo/automação/link pai
alter table dispatch_group_destinations enable row level security;
create policy via_grupo on dispatch_group_destinations for all
  using (exists (select 1 from dispatch_groups g where g.id = group_id and is_member(g.account_id)))
  with check (exists (select 1 from dispatch_groups g where g.id = group_id and is_member(g.account_id)));

alter table automation_groups enable row level security;
create policy via_automacao on automation_groups for all
  using (exists (select 1 from automations a where a.id = automation_id and is_member(a.account_id)))
  with check (exists (select 1 from automations a where a.id = automation_id and is_member(a.account_id)));

alter table link_clicks enable row level security;
create policy via_link on link_clicks for select
  using (exists (select 1 from smart_links l where l.id = link_id and is_member(l.account_id)));

alter table group_daily_stats enable row level security;
create policy via_destino on group_daily_stats for select
  using (exists (select 1 from destinations d where d.id = destination_id and is_member(d.account_id)));

-- Segredos: o navegador (anon/authenticated) não toca nessas tabelas.
-- Escrita só pelas Edge Functions / worker com service_role. Leitura pelo painel via views/colunas liberadas.
revoke all on marketplace_credentials from anon, authenticated;
revoke all on marketplace_status from anon;
grant select on marketplace_status to authenticated;

revoke all on channel_telegram from anon, authenticated;
grant select (account_id, bot_username, status, updated_at) on channel_telegram to authenticated;

revoke all on meta_ad_accounts from anon, authenticated;
grant select (account_id, ad_account_id, name) on meta_ad_accounts to authenticated;

-- ============ Cadastro: cria conta automaticamente ============
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare acc uuid;
begin
  insert into accounts (name) values (coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)))
  returning id into acc;
  update accounts set whatsapp_instance = 'if-' || substr(replace(acc::text,'-',''),1,8) where id = acc;
  insert into account_members (account_id, user_id, role) values (acc, new.id, 'owner');
  insert into profiles (user_id, display_name) values (new.id, new.raw_user_meta_data->>'name');
  insert into invite_settings (account_id) values (acc);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();
