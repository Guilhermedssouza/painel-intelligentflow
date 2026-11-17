-- 0035 — Remove a FK accounts.paid_plan_id → plans (incidente de 16/11/2026).
--
-- A 0031 criou `accounts.paid_plan_id references plans(id)`. Com duas FKs de accounts para plans, o PostgREST não sabe qual
-- usar no embed `accounts(... plans(...))` do painel e responde "Could not embed because more than one relationship was found",
-- o que derrubou o painel inteiro (conta não carregava, Administração sumia).
--
-- Já aplicada em produção em 16/11/2026 (por apply_migration), e registrada aqui para o repositório não divergir do banco.
-- A integridade continua garantida pelo check `accounts_bonus_coerente` (0031) e pelo código do worker.
-- O painel agora também aponta a FK explicitamente (`plans!accounts_plan_id_fkey`), por segurança.
alter table public.accounts drop constraint if exists accounts_paid_plan_id_fkey;
