-- 0025 — Licenças de acesso e vencimento do plano (item 4a, 16/11/2026).
--
-- Venda manual: o dono gera uma licença no painel, entrega ao cliente, e o cliente a cola para criar a conta ou renovar.
--   * `license_keys` (nova): guarda só o HMAC-SHA256 da licença (a chave do HMAC é variável de ambiente do worker,
--     LICENSE_HMAC_KEY); o texto da licença nunca chega ao banco. RLS ligada, SEM policy e `revoke all` do navegador:
--     nem `anon` nem `authenticated` leem ou escrevem; só o worker (service_role). Por isso não há `private.is_member`
--     aqui: a tabela não pertence a uma conta, pertence à plataforma.
--   * Uso único: o worker resgata com UM `update … where redeemed_at is null and revoked_at is null … returning`.
--   * `accounts.plan_expires_on` (date, dia de Brasília): vencimento do plano. Nulo = sem prazo. Conta `owner` e
--     `cortesia` não podem ter data (check). Contas existentes ficam nulas: ninguém vence por causa desta migration.
--   * `trial_ends_at` e `plan_renews_at` (0001) continuam como estão e continuam sem uso pelo código.
-- O navegador não escreve em `accounts.plan_expires_on`: o UPDATE do navegador em accounts é só `name` e `timezone` (0002).
-- Pode rodar mais de uma vez.

alter table public.accounts add column if not exists plan_expires_on date;
comment on column public.accounts.plan_expires_on is
  'Último dia do plano pago (dia de Brasília). Nulo = sem prazo. Depois dele: 7 dias de carência e então bloqueio (regra em packages/core/src/assinatura.ts).';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'accounts_prazo_so_pago' and conrelid = 'public.accounts'::regclass) then
    alter table public.accounts add constraint accounts_prazo_so_pago check (plan_expires_on is null or plan_id not in ('owner', 'cortesia'));
  end if;
end $$;

create table if not exists public.license_keys (
  id uuid primary key default gen_random_uuid(),
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  plan_id text not null references public.plans(id) check (plan_id in ('basico', 'profissional', 'premium')),
  days integer not null check (days between 1 and 730),
  label text not null check (char_length(label) between 1 and 80),
  redeemable_until date not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  redeemed_at timestamptz,
  redeemed_account_id uuid references public.accounts(id) on delete set null,
  revoked_at timestamptz,
  constraint license_keys_conta_so_se_usada check (redeemed_account_id is null or redeemed_at is not null),
  constraint license_keys_usada_ou_revogada check (not (redeemed_at is not null and revoked_at is not null))
);
comment on table public.license_keys is
  'Licenças de acesso vendidas à mão. Só o HMAC da licença é guardado. Só o worker (service_role) lê e grava.';

alter table public.license_keys enable row level security;
revoke all on public.license_keys from anon, authenticated;

create index if not exists license_keys_criada on public.license_keys (created_at desc);
create index if not exists license_keys_conta on public.license_keys (redeemed_account_id);
