-- Fase 7A.4: dois modos do Mercado Livre por grupo.
--   true  (padrão) = semi-automático: o ML só sai depois de aprovado na Produção/Fila.
--   false          = automático: o ML 'pendente' sai sozinho na rodada, sem conferir o preço.
-- Sem tabela nova: a RLS e os grants de dispatch_groups já existem (0001/0002).
alter table dispatch_groups add column if not exists ml_require_approval boolean not null default true;
