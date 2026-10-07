# Como começar no Claude Code (passo a passo)

## 1. Criar o repositório no GitHub
1. github.com → **New repository** → nome `painel-intelligentflow` → **Private** → Create.
2. Na página do repo vazio: **uploading an existing file** → arraste **todo o conteúdo desta pasta** (`CLAUDE.md`, `README.md`, `COMO-COMECAR.md`, `docs/`, `supabase/`, `referencia/`) → Commit.

## 2. Código de referência
Já está em `referencia/` (copiado e conferido sem segredos em 05/10/2026). Nada a fazer.

## 3. Criar o projeto no Supabase
1. supabase.com → New project (região São Paulo).
2. **SQL Editor** → cole o conteúdo de `supabase/migrations/0001_schema.sql` → Run.
3. Guarde: Project URL, chave publishable (`sb_publishable_...`, antiga anon key), service_role key (esta última **só** vai para a VPS, nunca para o painel nem para o GitHub).

## 4. Abrir no Claude Code (nuvem)
claude.ai/code → conectar o GitHub → escolher o repo `painel-intelligentflow`.

Cole este prompt na primeira sessão:

```
Leia CLAUDE.md, depois docs/01-ESPECIFICACAO-TELAS.md, docs/02-ARQUITETURA.md e docs/03-FASES.md inteiros.

Execute somente a Fase 0 de docs/03-FASES.md:
- monorepo pnpm com apps/web, apps/worker, packages/core
- painel React + Vite + TS + Tailwind + shadcn/ui com login/cadastro/recuperar senha no Supabase
- barra lateral com os 19 itens do menu na ordem da especificação, itens de plano superior com cadeado
- todas as telas criadas com título, subtítulo e estado vazio exatamente como na especificação
- identidade IntelligentFlow (tema escuro/claro, azul #3B82F6 + ciano #22D3EE, sem preto e dourado)
- worker Node mínimo com GET /health e Dockerfile + docker-compose para a VPS
- netlify.toml para o painel

Variáveis do Supabase vão em .env.example, nunca valores reais no repo.
No final, atualize docs/03-FASES.md marcando o que foi feito e me diga exatamente o que eu preciso fazer (Netlify, VPS) para os critérios de aceite da Fase 0.
```

Uma fase por sessão. Quando terminar uma, abra outra sessão com: "Leia CLAUDE.md e docs/03-FASES.md e execute a próxima fase pendente."

## 5. O que só você pode fazer (o Claude Code não tem acesso)
- Conectar o Netlify ao repo e colocar as variáveis `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (ou o nome antigo `VITE_SUPABASE_ANON_KEY`) e `VITE_WORKER_URL`.
- Na VPS: subir o worker (`docs/DEPLOY-VPS.md`) e, na Fase 2 parte B, a Evolution API; apontar `api.intelligentflow.app.br` para a VPS.
- Escanear o QR do número de disparo.
- Gerar as credenciais nas lojas (Shopee, AliExpress, Awin…).
- Descoberta do Mercado Livre e da Amazon (Fase 7) com a sua conta logada.
