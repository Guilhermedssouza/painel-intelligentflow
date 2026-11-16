-- 0027 — Planos sem IA, Meta Ads e Visão Business (item 5a, B; 16/11/2026).
--
-- Recurso que não existe não pode constar no plano (CDC, art. 30). Tira 'ia', 'meta_ads' e 'business' de
-- `plans.features` em todos os planos; os outros recursos ficam como estão. Não há check/constraint que liste
-- recursos (a coluna é `text[]` livre), então nada a ajustar nisso. Não mexe nas tabelas meta_ad_* nem em
-- `plans.ai_offers_month` (coluna sem uso; apagar é irreversível e ninguém pediu).
-- As migrations 0001 e 0017 continuam semeando esses nomes (já foram aplicadas e não se reescreve migration
-- aplicada); rodando tudo em ordem, esta é a última a mexer em `plans.features`.
-- Pode rodar mais de uma vez: a segunda não encontra nada para tirar.

update public.plans
   set features = array_remove(array_remove(array_remove(features, 'ia'), 'meta_ads'), 'business')
 where features && array['ia', 'meta_ads', 'business']::text[];
