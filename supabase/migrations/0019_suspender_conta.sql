-- Suspender conta pela Administração (30/10/2026). Conta suspensa: o worker recusa todas as rotas dela e as automações
-- dela não rodam; os dados ficam (reativar volta tudo). Só o worker (service_role) escreve: o navegador já não tem UPDATE
-- em accounts (0004), então ninguém se "dessuspende" pelo painel.
alter table public.accounts add column if not exists suspended_at timestamptz;
alter table public.accounts add column if not exists suspended_reason text;
comment on column public.accounts.suspended_at is 'Preenchido = conta suspensa pela Administração (worker recusa as rotas e não roda as automações).';
