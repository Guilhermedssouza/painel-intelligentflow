-- 0034 — Versão 2026-11-19 dos documentos legais (item 4c, M; 16/11/2026).
--
-- O texto mudou (Termos, Privacidade e Contato):
--   * Termos, item 7: bônus promocional por licença (plano maior temporário, só até a data informada, volta ao plano pago, não
--     prorroga o vencimento, um por conta);
--   * Termos e Contato, reembolso: 7 dias corridos a partir da compra (como antes); passados os 7 dias não há reembolso por
--     arrependimento, sem prejuízo dos direitos previstos em lei em caso de defeito ou falha do serviço (CDC, arts. 18 e 20);
--     reembolso é a devolução do valor pago; não existe teste grátis;
--   * Privacidade: a data da venda da licença e a ficha do cliente (nome, WhatsApp, email de contato, origem, observações) são
--     dados pessoais, com finalidade (controle de acesso, suporte e reembolso); só o titular pede a exclusão, pelo WhatsApp.
--     Saiu a menção a "fim do período de teste", que contradizia o "não existe teste grátis".
-- Regra da 0020: texto novo = nova data em VERSAO_TERMOS (packages/core/src/legal.ts) + migration recriando handle_new_user com a
-- data ACRESCENTADA à lista. '2026-11-14', '2026-11-16', '2026-11-17' e '2026-11-18' continuam na lista: quem se cadastra com o
-- painel ainda aberto numa versão antiga leu aquele texto, e é ele que fica registrado.
-- O corpo da função é IGUAL ao da 0029; só a lista muda. `create or replace` mantém os privilégios (0004: sem execute para o
-- navegador). O teste packages/core/test/legal.test.ts lê ESTA migration e compara com a 0029.
-- Pode rodar mais de uma vez.

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  acc uuid;
  versao text := new.raw_user_meta_data->>'terms_version';
  -- Versões publicadas dos documentos. Texto novo = nova migration acrescentando a data aqui (ver o cabeçalho).
  versoes_conhecidas constant text[] := array['2026-11-14', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19'];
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
