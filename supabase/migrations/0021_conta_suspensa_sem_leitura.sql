-- 0021 — Conta suspensa não lê nem escreve pelo navegador (16/11/2026; limitação registrada no PR #41).
--
-- Antes: a suspensão (0019) só valia no worker (403 nas rotas, automações paradas). O login continuava e o painel lia
-- direto do Supabase tudo da própria conta. Agora `private.is_member` recusa a conta com `suspended_at` preenchido:
-- como toda política de conta e a view marketplace_status passam por ela, a conta suspensa deixa de ler e de escrever.
--   * `create or replace` mantém o OID, o schema `private`, o dono e os privilégios da 0008 (authenticated executa,
--     anon não): nenhuma política precisa ser recriada.
--   * Reativar (suspended_at = null, feito pelo worker) devolve tudo na hora.
--   * NÃO passam por is_member, e continuam legíveis para quem está suspenso: o próprio vínculo (account_members), o
--     próprio perfil (profiles), a tabela pública de planos e a própria linha de platform_admins. É pelo vínculo sem
--     conta visível que o painel mostra "Conta suspensa" em vez de um erro genérico.
--   * O login em si (Supabase Auth) não é bloqueado: a pessoa entra e vê só o aviso de suspensão.
--   * A Administração não usa is_member: o worker lê com a service_role (ignora RLS) e o menu lê platform_admins.
-- Pode rodar mais de uma vez.

create or replace function private.is_member(acc uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from account_members m
    join accounts a on a.id = m.account_id
    where m.account_id = acc
      and m.user_id = (select auth.uid())
      and a.suspended_at is null
  );
$$;

revoke execute on function private.is_member(uuid) from public, anon;
grant execute on function private.is_member(uuid) to authenticated, service_role;
