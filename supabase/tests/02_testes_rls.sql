-- Testes de isolamento entre contas e dos privilégios das migrations 0004, 0005, 0006, 0007, 0008, 0018, 0020, 0021
-- (conta suspensa não lê nem escreve pelo navegador), 0022 (clique do botão da Página Ponte), 0023 (versão dos termos) 0024 (campanhas e gasto: só o worker grava) e 0025 (licenças: só o worker lê e grava; vencimento do plano).
-- Roda tudo dentro de uma transação e desfaz no fim (rollback): não deixa dado para trás.
-- Pode ser colado no SQL Editor do Supabase (depois da 0008) ou rodado local (supabase/tests/README.md).
-- Se algo estiver errado, para com "FALHOU: ..."; se tudo passar, termina com o aviso "RLS OK".
begin;

-- Duas contas de teste (o gatilho handle_new_user cria conta, membro e perfil).
-- 0020: A se cadastra pelo painel (manda a versão dos termos e tenta forjar a data); B é conta criada pela
-- Administração (sem versão); C manda uma versão que não é data; D e E mandam datas válidas que não são versões
-- publicadas (futura e antiga); F manda a versão de 16/11/2026 (migration 0023); G manda a de 17/11/2026 (migration 0026); H manda a de 18/11/2026 (migration 0029); I manda a de 19/11/2026 (migration 0034).
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-00000000000a', 'teste-a@exemplo.invalid', '{"terms_version":"2026-11-14","accepted_at":"2001-01-01T00:00:00Z"}'),
  ('00000000-0000-4000-a000-00000000000b', 'teste-b@exemplo.invalid', '{}'),
  ('00000000-0000-4000-a000-00000000000c', 'teste-c@exemplo.invalid', '{"terms_version":"aceito qualquer coisa"}'),
  ('00000000-0000-4000-a000-00000000000d', 'teste-d@exemplo.invalid', '{"terms_version":"2099-01-01"}'),
  ('00000000-0000-4000-a000-00000000000e', 'teste-e@exemplo.invalid', '{"terms_version":"1999-01-01"}'),
  -- 0023: F aceita a versão publicada em 16/11/2026 (A aceitou a anterior, que continua valendo para quem a leu).
  ('00000000-0000-4000-a000-00000000000f', 'teste-f@exemplo.invalid', '{"terms_version":"2026-11-16"}'),
  -- 0026: G aceita a versão de 17/11/2026 (termos com licença, vencimento, carência e reembolso), tentando forjar a data.
  ('00000000-0000-4000-a000-000000000010', 'teste-g@exemplo.invalid', '{"terms_version":"2026-11-17","accepted_at":"2001-01-01T00:00:00Z"}'),
  -- 0029: H aceita a versão de 18/11/2026 (reembolso a partir da compra; renovação de outro plano só depois do vencimento).
  ('00000000-0000-4000-a000-000000000011', 'teste-h@exemplo.invalid', '{"terms_version":"2026-11-18","accepted_at":"2001-01-01T00:00:00Z"}'),
  -- 0034: I aceita a versão de 19/11/2026 (bônus, reembolso com a ressalva legal, dados da venda e da ficha), tentando forjar a data.
  ('00000000-0000-4000-a000-000000000012', 'teste-i@exemplo.invalid', '{"terms_version":"2026-11-19","accepted_at":"2001-01-01T00:00:00Z"}');

create temp table t_contas on commit drop as
  select user_id, account_id from account_members
  where user_id in ('00000000-0000-4000-a000-00000000000a', '00000000-0000-4000-a000-00000000000b');
grant select on t_contas to authenticated, anon, service_role;

do $$ begin
  if (select count(*) from t_contas) <> 2 then raise exception 'FALHOU: o gatilho não criou as 2 contas'; end if;
end $$;

-- 0020: aceite gravado pelo gatilho, com a hora do servidor.
do $$
declare a record;
begin
  select * into a from terms_acceptances where user_id = '00000000-0000-4000-a000-00000000000a';
  if not found then raise exception 'FALHOU: o cadastro com a versão dos termos não gravou o aceite'; end if;
  if a.terms_version <> '2026-11-14' then raise exception 'FALHOU: versão do aceite gravada errada (%)', a.terms_version; end if;
  if a.accepted_at <> now() then raise exception 'FALHOU: a data do aceite não é a hora do servidor (%)', a.accepted_at; end if;
  if a.account_id <> (select account_id from t_contas where user_id = a.user_id) then raise exception 'FALHOU: aceite gravado em outra conta'; end if;
  if (select count(*) from terms_acceptances where user_id = '00000000-0000-4000-a000-00000000000a') <> 1 then raise exception 'FALHOU: aceite duplicado'; end if;
  if exists (select 1 from terms_acceptances where user_id = '00000000-0000-4000-a000-00000000000b') then raise exception 'FALHOU: aceite gravado para cadastro sem versão dos termos'; end if;
  if exists (select 1 from terms_acceptances where user_id = '00000000-0000-4000-a000-00000000000c') then raise exception 'FALHOU: aceite gravado com versão que não é data'; end if;
  if not exists (select 1 from account_members where user_id = '00000000-0000-4000-a000-00000000000c') then raise exception 'FALHOU: versão inválida dos termos impediu o cadastro'; end if;
  if exists (select 1 from terms_acceptances where user_id = '00000000-0000-4000-a000-00000000000d') then raise exception 'FALHOU: aceite gravado para versão futura que não foi publicada (2099-01-01)'; end if;
  if exists (select 1 from terms_acceptances where user_id = '00000000-0000-4000-a000-00000000000e') then raise exception 'FALHOU: aceite gravado para versão antiga que nunca existiu (1999-01-01)'; end if;
  if (select count(*) from account_members where user_id in ('00000000-0000-4000-a000-00000000000d', '00000000-0000-4000-a000-00000000000e')) <> 2 then raise exception 'FALHOU: versão desconhecida dos termos impediu o cadastro'; end if;
  if (select count(*) from terms_acceptances where user_id = '00000000-0000-4000-a000-00000000000f' and terms_version = '2026-11-16' and accepted_at = now()) <> 1 then raise exception 'FALHOU: cadastro com a versão 2026-11-16 dos termos não gravou o aceite (falta a data na lista do gatilho)'; end if;
  if (select count(*) from terms_acceptances where user_id = '00000000-0000-4000-a000-000000000010' and terms_version = '2026-11-17' and accepted_at = now()) <> 1 then raise exception 'FALHOU: cadastro com a versão 2026-11-17 dos termos não gravou o aceite com a hora do servidor (falta a data na lista do gatilho da 0026)'; end if;
  if (select count(*) from terms_acceptances where user_id in ('00000000-0000-4000-a000-00000000000f', '00000000-0000-4000-a000-00000000000a')) <> 2 then raise exception 'FALHOU: a 0026 tirou uma versão antiga da lista (2026-11-14 ou 2026-11-16)'; end if;
  if (select count(*) from account_members where user_id = '00000000-0000-4000-a000-000000000010') <> 1 then raise exception 'FALHOU: o cadastro com a versão 2026-11-17 não criou a conta'; end if;
  if (select count(*) from terms_acceptances where user_id = '00000000-0000-4000-a000-000000000011' and terms_version = '2026-11-18' and accepted_at = now()) <> 1 then raise exception 'FALHOU: cadastro com a versão 2026-11-18 dos termos não gravou o aceite com a hora do servidor (falta a data na lista do gatilho da 0029)'; end if;
  if (select count(*) from terms_acceptances where user_id in ('00000000-0000-4000-a000-00000000000f', '00000000-0000-4000-a000-00000000000a', '00000000-0000-4000-a000-000000000010')) <> 3 then raise exception 'FALHOU: a 0029 tirou uma versão antiga da lista (2026-11-14, 2026-11-16 ou 2026-11-17)'; end if;
  if (select count(*) from account_members where user_id = '00000000-0000-4000-a000-000000000011') <> 1 then raise exception 'FALHOU: o cadastro com a versão 2026-11-18 não criou a conta'; end if;
  if (select count(*) from terms_acceptances where user_id = '00000000-0000-4000-a000-000000000012' and terms_version = '2026-11-19' and accepted_at = now()) <> 1 then raise exception 'FALHOU: cadastro com a versão 2026-11-19 dos termos não gravou o aceite com a hora do servidor (falta a data na lista do gatilho da 0034)'; end if;
  if (select count(*) from terms_acceptances where user_id in ('00000000-0000-4000-a000-00000000000f', '00000000-0000-4000-a000-00000000000a', '00000000-0000-4000-a000-000000000010', '00000000-0000-4000-a000-000000000011')) <> 4 then raise exception 'FALHOU: a 0034 tirou uma versão antiga da lista (2026-11-14, 16, 17 ou 18)'; end if;
  if (select count(*) from account_members where user_id = '00000000-0000-4000-a000-000000000012') <> 1 then raise exception 'FALHOU: o cadastro com a versão 2026-11-19 não criou a conta'; end if;
  if has_function_privilege('anon', 'public.handle_new_user()', 'execute') or has_function_privilege('authenticated', 'public.handle_new_user()', 'execute') then raise exception 'FALHOU: recriar handle_new_user devolveu execute ao navegador'; end if;
  if not (select relrowsecurity from pg_class where oid = 'public.terms_acceptances'::regclass) then raise exception 'FALHOU: terms_acceptances sem RLS'; end if;
  begin
    insert into terms_acceptances (account_id, user_id, terms_version) select account_id, user_id, 'ontem' from t_contas limit 1;
    raise exception 'FALHOU: versão que não é data aceita na tabela';
  exception when check_violation then null;
  end;
end $$;

-- Linha só da conta A: credencial (com segredo) e um destino.
insert into marketplace_credentials (account_id, marketplace, secret_ciphertext, status)
  select account_id, 'aliexpress', '\x01'::bytea, 'conectado' from t_contas where user_id = '00000000-0000-4000-a000-00000000000a';
insert into destinations (account_id, channel, external_id, name)
  select account_id, 'telegram', '-1001', 'Grupo da A' from t_contas where user_id = '00000000-0000-4000-a000-00000000000a';
insert into channel_whatsapp (account_id, instance_name, status, phone, webhook_secret_ciphertext, webhook_secret_iv, webhook_secret_tag)
  select account_id, 'if-testea00', 'conectado', '5511999999999', '\x01'::bytea, '\x02'::bytea, '\x03'::bytea
  from t_contas where user_id = '00000000-0000-4000-a000-00000000000a';

-- Link inteligente com um clique, só da conta A (0021: some para a conta suspensa).
insert into smart_links (account_id, slug, name, targets)
  select account_id, 'teste-rls-link-a', 'Link da A', '[{"type":"url","url":"https://t.me/exemplo"}]'::jsonb from t_contas where user_id = '00000000-0000-4000-a000-00000000000a';
insert into link_clicks (link_id, device) select id, 'mobile' from smart_links where slug = 'teste-rls-link-a';

-- 0022: o clique acima foi gravado sem `kind` (como as linhas antigas e o worker antigo): vira visita.
do $$ begin
  if (select kind from link_clicks c join smart_links l on l.id = c.link_id where l.slug = 'teste-rls-link-a') <> 'visita' then raise exception 'FALHOU: clique sem tipo não virou visita'; end if;
  if (select is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'link_clicks' and column_name = 'kind') <> 'NO' then raise exception 'FALHOU: link_clicks.kind aceita nulo (o filtro das contagens perderia a linha)'; end if;
  begin
    insert into link_clicks (link_id, device, kind) select id, 'mobile', 'compra' from smart_links where slug = 'teste-rls-link-a';
    raise exception 'FALHOU: tipo de clique desconhecido aceito';
  exception when check_violation then null;
  end;
  insert into link_clicks (link_id, device, kind) select id, 'mobile', 'botao' from smart_links where slug = 'teste-rls-link-a';
  delete from link_clicks where kind = 'botao';
  if has_table_privilege('authenticated', 'public.link_clicks', 'insert') or has_table_privilege('authenticated', 'public.link_clicks', 'update') or has_table_privilege('authenticated', 'public.link_clicks', 'delete') or has_table_privilege('authenticated', 'public.link_clicks', 'truncate') then raise exception 'FALHOU: navegador escreve em link_clicks'; end if;
  if has_column_privilege('authenticated', 'public.link_clicks', 'kind', 'update') or has_column_privilege('anon', 'public.link_clicks', 'kind', 'insert') then raise exception 'FALHOU: navegador escreve o tipo do clique'; end if;
end $$;

-- 0006: grupo, destino do grupo e item da fila só da conta A.
insert into dispatch_groups (account_id, name, template)
  select account_id, 'Grupo da A', '{titulo}' from t_contas where user_id = '00000000-0000-4000-a000-00000000000a';
insert into dispatch_group_destinations (group_id, destination_id)
  select g.id, d.id from dispatch_groups g join destinations d on d.account_id = g.account_id where g.name = 'Grupo da A';
insert into queue_items (account_id, group_id, marketplace, external_id, title, url, price_cents)
  select g.account_id, g.id, 'shopee', '1', 'Item da A', 'https://exemplo.invalid/1', 1000 from dispatch_groups g where g.name = 'Grupo da A';

-- 0007: automação, configurações e rodada só da conta A.
insert into automations (account_id, kind, group_id, dispatch_enabled)
  select g.account_id, 'grupo', g.id, true from dispatch_groups g where g.name = 'Grupo da A';
insert into automation_groups (automation_id, group_id)
  select a.id, a.group_id from automations a join dispatch_groups g on g.id = a.group_id where g.name = 'Grupo da A';
insert into automation_settings (account_id)
  select account_id from t_contas where user_id = '00000000-0000-4000-a000-00000000000a';
insert into automation_runs (account_id, automation_id, trigger)
  select a.account_id, a.id, 'agenda' from automations a join dispatch_groups g on g.id = a.group_id where g.name = 'Grupo da A';

-- A automação do teste, guardada à parte: os blocos abaixo rodam ANTES do `set role`, ou seja, como superusuário e
-- sem RLS, então enxergam também as automações reais do dono. Sem isso, `from automations limit 1` pega a linha
-- errada e o teste acusa falha onde não há (aconteceu em 16/10/2026, depois da primeira automação de produção).
create temp table t_auto on commit drop as
  select a.id, a.account_id from automations a join dispatch_groups g on g.id = a.group_id where g.name = 'Grupo da A';

-- 0007: regras do banco.
do $$ begin
  if exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'dispatches_conta_data') then
    raise exception 'FALHOU: índice duplicado dispatches_conta_data continua existindo';
  end if;
  if (select interval_min from automations where id = (select id from t_auto)) <> 180 then raise exception 'FALHOU: intervalo padrão não é 3h'; end if;
  if (select send_whatsapp from automations where id = (select id from t_auto)) then raise exception 'FALHOU: "Enviar no WhatsApp" não vem desligado'; end if;
  if (select items_per_round_tg || '/' || items_per_round_wa from automations where id = (select id from t_auto)) <> '10/3' then raise exception 'FALHOU: itens por rodada padrão não são 10 TG / 3 WA'; end if;
  if (select cap_day_tg || '/' || cap_day_wa || '/' || cap_hour_tg || '/' || cap_hour_wa || '/' || cap_hour_wa_instance from automation_settings where account_id = (select account_id from t_auto)) <> '60/25/15/6/20' then
    raise exception 'FALHOU: tetos padrão diferentes de 60/25 por dia, 15/6 por hora e 20 por instância';
  end if;
  begin
    update automations set interval_min = 10 where id = (select id from t_auto);
    raise exception 'FALHOU: intervalo de 10 min aceito (mínimo 15)';
  exception when check_violation then null;
  end;
  begin
    insert into automation_runs (account_id, automation_id, trigger) select account_id, id, 'manual' from t_auto;
    raise exception 'FALHOU: duas rodadas ao mesmo tempo na mesma automação';
  exception when unique_violation then null;
  end;
  if has_schema_privilege('anon', 'pgboss', 'usage') or has_schema_privilege('authenticated', 'pgboss', 'usage') then
    raise exception 'FALHOU: navegador tem acesso ao schema pgboss';
  end if;
end $$;

-- ===== Privilégios (0004) =====
do $$ begin
  if has_function_privilege('anon', 'public.handle_new_user()', 'execute') then raise exception 'FALHOU: anon executa handle_new_user'; end if;
  if has_function_privilege('authenticated', 'public.handle_new_user()', 'execute') then raise exception 'FALHOU: authenticated executa handle_new_user'; end if;
  -- 0008: is_member saiu do schema público (não existe mais /rest/v1/rpc/is_member), mas o RLS continua funcionando.
  if to_regprocedure('public.is_member(uuid)') is not null then raise exception 'FALHOU: is_member ainda está no schema public (API)'; end if;
  if to_regprocedure('private.is_member(uuid)') is null then raise exception 'FALHOU: private.is_member não existe'; end if;
  if has_function_privilege('anon', 'private.is_member(uuid)', 'execute') then raise exception 'FALHOU: anon executa is_member'; end if;
  if has_schema_privilege('anon', 'private', 'usage') then raise exception 'FALHOU: anon tem acesso ao schema private'; end if;
  if not has_function_privilege('authenticated', 'private.is_member(uuid)', 'execute') then raise exception 'FALHOU: authenticated perdeu is_member (quebraria o RLS)'; end if;
  if not has_schema_privilege('authenticated', 'private', 'usage') then raise exception 'FALHOU: authenticated sem usage no schema private (quebraria o RLS)'; end if;
  if has_schema_privilege('authenticated', 'private', 'create') then raise exception 'FALHOU: authenticated pode criar objetos no schema private'; end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'rls_auto_enable'
               and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))) then
    raise exception 'FALHOU: rls_auto_enable ainda executável por anon/authenticated';
  end if;
  -- 0005: o segredo do webhook da Evolution nunca vai para o navegador.
  if has_column_privilege('authenticated', 'public.channel_whatsapp', 'webhook_secret_ciphertext', 'select') then raise exception 'FALHOU: navegador lê o segredo do webhook WA'; end if;
  if has_column_privilege('authenticated', 'public.channel_whatsapp', 'webhook_secret_iv', 'select') then raise exception 'FALHOU: navegador lê o iv do segredo WA'; end if;
  if not has_column_privilege('authenticated', 'public.channel_whatsapp', 'status', 'select') then raise exception 'FALHOU: navegador não lê o status do WhatsApp (card do Dashboard)'; end if;
  if has_table_privilege('authenticated', 'public.channel_whatsapp', 'update') or has_table_privilege('authenticated', 'public.channel_whatsapp', 'insert') then raise exception 'FALHOU: navegador escreve em channel_whatsapp'; end if;
  -- 0006: grupos e fila só o worker escreve (validação no servidor não pode ser contornada pelo navegador).
  if has_table_privilege('authenticated', 'public.dispatch_groups', 'insert') or has_table_privilege('authenticated', 'public.dispatch_groups', 'update') or has_table_privilege('authenticated', 'public.dispatch_groups', 'delete') then raise exception 'FALHOU: navegador escreve em dispatch_groups'; end if;
  if has_table_privilege('authenticated', 'public.dispatch_group_destinations', 'insert') or has_table_privilege('authenticated', 'public.dispatch_group_destinations', 'delete') then raise exception 'FALHOU: navegador escreve em dispatch_group_destinations'; end if;
  if has_table_privilege('authenticated', 'public.queue_items', 'insert') or has_table_privilege('authenticated', 'public.queue_items', 'update') or has_table_privilege('authenticated', 'public.queue_items', 'delete') then raise exception 'FALHOU: navegador escreve em queue_items'; end if;
  if not has_table_privilege('authenticated', 'public.dispatch_groups', 'select') then raise exception 'FALHOU: navegador não lê dispatch_groups (tela Grupos)'; end if;
  if not has_table_privilege('authenticated', 'public.queue_items', 'select') then raise exception 'FALHOU: navegador não lê queue_items (tela Produtos)'; end if;
  -- 0007: automações, configurações e rodadas só o worker escreve.
  if has_table_privilege('authenticated', 'public.automations', 'insert') or has_table_privilege('authenticated', 'public.automations', 'update') or has_table_privilege('authenticated', 'public.automations', 'delete') then raise exception 'FALHOU: navegador escreve em automations'; end if;
  if has_table_privilege('authenticated', 'public.automation_groups', 'insert') or has_table_privilege('authenticated', 'public.automation_groups', 'delete') then raise exception 'FALHOU: navegador escreve em automation_groups'; end if;
  if has_table_privilege('authenticated', 'public.automation_settings', 'insert') or has_table_privilege('authenticated', 'public.automation_settings', 'update') then raise exception 'FALHOU: navegador escreve em automation_settings (tetos e Pausar todas)'; end if;
  if has_table_privilege('authenticated', 'public.automation_runs', 'insert') or has_table_privilege('authenticated', 'public.automation_runs', 'update') then raise exception 'FALHOU: navegador escreve em automation_runs'; end if;
  -- 0020: aceite dos termos só o gatilho grava; o painel lê; deslogado não lê.
  if has_table_privilege('authenticated', 'public.terms_acceptances', 'insert') or has_table_privilege('authenticated', 'public.terms_acceptances', 'update') or has_table_privilege('authenticated', 'public.terms_acceptances', 'delete') or has_table_privilege('authenticated', 'public.terms_acceptances', 'truncate') then raise exception 'FALHOU: navegador escreve em terms_acceptances'; end if;
  if has_table_privilege('anon', 'public.terms_acceptances', 'select') or has_table_privilege('anon', 'public.terms_acceptances', 'insert') then raise exception 'FALHOU: deslogado tem acesso a terms_acceptances'; end if;
  if not has_table_privilege('authenticated', 'public.terms_acceptances', 'select') then raise exception 'FALHOU: navegador não lê o próprio aceite'; end if;
  if not has_table_privilege('authenticated', 'public.automations', 'select') or not has_table_privilege('authenticated', 'public.automation_runs', 'select') then raise exception 'FALHOU: navegador não lê automações (tela Automações)'; end if;
end $$;

-- ===== Usuário B logado =====
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-00000000000b","role":"authenticated"}', true);

do $$
declare n int;
begin
  if (select count(*) from marketplace_status) <> 0 then raise exception 'FALHOU: conta B vê a credencial da conta A em marketplace_status'; end if;
  if (select count(*) from destinations) <> 0 then raise exception 'FALHOU: conta B vê destino da conta A'; end if;
  if (select count(status) from channel_whatsapp) <> 0 then raise exception 'FALHOU: conta B vê o WhatsApp da conta A'; end if;
  if (select count(*) from accounts) <> 1 then raise exception 'FALHOU: conta B vê % contas', (select count(*) from accounts); end if;
  if (select count(*) from dispatch_groups) <> 0 then raise exception 'FALHOU: conta B vê grupo da conta A'; end if;
  if (select count(*) from dispatch_group_destinations) <> 0 then raise exception 'FALHOU: conta B vê destino de grupo da conta A'; end if;
  if (select count(*) from queue_items) <> 0 then raise exception 'FALHOU: conta B vê item da fila da conta A'; end if;
  if (select count(*) from automations) <> 0 then raise exception 'FALHOU: conta B vê automação da conta A'; end if;
  if (select count(*) from automation_groups) <> 0 then raise exception 'FALHOU: conta B vê grupo de automação da conta A'; end if;
  if (select count(*) from automation_settings) <> 0 then raise exception 'FALHOU: conta B vê as configurações de automação da conta A'; end if;
  if (select count(*) from automation_runs) <> 0 then raise exception 'FALHOU: conta B vê rodada da conta A'; end if;
  if (select count(*) from terms_acceptances) <> 0 then raise exception 'FALHOU: conta B vê o aceite dos termos da conta A'; end if;

  update destinations set name = 'invadido' where external_id = '-1001';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHOU: conta B alterou destino da conta A'; end if;

  begin
    insert into destinations (account_id, channel, external_id)
      select account_id, 'telegram', '-999' from t_contas where user_id = '00000000-0000-4000-a000-00000000000a';
    raise exception 'FALHOU: conta B inseriu destino na conta A';
  exception when insufficient_privilege then null;  -- RLS recusou: certo
  end;

  -- 0018: a view roda com o privilégio do dono; escrever por ela furaria o RLS de marketplace_credentials.
  begin
    insert into marketplace_status (account_id, marketplace, status, last_error)
      select account_id, 'shopee', 'erro', 'Sua conta venceu, acesse outro site' from t_contas where user_id = '00000000-0000-4000-a000-00000000000a';
    raise exception 'FALHOU: conta B inseriu status falso na conta A pela view marketplace_status';
  exception when insufficient_privilege then null;
  end;

  begin
    perform 1 from marketplace_credentials;
    raise exception 'FALHOU: navegador lê marketplace_credentials';
  exception when insufficient_privilege then null;
  end;

  begin
    perform webhook_secret_ciphertext from channel_whatsapp;
    raise exception 'FALHOU: navegador lê o segredo do webhook WA';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ===== Usuário A logado =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-00000000000a","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from marketplace_status where configured) <> 1 then raise exception 'FALHOU: conta A não vê a própria credencial'; end if;
  if (select count(*) from destinations) <> 1 then raise exception 'FALHOU: conta A não vê o próprio destino'; end if;
  if (select count(*) from dispatch_groups) <> 1 then raise exception 'FALHOU: conta A não vê o próprio grupo'; end if;
  if (select count(*) from dispatch_group_destinations) <> 1 then raise exception 'FALHOU: conta A não vê o destino do próprio grupo'; end if;
  if (select count(*) from queue_items) <> 1 then raise exception 'FALHOU: conta A não vê o próprio item da fila'; end if;
  if (select count(*) from automations) <> 1 or (select count(*) from automation_runs) <> 1 or (select count(*) from automation_settings) <> 1 or (select count(*) from automation_groups) <> 1 then
    raise exception 'FALHOU: conta A não vê a própria automação, rodada, configuração ou grupo da automação';
  end if;
  begin
    update marketplace_status set account_id = (select account_id from t_contas where user_id = '00000000-0000-4000-a000-00000000000b');
    raise exception 'FALHOU: conta A moveu a própria credencial para a conta B pela view (desvio de comissão)';
  exception when insufficient_privilege then null;
  end;
  begin
    update marketplace_status set status = 'conectado', last_test_ok = true;
    raise exception 'FALHOU: conta A marca a credencial como conectada direto pelo navegador';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from marketplace_status;
    raise exception 'FALHOU: conta A apaga credencial pelo navegador (só o worker apaga)';
  exception when insufficient_privilege then null;
  end;
  begin
    update automation_settings set paused_all = true;
    raise exception 'FALHOU: conta A pausa as automações direto pelo navegador (só o worker escreve)';
  exception when insufficient_privilege then null;
  end;
  begin
    update automations set dispatch_enabled = false;
    raise exception 'FALHOU: conta A altera automação direto pelo navegador (só o worker escreve)';
  exception when insufficient_privilege then null;
  end;
  begin
    update dispatch_groups set name = 'direto do navegador';
    raise exception 'FALHOU: conta A altera grupo direto pelo navegador (só o worker escreve)';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from queue_items;
    raise exception 'FALHOU: conta A apaga item da fila direto pelo navegador (só o worker escreve)';
  exception when insufficient_privilege then null;
  end;
  if (select count(status) from channel_whatsapp where status = 'conectado') <> 1 then raise exception 'FALHOU: conta A não vê o próprio WhatsApp'; end if;
  if (select count(*) from account_members) <> 1 then raise exception 'FALHOU: account_members da conta A'; end if;
  if (select count(*) from terms_acceptances) <> 1 then raise exception 'FALHOU: conta A não vê o próprio aceite dos termos'; end if;
  begin
    update terms_acceptances set accepted_at = '2001-01-01';
    raise exception 'FALHOU: conta A muda a data do próprio aceite pelo navegador';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into terms_acceptances (account_id, user_id, terms_version) select account_id, user_id, '2030-01-01' from t_contas where user_id = '00000000-0000-4000-a000-00000000000a';
    raise exception 'FALHOU: conta A grava aceite pelo navegador';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from terms_acceptances;
    raise exception 'FALHOU: conta A apaga o aceite pelo navegador';
  exception when insufficient_privilege then null;
  end;
  if (select count(*) from profiles) <> 1 then raise exception 'FALHOU: profiles da conta A'; end if;
end $$;

-- ===== 0021: conta suspensa não lê nem escreve pelo navegador =====
-- A Administração (worker, service_role) suspende a conta A. B vira administrador da plataforma.
reset role;
update accounts set suspended_at = now(), suspended_reason = 'teste de suspensão'
  where id = (select account_id from t_contas where user_id = '00000000-0000-4000-a000-00000000000a');
insert into platform_admins (user_id) values ('00000000-0000-4000-a000-00000000000b');

do $$ begin
  -- A6: mesma função da 0008 (schema e privilégios não mudam).
  if to_regprocedure('private.is_member(uuid)') is null or to_regprocedure('public.is_member(uuid)') is not null then raise exception 'FALHOU: is_member mudou de schema na 0021'; end if;
  if not has_function_privilege('authenticated', 'private.is_member(uuid)', 'execute') or has_function_privilege('anon', 'private.is_member(uuid)', 'execute') then raise exception 'FALHOU: privilégios de is_member mudaram na 0021'; end if;
  if not (select prosecdef from pg_proc where oid = 'private.is_member(uuid)'::regprocedure) then raise exception 'FALHOU: is_member deixou de ser security definer (não leria accounts)'; end if;
end $$;

-- Usuário A (conta suspensa), ainda com sessão válida.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-00000000000a","role":"authenticated"}', true);
do $$
declare
  t text;
  n bigint;
begin
  -- A1: nenhuma tabela/view protegida por is_member devolve linha.
  foreach t in array array['accounts', 'destinations', 'dispatch_groups', 'dispatch_group_destinations', 'queue_items', 'automations',
    'automation_groups', 'automation_settings', 'automation_runs', 'marketplace_status', 'terms_acceptances', 'smart_links', 'link_clicks']
  loop
    execute format('select count(*) from %I', t) into n;
    if n <> 0 then raise exception 'FALHOU: conta suspensa ainda lê % (% linha(s))', t, n; end if;
  end loop;
  if (select count(status) from channel_whatsapp) <> 0 then raise exception 'FALHOU: conta suspensa ainda lê channel_whatsapp'; end if;
  -- A2: não escreve onde o navegador podia (nome da conta).
  update accounts set name = 'mudei suspensa';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHOU: conta suspensa alterou o nome da conta'; end if;
  -- O vínculo continua visível (policy própria, sem is_member): é por ele que o painel mostra "Conta suspensa".
  if (select count(*) from account_members) <> 1 then raise exception 'FALHOU: conta suspensa não vê o próprio vínculo (o painel não saberia explicar)'; end if;
end $$;

-- A4 e A5: B (outra conta, administrador) não é afetado e continua vendo que é administrador.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-00000000000b","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from accounts) <> 1 then raise exception 'FALHOU: a suspensão da conta A mudou o que a conta B vê em accounts'; end if;
  if (select count(*) from platform_admins) <> 1 then raise exception 'FALHOU: administrador não lê a própria linha de platform_admins (o menu /admin some)'; end if;
  if (select count(*) from destinations) <> 0 then raise exception 'FALHOU: conta B passou a ver destino da conta A suspensa'; end if;
end $$;

-- A5: o worker (service_role) enxerga a conta suspensa, com o motivo, e reativa.
reset role;
set local role service_role;
do $$
declare n bigint;
begin
  if (select count(*) from accounts a join t_contas t on t.account_id = a.id where a.suspended_at is not null and a.suspended_reason = 'teste de suspensão') <> 1 then
    raise exception 'FALHOU: service_role não lê a conta suspensa (o /admin não listaria nem reativaria)';
  end if;
  update accounts set suspended_at = null, suspended_reason = null where id = (select account_id from t_contas where user_id = '00000000-0000-4000-a000-00000000000a');
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FALHOU: service_role não reativou a conta'; end if;
end $$;

-- A3: reativada, a conta A volta a ler tudo, sem outro passo.
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-00000000000a","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from accounts) <> 1 or (select count(*) from destinations) <> 1 or (select count(*) from queue_items) <> 1
     or (select count(*) from smart_links) <> 1 or (select count(*) from link_clicks) <> 1 or (select count(*) from marketplace_status) <> 1 then
    raise exception 'FALHOU: conta reativada não voltou a ler os próprios dados';
  end if;
  if (select name from accounts) = 'mudei suspensa' then raise exception 'FALHOU: a alteração feita com a conta suspensa foi gravada'; end if;
end $$;

-- ===== 0024: campanhas (só o worker grava) e campaign_spend (gasto em centavos inteiros) =====
reset role;
do $$
declare
  conta_a uuid := (select account_id from t_contas where user_id = '00000000-0000-4000-a000-00000000000a');
  camp uuid;
begin
  insert into campaigns (account_id, name, starts_on, ends_on) values (conta_a, 'Campanha da A', '2026-11-10', '2026-11-12') returning id into camp;
  insert into campaign_spend (account_id, campaign_id, day, amount_cents) values (conta_a, camp, '2026-11-10', 1234), (conta_a, camp, null, 30);
  -- D1: RLS ligada nas duas; D2: centavos em integer.
  if not (select relrowsecurity from pg_class where oid = 'public.campaign_spend'::regclass) then raise exception 'FALHOU: campaign_spend sem RLS'; end if;
  if not (select relrowsecurity from pg_class where oid = 'public.campaigns'::regclass) then raise exception 'FALHOU: campaigns sem RLS'; end if;
  if (select data_type from information_schema.columns where table_schema = 'public' and table_name = 'campaign_spend' and column_name = 'amount_cents') <> 'integer' then
    raise exception 'FALHOU: campaign_spend.amount_cents não é integer (dinheiro nunca em float)';
  end if;
  if (select sum(amount_cents) from campaign_spend where campaign_id = camp) <> 1264 then raise exception 'FALHOU: soma do gasto em centavos errada'; end if;
  begin
    insert into campaign_spend (account_id, campaign_id, amount_cents) values (conta_a, camp, 0);
    raise exception 'FALHOU: gasto zero aceito pelo banco';
  exception when check_violation then null;
  end;
  begin
    insert into campaign_spend (account_id, campaign_id, amount_cents) values (conta_a, camp, -100);
    raise exception 'FALHOU: gasto negativo aceito pelo banco';
  exception when check_violation then null;
  end;
  -- D3: fim antes do início.
  begin
    insert into campaigns (account_id, name, starts_on, ends_on) values (conta_a, 'Invertida', '2026-11-12', '2026-11-10');
    raise exception 'FALHOU: campanha com fim antes do início aceita pelo banco';
  exception when check_violation then null;
  end;
  -- D1/D3: nenhuma policy de escrita sobrou, e as de leitura passam por private.is_member.
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename in ('campaigns', 'campaign_spend') and cmd <> 'SELECT') then
    raise exception 'FALHOU: sobrou policy de escrita em campaigns/campaign_spend (a membro_campaigns da 0001 era FOR ALL)';
  end if;
  if (select count(*) from pg_policies where schemaname = 'public' and tablename in ('campaigns', 'campaign_spend') and cmd = 'SELECT' and qual like '%private.is_member(account_id)%') <> 2 then
    raise exception 'FALHOU: leitura de campaigns/campaign_spend não passa por private.is_member';
  end if;
  if has_table_privilege('authenticated', 'public.campaign_spend', 'insert') or has_table_privilege('authenticated', 'public.campaign_spend', 'update')
     or has_table_privilege('authenticated', 'public.campaign_spend', 'delete') or has_table_privilege('authenticated', 'public.campaign_spend', 'truncate')
     or has_table_privilege('anon', 'public.campaign_spend', 'select') or has_table_privilege('anon', 'public.campaign_spend', 'insert') then
    raise exception 'FALHOU: navegador com privilégio indevido em campaign_spend';
  end if;
  if has_table_privilege('authenticated', 'public.campaigns', 'insert') or has_table_privilege('authenticated', 'public.campaigns', 'update')
     or has_table_privilege('authenticated', 'public.campaigns', 'delete') or has_table_privilege('authenticated', 'public.campaigns', 'truncate')
     or has_table_privilege('anon', 'public.campaigns', 'insert') or has_table_privilege('anon', 'public.campaigns', 'delete') then
    raise exception 'FALHOU: navegador ainda escreve em campaigns';
  end if;
end $$;

-- A lê a própria campanha e o próprio gasto; não escreve.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-00000000000a","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from campaigns) <> 1 or (select count(*) from campaign_spend) <> 2 then raise exception 'FALHOU: a conta A não lê a própria campanha/gasto'; end if;
  begin
    insert into campaign_spend (account_id, campaign_id, amount_cents) select account_id, id, 1 from campaigns;
    raise exception 'FALHOU: navegador lançou gasto direto no banco';
  exception when insufficient_privilege then null;
  end;
  begin
    update campaign_spend set amount_cents = 1;
    raise exception 'FALHOU: navegador alterou gasto direto no banco';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from campaign_spend;
    raise exception 'FALHOU: navegador apagou gasto direto no banco';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into campaigns (account_id, name) select account_id, 'pelo navegador' from t_contas where user_id = '00000000-0000-4000-a000-00000000000a';
    raise exception 'FALHOU: navegador criou campanha direto no banco';
  exception when insufficient_privilege then null;
  end;
  begin
    update campaigns set destination_ids = '{}';
    raise exception 'FALHOU: navegador alterou campanha direto no banco';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from campaigns;
    raise exception 'FALHOU: navegador apagou campanha direto no banco';
  exception when insufficient_privilege then null;
  end;
end $$;

-- B não vê nada da A.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-00000000000b","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from campaigns) <> 0 then raise exception 'FALHOU: a conta B lê campanha da conta A'; end if;
  if (select count(*) from campaign_spend) <> 0 then raise exception 'FALHOU: a conta B lê gasto da conta A'; end if;
end $$;

-- Conta suspensa também não lê (0021).
reset role;
update accounts set suspended_at = now() where id = (select account_id from t_contas where user_id = '00000000-0000-4000-a000-00000000000a');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-00000000000a","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from campaigns) <> 0 or (select count(*) from campaign_spend) <> 0 then raise exception 'FALHOU: conta suspensa lê campanha/gasto'; end if;
end $$;
reset role;
update accounts set suspended_at = null where id = (select account_id from t_contas where user_id = '00000000-0000-4000-a000-00000000000a');

-- anon não lê.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$ begin
  begin
    perform 1 from campaign_spend;
    raise exception 'FALHOU: anon lê campaign_spend';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from campaigns;
    raise exception 'FALHOU: anon lê campaigns';
  exception when insufficient_privilege then null;
  end;
end $$;

-- D4: excluir a campanha leva os lançamentos.
reset role;
do $$ begin
  delete from campaigns where name = 'Campanha da A';
  if (select count(*) from campaign_spend) <> 0 then raise exception 'FALHOU: excluir a campanha deixou lançamento de gasto para trás'; end if;
end $$;

-- ===== 0025: licenças de acesso (só o worker lê e grava) e vencimento do plano =====
reset role;
do $$
declare
  hash_ok constant text := repeat('ab', 32);
  conta_a uuid := (select account_id from t_contas where user_id = '00000000-0000-4000-a000-00000000000a');
  conta_b uuid := (select account_id from t_contas where user_id = '00000000-0000-4000-a000-00000000000b');
  lic uuid;
begin
  -- B5: ninguém vence por causa da migration (contas existentes ficam sem prazo).
  if exists (select 1 from accounts where plan_expires_on is not null) then raise exception 'FALHOU: a migration deu vencimento a alguma conta existente'; end if;
  if (select data_type from information_schema.columns where table_schema = 'public' and table_name = 'accounts' and column_name = 'plan_expires_on') <> 'date' then
    raise exception 'FALHOU: accounts.plan_expires_on não é date';
  end if;

  -- B1/B2: RLS ligada, nenhuma policy, só hash.
  if not (select relrowsecurity from pg_class where oid = 'public.license_keys'::regclass) then raise exception 'FALHOU: license_keys sem RLS'; end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'license_keys') then raise exception 'FALHOU: license_keys tem policy (ninguém do navegador deveria ler)'; end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'license_keys' and column_name in ('key', 'license', 'licenca', 'code', 'codigo', 'token')) then
    raise exception 'FALHOU: license_keys tem coluna que parece guardar o texto da licença';
  end if;

  insert into license_keys (key_hash, plan_id, days, label, redeemable_until) values (hash_ok, 'basico', 30, 'Cliente de teste', '2026-12-31') returning id into lic;

  -- B2: hash que não é hex de 64 e hash repetido.
  begin insert into license_keys (key_hash, plan_id, days, label, redeemable_until) values ('IF-ABCDE-FGHJK-MNPQR-STUVW', 'basico', 30, 'x', '2026-12-31'); raise exception 'FALHOU: aceitou o texto da licença no lugar do hash';
  exception when check_violation then null; end;
  begin insert into license_keys (key_hash, plan_id, days, label, redeemable_until) values (hash_ok, 'basico', 30, 'x', '2026-12-31'); raise exception 'FALHOU: aceitou hash repetido';
  exception when unique_violation then null; end;

  -- B3: checks.
  begin insert into license_keys (key_hash, plan_id, days, label, redeemable_until) values (repeat('c', 64), 'basico', 0, 'x', '2026-12-31'); raise exception 'FALHOU: aceitou 0 dias';
  exception when check_violation then null; end;
  begin insert into license_keys (key_hash, plan_id, days, label, redeemable_until) values (repeat('c', 64), 'basico', 731, 'x', '2026-12-31'); raise exception 'FALHOU: aceitou 731 dias';
  exception when check_violation then null; end;
  begin insert into license_keys (key_hash, plan_id, days, label, redeemable_until) values (repeat('c', 64), 'trial', 30, 'x', '2026-12-31'); raise exception 'FALHOU: aceitou licença de plano trial';
  exception when check_violation then null; end;
  begin insert into license_keys (key_hash, plan_id, days, label, redeemable_until) values (repeat('c', 64), 'cortesia', 30, 'x', '2026-12-31'); raise exception 'FALHOU: aceitou licença de plano cortesia';
  exception when check_violation then null; end;
  begin insert into license_keys (key_hash, plan_id, days, label, redeemable_until) values (repeat('c', 64), 'basico', 30, '', '2026-12-31'); raise exception 'FALHOU: aceitou rótulo vazio';
  exception when check_violation then null; end;
  begin insert into license_keys (key_hash, plan_id, days, label, redeemable_until) values (repeat('c', 64), 'basico', 30, repeat('x', 81), '2026-12-31'); raise exception 'FALHOU: aceitou rótulo de 81 caracteres';
  exception when check_violation then null; end;
  begin update license_keys set redeemed_account_id = conta_a where id = lic; raise exception 'FALHOU: conta resgatadora sem data de resgate';
  exception when check_violation then null; end;
  begin update license_keys set redeemed_at = now(), revoked_at = now() where id = lic; raise exception 'FALHOU: licença usada e revogada ao mesmo tempo';
  exception when check_violation then null; end;

  -- B4 (parte do SQL; a concorrência real está em supabase/tests/03_licenca_concorrencia.sh): o resgate é um UPDATE
  -- condicional; a segunda tentativa não acha linha.
  update license_keys set redeemed_at = now(), redeemed_account_id = conta_a where id = lic and redeemed_at is null and revoked_at is null;
  if not found then raise exception 'FALHOU: o primeiro resgate não achou a licença'; end if;
  update license_keys set redeemed_at = now(), redeemed_account_id = conta_b where id = lic and redeemed_at is null and revoked_at is null;
  if found then raise exception 'FALHOU: a licença foi resgatada duas vezes'; end if;

  -- B6: excluir a conta mantém a licença (a conta vira nula).
  delete from account_members where account_id = conta_a;
  delete from accounts where id = conta_a;
  if (select redeemed_account_id from license_keys where id = lic) is not null then raise exception 'FALHOU: licença ficou apontando para conta excluída'; end if;
  if not exists (select 1 from license_keys where id = lic and redeemed_at is not null) then raise exception 'FALHOU: excluir a conta apagou ou liberou a licença'; end if;

  -- B5: owner e cortesia não podem ter vencimento; plano pago pode.
  update accounts set plan_expires_on = '2026-12-01' where id = conta_b; -- plano trial com data: permitido
  begin update accounts set plan_id = 'owner' where id = conta_b; raise exception 'FALHOU: conta owner com vencimento';
  exception when check_violation then null; end;
  begin update accounts set plan_id = 'cortesia' where id = conta_b; raise exception 'FALHOU: conta cortesia com vencimento';
  exception when check_violation then null; end;
  update accounts set plan_id = 'owner', plan_expires_on = null where id = conta_b;
  begin update accounts set plan_expires_on = '2026-12-01' where id = conta_b; raise exception 'FALHOU: aceitou vencimento em conta owner';
  exception when check_violation then null; end;
  update accounts set plan_id = 'trial' where id = conta_b;
end $$;

-- B1: o navegador não lê, não escreve e não ajusta o vencimento.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-00000000000b","role":"authenticated"}', true);
do $$ begin
  begin perform 1 from license_keys; raise exception 'FALHOU: authenticated lê license_keys';
  exception when insufficient_privilege then null; end;
  begin insert into license_keys (key_hash, plan_id, days, label, redeemable_until) values (repeat('d', 64), 'basico', 30, 'x', '2026-12-31'); raise exception 'FALHOU: authenticated cria licença';
  exception when insufficient_privilege then null; end;
  begin update license_keys set revoked_at = now(); raise exception 'FALHOU: authenticated altera licença';
  exception when insufficient_privilege then null; end;
  begin delete from license_keys; raise exception 'FALHOU: authenticated apaga licença';
  exception when insufficient_privilege then null; end;
  begin update accounts set plan_expires_on = '2099-01-01'; raise exception 'FALHOU: o navegador ajustou o vencimento da própria conta';
  exception when insufficient_privilege then null; end;
  -- a conta continua visível para o dono dela (a leitura do vencimento é a mesma de qualquer coluna da conta)
  if (select count(*) from accounts) <> 1 then raise exception 'FALHOU: o membro não enxerga a própria conta'; end if;
end $$;
reset role;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$ begin
  begin perform 1 from license_keys; raise exception 'FALHOU: anon lê license_keys';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- service_role (o worker) lê e grava.
set local role service_role;
do $$ begin
  if (select count(*) from license_keys) <> 1 then raise exception 'FALHOU: service_role não lê license_keys'; end if;
  update license_keys set label = 'Renomeada';
  if not found then raise exception 'FALHOU: service_role não grava license_keys'; end if;
end $$;
reset role;

-- ===== 0027: planos sem 'ia', 'meta_ads' e 'business' (item 5a) =====
-- As migrations 0001 e 0017 semeiam esses três nos planos premium, owner e cortesia; depois da 0027 nenhum plano os lista.
-- Os outros recursos continuam onde estavam.
reset role;
do $$ begin
  if exists (select 1 from plans where features && array['ia','meta_ads','business']::text[]) then
    raise exception 'FALHOU: algum plano ainda lista ia, meta_ads ou business: %', (select string_agg(id, ',') from plans where features && array['ia','meta_ads','business']::text[]);
  end if;
  if not (select features @> array['transmissao','monitoramento','links','paginas_ponte','campanhas']::text[] from plans where id = 'premium') then
    raise exception 'FALHOU: o plano premium perdeu um recurso que devia manter';
  end if;
  if not (select features @> array['transmissao','monitoramento','links','paginas_ponte','campanhas']::text[] from plans where id = 'owner') then
    raise exception 'FALHOU: o plano owner perdeu um recurso que devia manter';
  end if;
  if (select features from plans where id = 'basico') <> '{}' then raise exception 'FALHOU: o plano basico ganhou recurso'; end if;
  -- as tabelas do Meta não foram apagadas
  if to_regclass('public.meta_ad_accounts') is null or to_regclass('public.meta_ad_spend') is null then
    raise exception 'FALHOU: tabela meta_ad_* foi apagada';
  end if;
end $$;

-- ===== 0028: ML automático por padrão em grupo NOVO (item 5a, D) =====
-- Só o default da coluna muda. A coluna segue not null. (Que um grupo antigo com true continua true foi provado à parte,
-- aplicando a 0028 num banco que já tinha o grupo: este script roda depois de todas as migrations e não vê o "antes".)
reset role;
do $$ begin
  if (select column_default from information_schema.columns where table_schema = 'public' and table_name = 'dispatch_groups' and column_name = 'ml_require_approval') <> 'false' then
    raise exception 'FALHOU: o default de ml_require_approval não é false';
  end if;
  if (select is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'dispatch_groups' and column_name = 'ml_require_approval') <> 'NO' then
    raise exception 'FALHOU: ml_require_approval aceita nulo';
  end if;
end $$;

-- ===== Deslogado (tela de login) =====
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$ begin
  -- A tela de login não lê tabela nenhuma (só o Supabase Auth). A tabela pública de planos continua legível.
  if (select count(*) from plans) = 0 then raise exception 'FALHOU: anon não lê plans'; end if;
  -- grupos e fila: sem login o RLS (is_member, sem execute para anon) recusa a leitura.
  begin
    perform 1 from dispatch_groups;
    raise exception 'FALHOU: anon lê dispatch_groups';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from queue_items;
    raise exception 'FALHOU: anon lê queue_items';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from marketplace_status;
    raise exception 'FALHOU: anon lê marketplace_status';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from terms_acceptances;
    raise exception 'FALHOU: anon lê terms_acceptances';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
do $$ begin raise notice 'RLS OK — todos os testes passaram (nada foi gravado: rollback).'; end $$;
rollback;
