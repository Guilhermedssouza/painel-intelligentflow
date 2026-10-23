-- Fase 7A.6: o post do Mercado Livre mostra o preço como o anúncio mostra (Pix/cupom) e o catálogo exige conferência.
--   price_condition          'pix' | 'cupom' quando o preço do anúncio só vale nessa condição (null = preço sem condição)
--   conditional_price_cents  o preço do anúncio com a condição (price_cents continua sendo o preço de qualquer forma de pagamento)
--   ml_catalog               card de catálogo (/p/MLB…): o link de afiliado abre o vencedor da compra, que pode ser outro vendedor/preço
-- Só colunas novas em tabela que já tem RLS. Sem mexer em policies/grants: queue_items segue escrita só pelo worker
-- (0006: revoke insert, update, delete, truncate de anon/authenticated), então o navegador não grava estes campos.
alter table queue_items
  add column if not exists price_condition text check (price_condition in ('pix', 'cupom')),
  add column if not exists conditional_price_cents int check (conditional_price_cents > 0),
  add column if not exists ml_catalog boolean not null default false;
