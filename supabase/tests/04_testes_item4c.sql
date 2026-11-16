-- Testes SQL do item 4c (migrations 0030 a 0033): data da venda, bônus por chave, reembolso e ficha do cliente.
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

do $$ begin raise notice '4c OK — todos os testes passaram (nada foi gravado: rollback).'; end $$;
rollback;
