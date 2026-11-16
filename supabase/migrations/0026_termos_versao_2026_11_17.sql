-- 0026 — Versão 2026-11-17 dos documentos legais (item 4b, 16/11/2026).
--
-- O texto mudou: Termos, Privacidade e Contato passam a descrever a licença de acesso (item 4a):
--   * licença pessoal, de uso único e intransferível; conta com uso abusivo pode ser suspensa;
--   * prazo em dias a partir do resgate, sem renovação automática e sem cobrança recorrente;
--   * vencimento com 7 dias de carência e bloqueio depois; dados preservados até pedido do titular;
--   * renovação soma os dias (ou conta de hoje, se já venceu) e a conta passa para o plano da licença nova;
--   * reembolso em 7 dias corridos a partir do resgate (CDC, art. 49); contato só pelo WhatsApp;
--   * Privacidade: data de vencimento e registro de resgate da licença (só o hash do código).
-- Regra da 0020: texto novo = nova data em VERSAO_TERMOS (packages/core/src/legal.ts) + migration recriando
-- handle_new_user com a data ACRESCENTADA à lista. '2026-11-14' e '2026-11-16' continuam na lista: quem se cadastra
-- com o painel ainda aberto numa versão antiga leu aquele texto, e é ele que fica registrado.
-- O corpo da função é o da 0023 (a 0025 não o mexeu); só a lista muda. `create or replace` mantém os privilégios
-- (0004: sem execute para o navegador). O teste packages/core/test/legal.test.ts lê ESTA migration.
-- Pode rodar mais de uma vez.

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  acc uuid;
  versao text := new.raw_user_meta_data->>'terms_version';
  -- Versões publicadas dos documentos. Texto novo = nova migration acrescentando a data aqui (ver o cabeçalho).
  versoes_conhecidas constant text[] := array['2026-11-14', '2026-11-16', '2026-11-17'];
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
