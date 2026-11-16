-- 0024 — Campanhas sem Meta (16/11/2026).
--
-- `campaigns` existe desde a 0001 (nunca usada) com a policy `membro_campaigns` FOR ALL: o navegador podia gravar.
-- Agora só o worker grava, porque ele confere o que o RLS não consegue: que o link e cada id de `destination_ids`
-- (um uuid[] sem chave estrangeira) são da mesma conta e que os grupos são de WhatsApp.
--   * `campaigns`: leitura só para membro (`private.is_member`), navegador sem escrita, fim nunca antes do início.
--   * `campaign_spend` (nova): gasto digitado à mão, em CENTAVOS INTEIROS (`integer`, nunca float). `day` nulo = vale
--     para o período todo; com dia = entra na tabela diária. Vários lançamentos no mesmo dia somam.
--   * `meta_campaign_id` fica na tabela, sem uso (Meta Ads está fora; tirar a coluna não ganha nada).
-- Pode rodar mais de uma vez.

-- ---------------------------------------------------------------- campaigns (0001)
drop policy if exists membro_campaigns on public.campaigns;
drop policy if exists leitura_campaigns on public.campaigns;
create policy leitura_campaigns on public.campaigns
  for select using (private.is_member(account_id));

revoke insert, update, delete, truncate on public.campaigns from anon, authenticated;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'campaigns_periodo_ok' and conrelid = 'public.campaigns'::regclass) then
    alter table public.campaigns add constraint campaigns_periodo_ok check (ends_on is null or starts_on is null or ends_on >= starts_on);
  end if;
end $$;

create index if not exists campaigns_conta on public.campaigns (account_id, created_at desc);

-- ---------------------------------------------------------------- campaign_spend (nova)
create table if not exists public.campaign_spend (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  day date,
  amount_cents integer not null check (amount_cents > 0),
  created_at timestamptz not null default now()
);
comment on table public.campaign_spend is
  'Gasto de campanha digitado à mão, em centavos inteiros. day nulo = total do período. Só o worker grava.';

alter table public.campaign_spend enable row level security;
drop policy if exists leitura_campaign_spend on public.campaign_spend;
create policy leitura_campaign_spend on public.campaign_spend
  for select using (private.is_member(account_id));

revoke all on public.campaign_spend from anon, authenticated;
revoke insert, update, delete, truncate on public.campaign_spend from anon, authenticated;
grant select on public.campaign_spend to authenticated;

create index if not exists campaign_spend_campanha on public.campaign_spend (campaign_id);
