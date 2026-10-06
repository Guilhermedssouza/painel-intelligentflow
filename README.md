# Painel IntelligentFlow — Ofertas de afiliado

Painel + worker para buscar ofertas de afiliado (Amazon, Mercado Livre, Shopee, AliExpress, KaBuM, Nike, Adidas, Temu, Shein), filtrar por regras de cada grupo e disparar no WhatsApp e no Telegram.

- `CLAUDE.md` — regras do projeto (o Claude Code lê isto primeiro)
- `docs/01-ESPECIFICACAO-TELAS.md` — todas as telas, campos e textos
- `docs/02-ARQUITETURA.md` — stack, fluxo, integrações, segurança
- `docs/03-FASES.md` — ordem de construção e critérios de aceite
- `docs/PADRAO-MARCA.md` — padrão travado dos posts
- `supabase/migrations/0001_schema.sql` — banco completo (testado: cria conta no cadastro, isola contas por RLS, bloqueia leitura de segredo pelo navegador)
- `referencia/` — código do fluxo n8n antigo, para portar (não executar)

Status: Fase 0 (fundação) com código pronto em 06/10/2026; faltam o deploy no Netlify e na VPS (ver `docs/03-FASES.md`).

## Rodar local

```bash
corepack enable            # usa o pnpm da versão fixada no package.json
pnpm install
cp apps/web/.env.example apps/web/.env.local   # preencher URL e anon key do Supabase
pnpm dev                   # painel em http://localhost:5173
pnpm dev:worker            # worker em http://localhost:3000/health
pnpm test                  # Vitest (core e worker)
pnpm typecheck && pnpm build
```

- `apps/web` — painel (React + Vite + Tailwind + shadcn/ui), deploy pelo `netlify.toml`
- `apps/worker` — worker Node (Fase 0: só `GET /health`)
- `packages/core` — tipos e catálogo compartilhados (motor de template e filtros na Fase 1)
- `deploy/vps` — `docker-compose.yml` + `Caddyfile` (HTTPS) para a VPS
