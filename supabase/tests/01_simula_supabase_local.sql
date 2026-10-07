-- SÓ PARA TESTE LOCAL (Postgres puro). NÃO rodar no Supabase: lá isso já existe.
-- Imita o mínimo do Supabase para as migrations e os testes de RLS rodarem:
-- papéis anon/authenticated/service_role, schema auth, auth.users e auth.uid() lendo o JWT da sessão.
-- Papéis são do servidor inteiro (não do banco): só cria se ainda não existir.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then create role supabase_auth_admin nologin; end if;
end $$;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb->>'sub', '')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
-- O Supabase dá estes privilégios padrão no schema public (por isso as migrations precisam de revoke).
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
-- Função que o Supabase cria sozinho em alguns projetos (o advisor reclama dela). Existe aqui para testar o revoke.
create function public.rls_auto_enable() returns event_trigger language plpgsql as $$ begin end $$;
-- Quem grava em auth.users no Supabase de verdade (o cadastro): não é dono da função do gatilho.
grant usage on schema auth to supabase_auth_admin;
grant insert, select on auth.users to supabase_auth_admin;
