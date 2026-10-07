-- 0006 — Fase 3, parte B: Grupos, fila de disparo e Histórico
--
-- 1. "Aceitar ofertas sem preço antigo" (0003) vira "Aceitar ofertas sem desconto informado":
--    a Shopee informa o % de desconto só em parte dos produtos e nunca o preço original.
--    A coluna é RENOMEADA (o valor que já existia continua valendo).
-- 2. queue_items: origem do desconto ('calculado' | 'informado_loja') e quando entrou em 'enviando'
--    (o worker recupera item preso em 'enviando').
-- 3. dispatches: external_id (para o dedupe continuar valendo depois de "Limpar enviados" na fila)
--    e o link enviado (coluna "link" do Histórico). Índices de consulta.
-- 4. dispatch_groups, dispatch_group_destinations e queue_items passam a ser escritas SÓ pelo worker
--    (rotas /groups e /queue, que validam no servidor). O navegador continua lendo (RLS por conta).
--    Sem isso a validação do servidor (loja conectada, destino ativo, template) seria contornável.
-- Pode rodar mais de uma vez.

-- 1
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'dispatch_groups' and column_name = 'accept_without_original_price') then
    alter table dispatch_groups rename column accept_without_original_price to accept_without_discount;
  end if;
end $$;
alter table dispatch_groups add column if not exists accept_without_discount boolean not null default false;

-- 2
alter table queue_items
  add column if not exists discount_source text check (discount_source in ('calculado', 'informado_loja')),
  add column if not exists sending_started_at timestamptz;

-- 3
alter table dispatches
  add column if not exists external_id text,
  add column if not exists affiliate_url text;

create index if not exists dispatches_conta_data on dispatches (account_id, created_at desc);
create index if not exists dispatches_dedupe on dispatches (account_id, group_id, marketplace, external_id, created_at desc);
create index if not exists queue_items_dedupe on queue_items (account_id, group_id, marketplace, external_id, created_at desc);
create index if not exists queue_items_status on queue_items (account_id, status, created_at desc);

-- 4
drop policy if exists membro_dispatch_groups on dispatch_groups;
drop policy if exists leitura_dispatch_groups on dispatch_groups;
create policy leitura_dispatch_groups on dispatch_groups for select using (is_member(account_id));

drop policy if exists membro_queue_items on queue_items;
drop policy if exists leitura_queue_items on queue_items;
create policy leitura_queue_items on queue_items for select using (is_member(account_id));

drop policy if exists via_grupo on dispatch_group_destinations;
drop policy if exists leitura_dispatch_group_destinations on dispatch_group_destinations;
create policy leitura_dispatch_group_destinations on dispatch_group_destinations for select
  using (exists (select 1 from dispatch_groups g where g.id = group_id and is_member(g.account_id)));

revoke insert, update, delete, truncate on dispatch_groups, dispatch_group_destinations, queue_items from anon, authenticated;
