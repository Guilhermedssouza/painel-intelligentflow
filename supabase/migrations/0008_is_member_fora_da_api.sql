-- 0008 — Fase 4B: tira `is_member` da API pública (advisor "Signed-In Users Can Execute SECURITY DEFINER Function").
--
-- O pedido era revogar o `execute` de `authenticated`. Isso NÃO dá para fazer: as políticas RLS chamam is_member com
-- o papel de quem consulta, então sem esse privilégio TODA leitura do navegador falha com
-- "permission denied for function is_member" (testado no Postgres 16: select em accounts como authenticated).
-- O 02_testes_rls.sql já exigia isso desde a 0004 ("authenticated PRECISA manter").
--
-- O que o advisor quer é que a função não seja chamável por /rest/v1/rpc/is_member. O PostgREST só expõe os schemas
-- configurados (no Supabase: public e graphql_public), então a função vai para um schema próprio, fora da API:
--   - `alter function ... set schema` mantém o OID: todas as políticas e a view marketplace_status, que guardam a
--     função pelo OID, continuam valendo sem recriar nenhuma;
--   - authenticated mantém `execute` + `usage` no schema (o RLS precisa); anon não tem nem uma coisa nem outra.
-- Migrations futuras que criarem política devem chamar `private.is_member(...)`.
-- Pode rodar mais de uma vez.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

do $$ begin
  if to_regprocedure('public.is_member(uuid)') is not null then
    alter function public.is_member(uuid) set schema private;
  end if;
end $$;

revoke execute on function private.is_member(uuid) from public, anon;
grant execute on function private.is_member(uuid) to authenticated, service_role;
