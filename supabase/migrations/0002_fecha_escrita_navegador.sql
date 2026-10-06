-- 0002 — Fecha escrita indevida pelo navegador
revoke update on accounts from anon, authenticated;
grant update (name, timezone) on accounts to authenticated;
revoke insert, delete on accounts from anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['ai_usage','dispatches','channel_whatsapp','group_member_events','meta_ad_spend','alerts']
  loop
    execute format('drop policy if exists membro_%1$s on %1$I', t);
    execute format('create policy leitura_%1$s on %1$I for select using (is_member(account_id))', t);
    execute format('revoke insert, update, delete on %I from anon, authenticated', t);
  end loop;
end $$;

grant update (resolved_at) on alerts to authenticated;
create policy resolver_alerts on alerts for update using (is_member(account_id)) with check (is_member(account_id));

revoke insert, update, delete on plans, account_members from anon, authenticated;
revoke insert, update, delete on link_clicks, group_daily_stats from anon, authenticated;
