-- Fase 8 — Monitoramento de membros dos grupos de WhatsApp.
-- As tabelas group_member_events e group_daily_stats já existem (0001), com RLS e policy de leitura para membro da conta.
-- Aqui: escrita só pelo worker (webhook da Evolution e tick de hora em hora) e índice da consulta do resumo.

revoke insert, update, delete, truncate on group_member_events from anon, authenticated;
revoke insert, update, delete, truncate on group_daily_stats from anon, authenticated;

-- Resumo: eventos de um grupo da conta num período (POST /monitoramento/resumo).
create index if not exists group_member_events_destino_at on group_member_events (destination_id, at desc);

-- Higiene: TRUNCATE ignora RLS e nenhum cliente do painel usa. O Supabase concede por padrão a anon/authenticated
-- (a API REST não expõe TRUNCATE, mas não há motivo para o papel ter o direito). Tira de todas as tabelas do public.
revoke truncate on all tables in schema public from anon, authenticated;
