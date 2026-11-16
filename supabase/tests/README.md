# Testes SQL

- `01_simula_supabase_local.sql` — **só para Postgres local**. Cria o mínimo que o Supabase já tem (papéis `anon`/`authenticated`/`service_role`, `auth.users`, `auth.uid()`). Nunca rodar no Supabase.
- `02_testes_rls.sql` — isolamento entre contas (conta B não vê nem altera nada da conta A, inclusive em `marketplace_status`) e privilégios das migrations 0004, 0005, 0006, 0007, 0008 (`is_member` fora da API), 0018 (`marketplace_status` só leitura) 0020 (aceite dos termos: só o gatilho grava, com a hora do servidor), 0021 (conta suspensa não lê nem escreve; outra conta, administrador e `service_role` intactos; reativar devolve), 0022 (`link_clicks.kind`: linha antiga vira visita, tipo desconhecido recusado) , 0023 (aceite da versão `2026-11-16`), 0026 (aceite da versão `2026-11-17`; as anteriores continuam gravando) 0027 (nenhum plano lista `ia`, `meta_ads` nem `business`; tabelas `meta_ad_*` intactas), 0028 (`ml_require_approval` com default `false` e `not null`), 0029 (aceite da versão `2026-11-18`; as anteriores continuam gravando) e 0024 (`campaigns` sem escrita do navegador; `campaign_spend` com RLS, centavos inteiros e positivos, cascade) (grupos e fila só o worker escreve). Roda numa transação e desfaz tudo no fim. Pode ser colado no SQL Editor do Supabase depois da 0029: termina com o aviso `RLS OK`, ou para com `FALHOU: ...`.

Rodar local (Postgres 16 instalado):

```bash
createdb -h /tmp -p 54329 -U postgres rls_teste
psql -h /tmp -p 54329 -U postgres -d rls_teste -v ON_ERROR_STOP=1 -f supabase/tests/01_simula_supabase_local.sql
for f in supabase/migrations/*.sql; do psql -h /tmp -p 54329 -U postgres -d rls_teste -v ON_ERROR_STOP=1 -f "$f"; done
psql -h /tmp -p 54329 -U postgres -d rls_teste -v ON_ERROR_STOP=1 -f supabase/tests/02_testes_rls.sql
```

- `03_licenca_concorrencia.sh` — resgate duplo de licença com **duas sessões reais** do Postgres (item 4a): exatamente uma ganha, também contra "revogar" ao mesmo tempo. **Só em banco local** (grava e apaga linhas de teste em `license_keys`). Não entra no `pnpm test`.

```bash
PGHOST=/tmp PGPORT=54329 PGUSER=postgres PGDATABASE=rls_teste bash supabase/tests/03_licenca_concorrencia.sh
```
