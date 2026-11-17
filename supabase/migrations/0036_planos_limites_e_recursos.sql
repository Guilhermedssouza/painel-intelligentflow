-- 0036 — Limites e recursos dos planos (decisão do dono, 16/11/2026), com critérios em docs/03-FASES.md.
--
-- Critérios: custo de servidor (loja × grupo × frequência), risco de banimento do número (volume de envio, Transmissão),
-- tráfego público (Links, Páginas Ponte) e dependência entre recursos (Campanhas e Monitoramento precisam de Links).
-- Só 3 lojas têm adaptador (Shopee, AliExpress, Mercado Livre): o número de lojas do plano reflete isso.
--
--   Básico:        3 grupos, 2 lojas, 50 disparos/dia, rodada a cada 1 h, sem recursos de crescimento.
--   Profissional:  10 grupos, 3 lojas, 500 disparos/dia, rodada a cada 30 min, Transmissão + Monitoramento + Links.
--   Premium:       30 grupos, todas as lojas, 2000 disparos/dia, rodada a cada 15 min, todos os recursos.
--
-- Os tetos (500 e 2000 disparos/dia; 30 grupos) são provisórios até a medição de uso do servidor (~7 dias).
-- Não mexe em `owner`, `cortesia` nem `trial`. Preços continuam como estavam: adiados e não exibidos.
-- Só UPDATE de linhas existentes de `plans`: não cria tabela, então nada de RLS/revoke novo (regra 8 do CLAUDE.md).

update public.plans
   set max_groups = 3, max_marketplaces = 2, max_dispatches_day = 50, min_interval_min = 60, features = '{}'
 where id = 'basico';

update public.plans
   set max_groups = 10, max_marketplaces = 3, max_dispatches_day = 500, min_interval_min = 30,
       features = array['transmissao','monitoramento','links']::text[]
 where id = 'profissional';

update public.plans
   set max_groups = 30, max_marketplaces = null, max_dispatches_day = 2000, min_interval_min = 15,
       features = array['transmissao','monitoramento','links','paginas_ponte','campanhas']::text[]
 where id = 'premium';
