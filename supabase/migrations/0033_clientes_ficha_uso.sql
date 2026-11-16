-- 0033 — Gestão de clientes no /admin (item 4c, K; 16/11/2026).
--
--   * `customer_profiles`: ficha do cliente que SÓ o administrador vê (nome, WhatsApp, e-mail de contato, origem da venda e
--     observações). É dado pessoal. RLS ligada, SEM política e `revoke all` de `anon` e `authenticated`: nem o próprio
--     cliente lê a ficha dele pelo navegador. Só o worker (service_role) lê e grava. Some junto com a conta
--     (`on delete cascade`): o titular que pede exclusão não deixa ficha para trás.
--   * `admin_uso_por_conta(desde)`: uma consulta só devolve, por conta, quantos grupos de disparo, quantos posts enviados desde
--     `desde` e se o WhatsApp está conectado (a lista do /admin não faz uma consulta por linha). `security invoker` e SEM
--     `execute` para o navegador: só o service_role chama.
-- Pode rodar mais de uma vez.

create table if not exists public.customer_profiles (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  full_name text check (full_name is null or char_length(full_name) between 1 and 120),
  whatsapp text check (whatsapp is null or whatsapp ~ '^[0-9]{10,15}$'),
  contact_email text check (contact_email is null or char_length(contact_email) between 3 and 254),
  sale_origin text check (sale_origin is null or char_length(sale_origin) between 1 and 80),
  notes text check (notes is null or char_length(notes) between 1 and 2000),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.customer_profiles is 'Ficha do cliente (dado pessoal) só do administrador. Nunca exposta ao próprio cliente: RLS sem política e revoke total.';

alter table public.customer_profiles enable row level security;
revoke all on public.customer_profiles from anon, authenticated;

create or replace function public.admin_uso_por_conta(p_desde timestamptz)
returns table (account_id uuid, grupos bigint, disparos bigint, whatsapp_conectado boolean)
language sql stable security invoker set search_path = public as $$
  with g as (select d.account_id, count(*) as n from public.dispatch_groups d group by d.account_id),
       s as (select d.account_id, count(*) as n from public.dispatches d where d.status = 'enviado' and d.created_at >= p_desde group by d.account_id),
       w as (select c.account_id, bool_or(c.status = 'conectado') as ok from public.channel_whatsapp c group by c.account_id)
  select a.id, coalesce(g.n, 0), coalesce(s.n, 0), coalesce(w.ok, false)
  from public.accounts a
  left join g on g.account_id = a.id
  left join s on s.account_id = a.id
  left join w on w.account_id = a.id;
$$;
revoke execute on function public.admin_uso_por_conta(timestamptz) from public, anon, authenticated;
grant execute on function public.admin_uso_por_conta(timestamptz) to service_role;
