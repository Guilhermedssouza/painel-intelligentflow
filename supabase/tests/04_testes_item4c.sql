-- Testes SQL do item 4c (migrations 0030 a 0033; a 0034 é conferida em 02_testes_rls.sql): data da venda, bônus por chave, reembolso e ficha do cliente.
-- Roda numa transação e desfaz tudo no fim. Só em banco LOCAL com as migrations aplicadas e o 01_simula_supabase_local.sql.
-- Termina com o aviso "4c OK" ou para com "FALHOU: ...".
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-0000000000a1', 'cliente-a@exemplo.invalid', '{}'),
  ('00000000-0000-4000-a000-0000000000b1', 'cliente-b@exemplo.invalid', '{}');
create temp table t4 on commit drop as
  select user_id, account_id from account_members where user_id in ('00000000-0000-4000-a000-0000000000a1', '00000000-0000-4000-a000-0000000000b1');
grant select on t4 to authenticated, anon, service_role;

-- ===== G (0030): data da venda =====
do $$
declare hoje date := (now() at time zone 'America/Sao_Paulo')::date; lic uuid;
begin
  insert into license_keys (key_hash, plan_id, days, label, redeemable_until) values (repeat('1', 64), 'basico', 30, 'antiga', hoje + 30) returning id into lic;
  if (select sold_on from license_keys where id = lic) is not null then raise exception 'FALHOU: licença sem data de venda não ficou com sold_on nulo'; end if;
  insert into license_keys (key_hash, plan_id, days, label, redeemable_until, sold_on) values (repeat('2', 64), 'basico', 30, 'hoje', hoje + 30, hoje);
  insert into license_keys (key_hash, plan_id, days, label, redeemable_until, sold_on) values (repeat('3', 64), 'basico', 30, 'ontem', hoje + 30, hoje - 1);
  begin
    insert into license_keys (key_hash, plan_id, days, label, redeemable_until, sold_on) values (repeat('4', 64), 'basico', 30, 'amanhã', hoje + 30, hoje + 1);
    raise exception 'FALHOU: aceitou data de venda no futuro';
  exception when check_violation then null; end;
end $$;

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-a000-0000000000a1"}', true);
do $$ begin
  begin perform sold_on from license_keys; raise exception 'FALHOU: authenticated lê sold_on'; exception when insufficient_privilege then null; end;
  begin update license_keys set sold_on = null; raise exception 'FALHOU: authenticated altera sold_on'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ===== H (0031): bônus por chave =====
do $$
declare hoje date := (now() at time zone 'America/Sao_Paulo')::date; conta uuid := (select account_id from t4 where user_id = '00000000-0000-4000-a000-0000000000a1');
begin
  -- licença: bônus válido (Premium dentro de uma licença Básico) e no limite (bônus = dias)
  insert into license_keys (key_hash, plan_id, days, label, redeemable_until, bonus_plan_id, bonus_days) values (repeat('5', 64), 'basico', 90, 'com bônus', hoje + 30, 'premium', 30);
  insert into license_keys (key_hash, plan_id, days, label, redeemable_until, bonus_plan_id, bonus_days) values (repeat('6', 64), 'basico', 90, 'bônus inteiro', hoje + 30, 'profissional', 90);
  begin insert into license_keys (key_hash, plan_id, days, label, redeemable_until, bonus_plan_id, bonus_days) values (repeat('7', 64), 'basico', 90, 'x', hoje + 30, 'premium', 91); raise exception 'FALHOU: bônus maior que o prazo';
  exception when check_violation then null; end;
  begin insert into license_keys (key_hash, plan_id, days, label, redeemable_until, bonus_plan_id, bonus_days) values (repeat('7', 64), 'basico', 90, 'x', hoje + 30, 'premium', 0); raise exception 'FALHOU: bônus de 0 dias';
  exception when check_violation then null; end;
  begin insert into license_keys (key_hash, plan_id, days, label, redeemable_until, bonus_plan_id) values (repeat('7', 64), 'basico', 90, 'x', hoje + 30, 'premium'); raise exception 'FALHOU: plano de bônus sem dias';
  exception when check_violation then null; end;
  begin insert into license_keys (key_hash, plan_id, days, label, redeemable_until, bonus_days) values (repeat('7', 64), 'basico', 90, 'x', hoje + 30, 10); raise exception 'FALHOU: dias de bônus sem plano';
  exception when check_violation then null; end;
  begin insert into license_keys (key_hash, plan_id, days, label, redeemable_until, bonus_plan_id, bonus_days) values (repeat('7', 64), 'basico', 90, 'x', hoje + 30, 'basico', 10); raise exception 'FALHOU: bônus do mesmo plano';
  exception when check_violation then null; end;
  begin insert into license_keys (key_hash, plan_id, days, label, redeemable_until, bonus_plan_id, bonus_days) values (repeat('7', 64), 'premium', 90, 'x', hoje + 30, 'basico', 10); raise exception 'FALHOU: bônus de plano inferior';
  exception when check_violation then null; end;
  begin insert into license_keys (key_hash, plan_id, days, label, redeemable_until, bonus_plan_id, bonus_days) values (repeat('7', 64), 'premium', 90, 'x', hoje + 30, 'premium', 10); raise exception 'FALHOU: bônus premium sobre premium';
  exception when check_violation then null; end;
  begin insert into license_keys (key_hash, plan_id, days, label, redeemable_until, bonus_plan_id, bonus_days) values (repeat('7', 64), 'basico', 90, 'x', hoje + 30, 'cortesia', 10); raise exception 'FALHOU: bônus de plano cortesia';
  exception when check_violation then null; end;
  begin insert into license_keys (key_hash, plan_id, days, label, redeemable_until, bonus_plan_id, bonus_days) values (repeat('7', 64), 'basico', 90, 'x', hoje + 30, 'owner', 10); raise exception 'FALHOU: bônus de plano owner';
  exception when check_violation then null; end;

  -- conta: bônus coerente, e cada incoerência recusada
  if (select count(*) from accounts where paid_plan_id is not null or bonus_ends_on is not null or bonus_used_at is not null) <> 0 then raise exception 'FALHOU: conta nasceu com bônus'; end if;
  update accounts set plan_id = 'premium', paid_plan_id = 'basico', bonus_ends_on = hoje + 30, bonus_used_at = now() where id = conta;
  begin update accounts set paid_plan_id = null where id = conta; raise exception 'FALHOU: aceitou fim do bônus sem plano pago';
  exception when check_violation then null; end;
  begin update accounts set bonus_ends_on = null where id = conta; raise exception 'FALHOU: aceitou plano pago sem fim do bônus';
  exception when check_violation then null; end;
  begin update accounts set bonus_used_at = null where id = conta; raise exception 'FALHOU: aceitou bônus ativo sem a marca de bônus usado';
  exception when check_violation then null; end;
  begin update accounts set plan_id = 'basico' where id = conta; raise exception 'FALHOU: plano do bônus igual ao pago';
  exception when check_violation then null; end;
  begin update accounts set plan_id = 'profissional', paid_plan_id = 'premium' where id = conta; raise exception 'FALHOU: bônus de plano inferior ao pago';
  exception when check_violation then null; end;
  begin update accounts set plan_id = 'owner' where id = conta; raise exception 'FALHOU: bônus em conta owner';
  exception when check_violation then null; end;
  begin update accounts set plan_id = 'cortesia' where id = conta; raise exception 'FALHOU: bônus em conta cortesia';
  exception when check_violation then null; end;
  begin update accounts set paid_plan_id = 'trial' where id = conta; raise exception 'FALHOU: plano pago trial em bônus';
  exception when check_violation then null; end;
  -- a devolução do plano (o que o job faz): plano pago volta, bônus some, a marca de bônus usado FICA
  update accounts set plan_id = paid_plan_id, paid_plan_id = null, bonus_ends_on = null where id = conta;
  if (select bonus_used_at from accounts where id = conta) is null then raise exception 'FALHOU: a devolução apagou a marca de bônus usado'; end if;
  if (select plan_id from accounts where id = conta) <> 'basico' then raise exception 'FALHOU: a devolução não voltou ao plano pago'; end if;
  -- trocar plano durante o bônus (o que o /admin faz): limpa os dois campos de uma vez
  update accounts set plan_id = 'premium', paid_plan_id = 'basico', bonus_ends_on = hoje + 5 where id = conta;
  update accounts set plan_id = 'profissional', paid_plan_id = null, bonus_ends_on = null where id = conta;
end $$;

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-a000-0000000000a1"}', true);
do $$ begin
  -- o navegador lê a PRÓPRIA conta (inclui as colunas do bônus) mas não escreve nelas
  if (select count(*) from accounts) <> 1 then raise exception 'FALHOU: authenticated deveria ver só a própria conta'; end if;
  begin update accounts set paid_plan_id = 'basico'; raise exception 'FALHOU: authenticated escreve paid_plan_id'; exception when insufficient_privilege then null; end;
  begin update accounts set bonus_ends_on = current_date; raise exception 'FALHOU: authenticated escreve bonus_ends_on'; exception when insufficient_privilege then null; end;
  begin update accounts set bonus_used_at = null; raise exception 'FALHOU: authenticated apaga bonus_used_at'; exception when insufficient_privilege then null; end;
  begin update accounts set plan_id = 'premium'; raise exception 'FALHOU: authenticated escreve plan_id'; exception when insufficient_privilege then null; end;
  begin perform bonus_plan_id from license_keys; raise exception 'FALHOU: authenticated lê o bônus da licença'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ===== J (0032): reembolso da licença =====
do $$
declare hoje date := (now() at time zone 'America/Sao_Paulo')::date; lic uuid; conta uuid := (select account_id from t4 where user_id = '00000000-0000-4000-a000-0000000000b1');
begin
  insert into license_keys (key_hash, plan_id, days, label, redeemable_until) values (repeat('8', 64), 'basico', 30, 'reembolso', hoje + 30) returning id into lic;
  begin update license_keys set refunded_at = now() where id = lic; raise exception 'FALHOU: aceitou reembolso de licença disponível (nem usada nem revogada)';
  exception when check_violation then null; end;
  -- usada: o reembolso marca a licença sem revogar (usada + revogada é proibido desde a 0025)
  update license_keys set redeemed_at = now(), redeemed_account_id = conta where id = lic;
  update license_keys set refunded_at = now() where id = lic;
  begin update license_keys set revoked_at = now() where id = lic; raise exception 'FALHOU: licença usada ficou revogada ao reembolsar';
  exception when check_violation then null; end;
  -- não usada: reembolso e revogação juntos
  insert into license_keys (key_hash, plan_id, days, label, redeemable_until) values (repeat('9', 64), 'basico', 30, 'reembolso2', hoje + 30) returning id into lic;
  update license_keys set revoked_at = now(), refunded_at = now() where id = lic;
  -- excluir a conta mantém a licença reembolsada
  delete from accounts where id = conta;
  if (select count(*) from license_keys where refunded_at is not null) <> 2 then raise exception 'FALHOU: excluir a conta apagou licença reembolsada'; end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-a000-0000000000a1"}', true);
do $$ begin
  begin perform refunded_at from license_keys; raise exception 'FALHOU: authenticated lê refunded_at'; exception when insufficient_privilege then null; end;
  begin update license_keys set refunded_at = null; raise exception 'FALHOU: authenticated altera refunded_at'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ===== K (0033): ficha do cliente e uso por conta =====
-- (a conta do cliente B foi excluída no bloco J; usamos duas contas novas)
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-0000000000c1', 'cliente-c@exemplo.invalid', '{}'),
  ('00000000-0000-4000-a000-0000000000d1', 'cliente-d@exemplo.invalid', '{}');
create temp table t4k on commit drop as select user_id, account_id from account_members where user_id in ('00000000-0000-4000-a000-0000000000c1', '00000000-0000-4000-a000-0000000000d1');
grant select on t4k to authenticated, anon, service_role;

do $$
declare c uuid := (select account_id from t4k where user_id = '00000000-0000-4000-a000-0000000000c1'); d uuid := (select account_id from t4k where user_id = '00000000-0000-4000-a000-0000000000d1');
  desde timestamptz := now() - interval '30 days'; r record;
begin
  -- ficha: checks
  insert into customer_profiles (account_id, full_name, whatsapp, contact_email, sale_origin, notes) values (c, 'Cliente C', '5524999512371', 'c@exemplo.com', 'indicação', 'vip');
  begin insert into customer_profiles (account_id, whatsapp) values (d, '(24) 99951-2371'); raise exception 'FALHOU: aceitou WhatsApp com pontuação'; exception when check_violation then null; end;
  begin insert into customer_profiles (account_id, whatsapp) values (d, '123456789'); raise exception 'FALHOU: aceitou WhatsApp com 9 dígitos'; exception when check_violation then null; end;
  begin insert into customer_profiles (account_id, notes) values (d, repeat('x', 2001)); raise exception 'FALHOU: aceitou observação com 2001 caracteres'; exception when check_violation then null; end;
  begin insert into customer_profiles (account_id, full_name) values (d, repeat('x', 121)); raise exception 'FALHOU: aceitou nome com 121 caracteres'; exception when check_violation then null; end;
  begin insert into customer_profiles (account_id) values (c); raise exception 'FALHOU: duas fichas para a mesma conta'; exception when unique_violation then null; end;
  if not (select relrowsecurity from pg_class where oid = 'public.customer_profiles'::regclass) then raise exception 'FALHOU: customer_profiles sem RLS'; end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'customer_profiles') then raise exception 'FALHOU: customer_profiles tem política'; end if;

  -- uso por conta: C tem 2 grupos, 3 posts enviados no período (1 falhou, 1 antigo), WhatsApp conectado; D nada
  insert into dispatch_groups (account_id, name, template) values (c, 'g1', 't'), (c, 'g2', 't');
  insert into dispatches (account_id, channel, status, created_at) values
    (c, 'telegram', 'enviado', now()), (c, 'whatsapp', 'enviado', now() - interval '29 days'), (c, 'telegram', 'enviado', now() - interval '31 days'),
    (c, 'telegram', 'falhou', now()), (d, 'telegram', 'enviado', now() - interval '60 days');
  insert into channel_whatsapp (account_id, instance_name, status) values (c, 'if-c', 'conectado'), (d, 'if-d', 'desconectado');
  select * into r from admin_uso_por_conta(desde) where account_id = c;
  if r.grupos <> 2 or r.disparos <> 2 or r.whatsapp_conectado is not true then raise exception 'FALHOU: uso da conta C errado (grupos %, disparos %, wa %)', r.grupos, r.disparos, r.whatsapp_conectado; end if;
  select * into r from admin_uso_por_conta(desde) where account_id = d;
  if r.grupos <> 0 or r.disparos <> 0 or r.whatsapp_conectado is not false then raise exception 'FALHOU: uso da conta D errado (grupos %, disparos %, wa %)', r.grupos, r.disparos, r.whatsapp_conectado; end if;
  if (select count(*) from admin_uso_por_conta(desde)) <> (select count(*) from accounts) then raise exception 'FALHOU: o uso não traz uma linha por conta'; end if;
  -- excluir a conta leva a ficha junto
  delete from accounts where id = c;
  if exists (select 1 from customer_profiles where account_id = c) then raise exception 'FALHOU: excluir a conta deixou a ficha para trás'; end if;
end $$;

-- o navegador não lê, não grava e não chama nada disso (nem o dono da ficha)
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-a000-0000000000d1"}', true);
do $$
declare d uuid := (select account_id from t4k where user_id = '00000000-0000-4000-a000-0000000000d1');
begin
  begin perform 1 from customer_profiles; raise exception 'FALHOU: authenticated lê customer_profiles'; exception when insufficient_privilege then null; end;
  begin insert into customer_profiles (account_id, full_name) values (d, 'Eu mesmo'); raise exception 'FALHOU: authenticated cria ficha'; exception when insufficient_privilege then null; end;
  begin update customer_profiles set full_name = 'x'; raise exception 'FALHOU: authenticated altera ficha'; exception when insufficient_privilege then null; end;
  begin delete from customer_profiles; raise exception 'FALHOU: authenticated apaga ficha'; exception when insufficient_privilege then null; end;
  begin perform * from admin_uso_por_conta(now()); raise exception 'FALHOU: authenticated chama admin_uso_por_conta'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$ begin
  begin perform 1 from customer_profiles; raise exception 'FALHOU: anon lê customer_profiles'; exception when insufficient_privilege then null; end;
  begin perform * from admin_uso_por_conta(now()); raise exception 'FALHOU: anon chama admin_uso_por_conta'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role service_role;
do $$ begin
  perform 1 from customer_profiles;
  perform * from admin_uso_por_conta(now());
end $$;
reset role;

do $$ begin raise notice '4c OK — todos os testes passaram (nada foi gravado: rollback).'; end $$;
rollback;
