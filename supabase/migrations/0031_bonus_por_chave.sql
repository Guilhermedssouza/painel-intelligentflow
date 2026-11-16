-- 0031 — Bônus por chave (item 4c, H; 16/11/2026).
--
-- Promoção opcional por licença: ex. licença Básico de 90 dias COM bônus de Premium nos primeiros 30 dias. O bônus fica
-- DENTRO do prazo pago (não soma dias) e a conta volta sozinha ao plano pago.
--   license_keys.bonus_plan_id / bonus_days : o bônus da licença (nulos = sem bônus). O plano do bônus é vendável,
--                                             diferente e SUPERIOR ao plano da licença; 1 ≤ bonus_days ≤ days.
--   accounts.paid_plan_id    : plano PAGO enquanto há bônus (nulo = sem bônus; durante o bônus `plan_id` é o do bônus).
--   accounts.bonus_ends_on   : ÚLTIMO dia do bônus, inclusive (dia de Brasília). Nulo = sem bônus.
--   accounts.bonus_used_at   : quando a conta começou o bônus. Nunca volta a nulo (um bônus por conta, uma vez só).
-- O vencimento (`plan_expires_on`) continua sendo o do prazo pago. Quem decide o plano que vale AGORA é o worker, pela
-- regra `planoEfetivo` (packages/core/src/bonus.ts): no dia seguinte ao último dia do bônus vale o plano pago mesmo que o
-- job que devolve `plan_id` ainda não tenha rodado.
-- O navegador NÃO escreve nestas colunas: o UPDATE do navegador em accounts é só `name` e `timezone` (0002); license_keys
-- segue com RLS, sem policy e `revoke all` (0025). Nenhuma policy, função ou view do banco lê `plan_id` (conferido).
-- Pode rodar mais de uma vez.

-- ===== Licença =====
alter table public.license_keys add column if not exists bonus_plan_id text references public.plans(id);
alter table public.license_keys add column if not exists bonus_days integer;
comment on column public.license_keys.bonus_plan_id is 'Plano do bônus promocional desta licença (nulo = sem bônus). Superior a plan_id.';
comment on column public.license_keys.bonus_days is 'Dias do bônus, de 1 até days. O bônus fica dentro do prazo pago.';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'license_keys_bonus_completo' and conrelid = 'public.license_keys'::regclass) then
    alter table public.license_keys add constraint license_keys_bonus_completo check ((bonus_plan_id is null) = (bonus_days is null));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'license_keys_bonus_dias' and conrelid = 'public.license_keys'::regclass) then
    alter table public.license_keys add constraint license_keys_bonus_dias check (bonus_days is null or bonus_days between 1 and days);
  end if;
  -- Escada: basico (1) < profissional (2) < premium (3). Fora dela o `case` dá nulo, então a lista é conferida à parte.
  if not exists (select 1 from pg_constraint where conname = 'license_keys_bonus_superior' and conrelid = 'public.license_keys'::regclass) then
    alter table public.license_keys add constraint license_keys_bonus_superior check (
      bonus_plan_id is null or (
        bonus_plan_id in ('basico', 'profissional', 'premium')
        and (case bonus_plan_id when 'basico' then 1 when 'profissional' then 2 else 3 end)
          > (case plan_id when 'basico' then 1 when 'profissional' then 2 else 3 end)
      )
    );
  end if;
end $$;

-- ===== Conta =====
alter table public.accounts add column if not exists paid_plan_id text references public.plans(id);
alter table public.accounts add column if not exists bonus_ends_on date;
alter table public.accounts add column if not exists bonus_used_at timestamptz;
comment on column public.accounts.paid_plan_id is 'Plano PAGO enquanto há bônus ativo (plan_id é o do bônus). Nulo = sem bônus.';
comment on column public.accounts.bonus_ends_on is 'Último dia do bônus, inclusive (Brasília). Depois dele vale paid_plan_id (o worker devolve plan_id de hora em hora).';
comment on column public.accounts.bonus_used_at is 'Quando a conta começou o bônus promocional. Um por conta: nunca volta a nulo.';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'accounts_bonus_coerente' and conrelid = 'public.accounts'::regclass) then
    alter table public.accounts add constraint accounts_bonus_coerente check (
      (paid_plan_id is null and bonus_ends_on is null)
      or (
        paid_plan_id is not null and bonus_ends_on is not null and bonus_used_at is not null
        and plan_id in ('basico', 'profissional', 'premium') and paid_plan_id in ('basico', 'profissional', 'premium')
        and (case plan_id when 'basico' then 1 when 'profissional' then 2 else 3 end)
          > (case paid_plan_id when 'basico' then 1 when 'profissional' then 2 else 3 end)
      )
    );
  end if;
end $$;

-- A devolução do plano varre só as contas em bônus.
create index if not exists accounts_bonus_vence on public.accounts (bonus_ends_on) where paid_plan_id is not null;
