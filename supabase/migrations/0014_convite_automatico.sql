-- Convite Automático (tela 8): imagem opcional (URL https colada), controle de "uma vez por hora marcada" e resultado do
-- último envio. invite_settings passa a ser escrita SÓ pelo worker (valida grupos da conta, {link}, horários); o navegador
-- só lê (policy de membro da 0001 continua valendo para o select). Regra 8 do CLAUDE.md.

alter table invite_settings
  add column if not exists image_url text,
  add column if not exists last_slot text not null default '',      -- 'AAAA-MM-DDTHH' (Brasília) da última hora enviada
  add column if not exists last_run_at timestamptz,
  add column if not exists last_results jsonb not null default '[]'; -- [{destination_id, nome, ok, erro?, em}]

-- O tick do agendador procura as contas com convite ligado.
create index if not exists invite_settings_ativos on invite_settings (account_id) where active;

revoke insert, update, delete, truncate on invite_settings from anon, authenticated;
