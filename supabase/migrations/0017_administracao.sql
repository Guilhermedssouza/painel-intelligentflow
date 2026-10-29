-- Administração da plataforma (pedida pelo dono em 28/10/2026).
-- O dono cria a conta de outra pessoa (ex.: um amigo) e escolhe o plano dela pelo painel.
--   * platform_admins: quem é administrador da PLATAFORMA (diferente de account_members.role, que é papel dentro de uma conta).
--     Só o worker (service_role) escreve; o painel só consegue ler a própria linha, para saber se mostra o menu.
--   * admin_log: registro de cada ação administrativa (criar conta, trocar plano). Ninguém lê pelo navegador.
--   * plano "cortesia": igual ao Dono (tudo liberado, sem limites), mas com outro nome e fora da lista de planos à venda.

-- ============ Administradores da plataforma ============
create table platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table platform_admins enable row level security;
create policy admin_ve_a_si_mesmo on platform_admins for select using (user_id = auth.uid());
revoke all on platform_admins from anon, authenticated;
grant select on platform_admins to authenticated;

-- O dono é o primeiro (e hoje o único) administrador. Se o e-mail não existir neste banco, não insere nada.
insert into platform_admins (user_id)
select id from auth.users where lower(email) = 'sg2564224@gmail.com'
on conflict do nothing;

-- ============ Registro das ações ============
create table admin_log (
  id bigint generated always as identity primary key,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,                  -- 'criar_conta' | 'trocar_plano'
  target_account_id uuid references accounts(id) on delete set null,
  target_user_id uuid references auth.users(id) on delete set null,
  detail jsonb not null default '{}',    -- nunca guarda senha
  created_at timestamptz not null default now()
);
alter table admin_log enable row level security;
-- Sem policy: nenhum papel do navegador lê ou escreve. O worker usa a service_role.
revoke all on admin_log from anon, authenticated;
create index admin_log_created_at on admin_log (created_at desc);

-- ============ Plano Cortesia ============
-- Mesmos limites e recursos do Dono. Preço nulo: não aparece nem é cobrado (a tela Planos lista só basico/profissional/premium).
insert into plans (id, name, price_month_cents, max_groups, max_marketplaces, max_dispatches_day, min_interval_min, ai_offers_month, features)
values ('cortesia', 'Cortesia', null, null, null, null, 15, 100000,
        '{transmissao,monitoramento,ia,links,paginas_ponte,meta_ads,campanhas,business}')
on conflict (id) do nothing;
