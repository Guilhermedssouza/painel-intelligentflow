-- 0003 — Opção do grupo "aceitar ofertas sem preço antigo"
-- Desligada (padrão): oferta sem preço antigo confiável é descartada.
-- Ligada: ela passa pelo filtro de desconto e o post usa a variante "Por R$ X" (sem DE e sem %).
-- dispatch_groups já tem RLS por conta e é editada pelo próprio usuário no painel: não há revoke a fazer.
alter table dispatch_groups
  add column accept_without_original_price boolean not null default false;
