-- 0020 — Aceite dos Termos de uso e da Política de Privacidade no cadastro (14/11/2026).
--
-- O painel manda a versão dos documentos (data 'AAAA-MM-DD') nos metadados do cadastro; o gatilho handle_new_user grava
-- o aceite com a hora DO SERVIDOR. O navegador não escolhe a data nem escreve nesta tabela (regra 8 do CLAUDE.md).
--   * O gatilho só grava o aceite de uma versão que ele CONHECE (lista `versoes_conhecidas`, hoje só '2026-11-14').
--     Data válida mas fora da lista ('2099-01-01', '1999-01-01') não grava: ninguém aceita um texto que não existe.
--   * TROCAR O TEXTO de qualquer um dos três documentos exige, juntos: nova data em VERSAO_TERMOS
--     (packages/core/src/legal.ts) e uma NOVA MIGRATION recriando handle_new_user com a data nova na lista.
--     Sem a migration, o painel manda uma versão que o banco não conhece e os cadastros ficam SEM aceite gravado.
--     O teste packages/core/test/legal.test.ts falha se VERSAO_TERMOS não estiver na lista.
--   * Sem versão conhecida nos metadados (conta criada pela Administração, cadastro antigo, chamada direta à API), o
--     cadastro segue e NENHUM aceite é gravado: a falta da linha é a informação.
--   * Excluir a conta ou o login apaga o aceite junto (cascade).
-- Pode rodar mais de uma vez.

create table if not exists public.terms_acceptances (
  id bigint generated always as identity primary key,
  account_id uuid not null references public.accounts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  terms_version text not null check (terms_version ~ '^\d{4}-\d{2}-\d{2}$'),
  accepted_at timestamptz not null default now(),
  unique (user_id, terms_version)
);
comment on table public.terms_acceptances is
  'Aceite dos Termos/Privacidade. Só o gatilho handle_new_user grava; o painel só lê os aceites da própria conta.';

alter table public.terms_acceptances enable row level security;
drop policy if exists membro_terms_acceptances on public.terms_acceptances;
create policy membro_terms_acceptances on public.terms_acceptances
  for select using (private.is_member(account_id));

revoke all on public.terms_acceptances from anon, authenticated;
revoke insert, update, delete, truncate on public.terms_acceptances from anon, authenticated;
grant select on public.terms_acceptances to authenticated;

create index if not exists terms_acceptances_conta on public.terms_acceptances (account_id);

-- Mesmo gatilho da 0001, mais o aceite. `create or replace` mantém os privilégios (0004: sem execute para o navegador).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  acc uuid;
  versao text := new.raw_user_meta_data->>'terms_version';
  -- Versões publicadas dos documentos. Texto novo = nova migration acrescentando a data aqui (ver o cabeçalho).
  versoes_conhecidas constant text[] := array['2026-11-14'];
begin
  insert into accounts (name) values (coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)))
  returning id into acc;
  update accounts set whatsapp_instance = 'if-' || substr(replace(acc::text,'-',''),1,8) where id = acc;
  insert into account_members (account_id, user_id, role) values (acc, new.id, 'owner');
  insert into profiles (user_id, display_name) values (new.id, new.raw_user_meta_data->>'name');
  insert into invite_settings (account_id) values (acc);
  -- A data vem de now(): qualquer "accepted_at" mandado pelo navegador é ignorado.
  if versao = any (versoes_conhecidas) then
    insert into terms_acceptances (account_id, user_id, terms_version) values (acc, new.id, versao);
  end if;
  return new;
end $$;
