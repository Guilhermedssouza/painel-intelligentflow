-- 0032 — Reembolso da licença (item 4c, J; 16/11/2026).
--
-- `license_keys.refunded_at`: quando o dono reembolsou a compra pelo /admin (botão "Reembolsar"). A licença já USADA não
-- pode ser "revogada" (o check da 0025 proíbe revogada e usada ao mesmo tempo, de propósito), então o reembolso ganha a
-- sua própria marca; a licença continua `usada` e a conta é suspensa com o motivo "reembolso" (mecanismo da 0019). A licença
-- NÃO usada reembolsada é revogada junto. Nada é apagado.
-- Quem reembolsou, quando, o motivo e o valor (texto livre) ficam no `admin_log`, não aqui.
-- A tabela continua com RLS ligada, sem política e `revoke all` do navegador (0025).
-- Pode rodar mais de uma vez.

alter table public.license_keys add column if not exists refunded_at timestamptz;
comment on column public.license_keys.refunded_at is 'Quando a compra foi reembolsada pelo /admin. Quem, motivo e valor ficam no admin_log.';

do $$ begin
  -- "Reembolsada" só faz sentido para licença usada ou revogada (nunca "disponível": esta é revogada junto).
  if not exists (select 1 from pg_constraint where conname = 'license_keys_reembolso_so_usada_ou_revogada' and conrelid = 'public.license_keys'::regclass) then
    alter table public.license_keys add constraint license_keys_reembolso_so_usada_ou_revogada
      check (refunded_at is null or redeemed_at is not null or revoked_at is not null);
  end if;
end $$;
