-- 0023 — Versão 2026-11-16 dos documentos legais (16/11/2026).
--
-- O texto mudou (item 2 das limitações do PR #41):
--   * Privacidade §8: a conexão do WhatsApp passa a ser removida automaticamente na exclusão da conta (antes: à mão),
--     e o registro administrativo da exclusão guarda o nome técnico da conexão;
--   * Privacidade §4: o clique no botão da página ponte também é registrado (migration 0022);
--   * Termos §10: conta suspensa fica sem acesso ao painel (migration 0021).
-- Regra da 0020: texto novo = nova data em VERSAO_TERMOS (packages/core/src/legal.ts) + migration recriando
-- handle_new_user com a data ACRESCENTADA à lista. A '2026-11-14' continua na lista: quem se cadastra com o painel
-- ainda aberto na versão antiga leu aquele texto, e é ele que fica registrado.
-- O corpo da função é o da 0020; só a lista muda. `create or replace` mantém os privilégios (0004: sem execute para o
-- navegador). O teste packages/core/test/legal.test.ts lê ESTA migration.
-- Pode rodar mais de uma vez.

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  acc uuid;
  versao text := new.raw_user_meta_data->>'terms_version';
  -- Versões publicadas dos documentos. Texto novo = nova migration acrescentando a data aqui (ver o cabeçalho).
  versoes_conhecidas constant text[] := array['2026-11-14', '2026-11-16'];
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
