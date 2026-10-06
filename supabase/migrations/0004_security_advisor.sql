-- 0004 — Avisos do Supabase Security Advisor e de desempenho de RLS
-- Aplicar ANTES de subir o worker da Fase 2 (não depende dele e não quebra o painel).
-- Teste local: supabase/tests/README.md.

-- 1) Funções de gatilho não precisam ser chamadas por RPC (/rest/v1/rpc/...).
--    O gatilho continua disparando: o Postgres só confere EXECUTE na hora de criar o trigger.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- rls_auto_enable() não foi criada por nenhuma migration nossa (alguns projetos Supabase têm).
-- Só revoga se existir, com qualquer assinatura, para a migration não falhar em projeto que não tem.
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'rls_auto_enable'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- 2) is_member: (select auth.uid()) é avaliado uma vez por consulta, não uma vez por linha
--    (aviso "Auth RLS Initialization Plan"). Mesma assinatura e mesmo comportamento.
create or replace function public.is_member(acc uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from account_members where account_id = acc and user_id = (select auth.uid()));
$$;

-- Deslogado (anon) não tem conta: não precisa chamar is_member.
-- authenticated PRECISA manter: as políticas RLS rodam com o papel do usuário logado.
revoke execute on function public.is_member(uuid) from public, anon;
grant execute on function public.is_member(uuid) to authenticated, service_role;

-- 3) Políticas que usavam auth.uid() direto.
alter policy proprio_membro on public.account_members using (user_id = (select auth.uid()));
alter policy proprio_perfil on public.profiles
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 4) marketplace_status: view com o privilégio do dono — intencional (o advisor avisa "Security Definer View").
--    security_barrier: impede que um filtro do usuário rode antes do is_member e vaze linha de outra conta.
alter view public.marketplace_status set (security_barrier = true);
comment on view public.marketplace_status is
  'Intencional: roda com o privilégio do dono para o painel ler o status das credenciais sem acessar '
  'marketplace_credentials (bloqueada para anon/authenticated, guarda os segredos cifrados). '
  'A linha só aparece para membros da conta (where is_member(account_id)). Não expõe as colunas cifradas. '
  'Teste: supabase/tests/02_testes_rls.sql.';
