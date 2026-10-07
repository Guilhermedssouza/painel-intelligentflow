-- Testes de isolamento entre contas e dos privilégios das migrations 0004 e 0005.
-- Roda tudo dentro de uma transação e desfaz no fim (rollback): não deixa dado para trás.
-- Pode ser colado no SQL Editor do Supabase (depois da 0005) ou rodado local (supabase/tests/README.md).
-- Se algo estiver errado, para com "FALHOU: ..."; se tudo passar, termina com o aviso "RLS OK".
begin;

-- Duas contas de teste (o gatilho handle_new_user cria conta, membro e perfil).
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-00000000000a', 'teste-a@exemplo.invalid'),
  ('00000000-0000-4000-a000-00000000000b', 'teste-b@exemplo.invalid');

create temp table t_contas on commit drop as
  select user_id, account_id from account_members
  where user_id in ('00000000-0000-4000-a000-00000000000a', '00000000-0000-4000-a000-00000000000b');
grant select on t_contas to authenticated, anon;

do $$ begin
  if (select count(*) from t_contas) <> 2 then raise exception 'FALHOU: o gatilho não criou as 2 contas'; end if;
end $$;

-- Linha só da conta A: credencial (com segredo) e um destino.
insert into marketplace_credentials (account_id, marketplace, secret_ciphertext, status)
  select account_id, 'aliexpress', '\x01'::bytea, 'conectado' from t_contas where user_id = '00000000-0000-4000-a000-00000000000a';
insert into destinations (account_id, channel, external_id, name)
  select account_id, 'telegram', '-1001', 'Grupo da A' from t_contas where user_id = '00000000-0000-4000-a000-00000000000a';
insert into channel_whatsapp (account_id, instance_name, status, phone, webhook_secret_ciphertext, webhook_secret_iv, webhook_secret_tag)
  select account_id, 'if-testea00', 'conectado', '5511999999999', '\x01'::bytea, '\x02'::bytea, '\x03'::bytea
  from t_contas where user_id = '00000000-0000-4000-a000-00000000000a';

-- ===== Privilégios (0004) =====
do $$ begin
  if has_function_privilege('anon', 'public.handle_new_user()', 'execute') then raise exception 'FALHOU: anon executa handle_new_user'; end if;
  if has_function_privilege('authenticated', 'public.handle_new_user()', 'execute') then raise exception 'FALHOU: authenticated executa handle_new_user'; end if;
  if has_function_privilege('anon', 'public.is_member(uuid)', 'execute') then raise exception 'FALHOU: anon executa is_member'; end if;
  if not has_function_privilege('authenticated', 'public.is_member(uuid)', 'execute') then raise exception 'FALHOU: authenticated perdeu is_member (quebraria o RLS)'; end if;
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

  update destinations set name = 'invadido' where external_id = '-1001';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHOU: conta B alterou destino da conta A'; end if;

  begin
    insert into destinations (account_id, channel, external_id)
      select account_id, 'telegram', '-999' from t_contas where user_id = '00000000-0000-4000-a000-00000000000a';
    raise exception 'FALHOU: conta B inseriu destino na conta A';
  exception when insufficient_privilege then null;  -- RLS recusou: certo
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
  if (select count(status) from channel_whatsapp where status = 'conectado') <> 1 then raise exception 'FALHOU: conta A não vê o próprio WhatsApp'; end if;
  if (select count(*) from account_members) <> 1 then raise exception 'FALHOU: account_members da conta A'; end if;
  if (select count(*) from profiles) <> 1 then raise exception 'FALHOU: profiles da conta A'; end if;
end $$;

-- ===== Deslogado (tela de login) =====
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$ begin
  -- A tela de login não lê tabela nenhuma (só o Supabase Auth). A tabela pública de planos continua legível.
  if (select count(*) from plans) = 0 then raise exception 'FALHOU: anon não lê plans'; end if;
  begin
    perform 1 from marketplace_status;
    raise exception 'FALHOU: anon lê marketplace_status';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
do $$ begin raise notice 'RLS OK — todos os testes passaram (nada foi gravado: rollback).'; end $$;
rollback;
