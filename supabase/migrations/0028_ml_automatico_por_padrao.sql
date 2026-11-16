-- 0028 — Mercado Livre automático por padrão em grupo novo (item 5a, D; 16/11/2026).
--
-- Só muda o DEFAULT da coluna: grupo criado daqui em diante, sem informar o campo, nasce com
-- `ml_require_approval = false` (as ofertas do ML saem sozinhas). NÃO há `update`: os grupos que já existem ficam
-- exatamente como estão (os que exigem aprovação continuam exigindo). A coluna segue `not null`.
-- Código: o worker e o core leem `ml_require_approval !== false` — valor ausente/nulo continua exigindo aprovação
-- (falha segura) e isso NÃO muda. O interruptor continua no formulário como freio opcional.
-- Pode rodar mais de uma vez.

alter table public.dispatch_groups alter column ml_require_approval set default false;
