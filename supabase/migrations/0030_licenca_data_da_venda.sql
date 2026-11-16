-- 0030 — Data da venda da licença (item 4c, G; 16/11/2026).
--
-- `license_keys.sold_on` (date, dia de Brasília): o dia em que o dono VENDEU a licença. É a base do prazo de reembolso
-- de 7 dias corridos (CDC art. 49; o dia da venda é o dia 0, então o dia 7 ainda vale e o 8 não).
--   * Preenchida ao gerar a licença (padrão: hoje, no painel de administração; o dono pode corrigir antes de gerar).
--   * Licenças antigas ficam NULAS: o prazo delas usa o dia em que foram geradas (`created_at`, em Brasília). A migration
--     não inventa data de venda para ninguém.
--   * Não aceita data futura. O check usa o dia de Brasília de agora; ele só fica "mais verdadeiro" com o tempo, então
--     restaurar um backup depois não o viola.
-- A tabela continua com RLS ligada, SEM política, e `revoke all` do navegador (0025): nada novo a conceder.
-- Pode rodar mais de uma vez.

alter table public.license_keys add column if not exists sold_on date;
comment on column public.license_keys.sold_on is
  'Dia da venda (Brasília). Base do reembolso de 7 dias corridos. Nulo = licença antiga: vale o dia de geração (created_at).';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'license_keys_venda_nao_futura' and conrelid = 'public.license_keys'::regclass) then
    alter table public.license_keys add constraint license_keys_venda_nao_futura
      check (sold_on is null or sold_on <= (now() at time zone 'America/Sao_Paulo')::date);
  end if;
end $$;
