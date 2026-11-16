-- 0022 — Clique do botão da Página Ponte (16/11/2026; limitação registrada no PR #41).
--
-- Até aqui link_clicks só tinha a VISITA ao link (abrir go.../<slug>). O botão da página (go.../<slug>/entrar) não era
-- gravado, então não dava para saber quantos que viram a página de fato seguiram para o grupo.
--   * `kind`: 'visita' (abrir o link) ou 'botao' (clicar no botão da página ponte).
--   * `not null default 'visita'`: as linhas que já existem viram visita, e um worker ainda na versão antiga (que não
--     manda a coluna) continua gravando visitas certas. Por isso esta migration entra ANTES do worker novo.
--   * TODA contagem que já existia filtra `kind = 'visita'` (apps/worker/src/dbLinks.ts): os números da tela não mudam.
--   * Nenhuma tabela nova. A escrita do navegador em link_clicks já está revogada (0002 e 0011); o revoke abaixo só
--     repete, para a regra 8 do CLAUDE.md ficar visível aqui.
-- Pode rodar mais de uma vez.

alter table public.link_clicks
  add column if not exists kind text not null default 'visita' check (kind in ('visita', 'botao'));

comment on column public.link_clicks.kind is
  'visita = abriu o link; botao = clicou no botão da página ponte. As contagens de cliques usam só visita.';

revoke insert, update, delete, truncate on public.link_clicks from anon, authenticated;
