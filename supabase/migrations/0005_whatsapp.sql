-- 0005 — WhatsApp (Fase 2, parte B)
--
-- 1. channel_whatsapp ganha foto de perfil, data da conexão e o segredo do webhook da Evolution
--    (cifrado AES-256-GCM pelo worker: iv + tag + ciphertext, como o token do Telegram).
-- 2. O navegador passa a ler só as colunas públicas (mesmo padrão de channel_telegram):
--    o segredo cifrado nunca sai do banco para o painel.
-- 3. Cria a linha de channel_whatsapp para as contas que já existem. O gatilho handle_new_user grava
--    o nome da instância em accounts.whatsapp_instance, mas NÃO cria a linha em channel_whatsapp;
--    o worker também cria a linha sob demanda no primeiro "Conectar" (contas novas).
-- Pode rodar mais de uma vez.

alter table channel_whatsapp
  add column if not exists profile_picture_url text,
  add column if not exists connected_at timestamptz,
  add column if not exists webhook_secret_ciphertext bytea,
  add column if not exists webhook_secret_iv bytea,
  add column if not exists webhook_secret_tag bytea;

-- RLS já está ligado (0001) e a policy leitura_channel_whatsapp (0002) só deixa ler a própria conta.
alter table channel_whatsapp enable row level security;
revoke all on channel_whatsapp from anon, authenticated;
grant select (account_id, instance_name, status, phone, profile_name, profile_picture_url, connected_at, updated_at)
  on channel_whatsapp to authenticated;

insert into channel_whatsapp (account_id, instance_name)
  select id, whatsapp_instance from accounts where whatsapp_instance is not null
  on conflict (account_id) do nothing;

comment on column channel_whatsapp.webhook_secret_ciphertext is
  'Segredo do webhook da Evolution (header x-if-webhook-secret), cifrado pelo worker. Nunca exposto ao navegador.';
