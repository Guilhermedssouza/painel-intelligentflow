# CLAUDE.md — Painel IntelligentFlow (ofertas de afiliado)

Leia este arquivo inteiro antes de qualquer tarefa. Depois leia `docs/03-FASES.md` para saber em que fase o projeto está.

## O que é

Painel web + worker que busca ofertas de afiliado em vários marketplaces, filtra por regras de cada "grupo de disparo", monta a mensagem e envia para grupos de WhatsApp e Telegram, no automático ou manualmente.

A referência funcional é um produto concorrente que foi mapeado tela por tela (`docs/01-ESPECIFICACAO-TELAS.md`). **Copiamos as funções, não a marca.** Proibido usar nome, logo, cores, textos de marketing ou código do concorrente. A marca é **IntelligentFlow**.

## Dono e uso

- Dono: Guilherme (IntelligentFlow). Primeiro usuário: ele mesmo.
- O sistema nasce **multiusuário** (cada linha de dado tem `account_id`, RLS em tudo), para poder vender depois. Mas planos e cobrança são a **última fase**. Até lá a conta dele tem limites ilimitados.

## Stack (decidida, não trocar sem pedir)

| Camada | Tecnologia |
|---|---|
| Painel | React + Vite + TypeScript + Tailwind + shadcn/ui, deploy no Netlify |
| Banco + login | Supabase (Postgres, Auth, RLS, Edge Functions, Storage) |
| Worker | Node 20 + TypeScript na VPS Hostinger do Guilherme (Ubuntu), via Docker Compose. Fila com `pg-boss` no próprio Postgres do Supabase |
| WhatsApp | Evolution API self-hosted na mesma VPS (uma instância por conta) |
| Telegram | Bot API oficial (token do @BotFather) |

Monorepo:

```
apps/web        → painel
apps/worker     → busca, filtro, fila, disparo, agendador, webhooks
packages/core   → tipos compartilhados, motor de template, filtros (puro, testado)
supabase/       → migrations, edge functions, seed
docs/           → especificação, arquitetura, fases
```

## Regras de trabalho

1. **Uma fase por vez.** Não comece a próxima fase sem os critérios de aceite da atual passarem (`docs/03-FASES.md`). Marque o que foi feito lá, com data.
2. **Nada de inventar endpoint.** Integrações com marketplace (principalmente Mercado Livre e Amazon, que são scraping) devem ser descobertas e testadas de verdade antes de virar código de produção. Se não der para confirmar, deixe o adaptador marcado `experimental` e diga isso no PR.
3. **Credenciais nunca em texto puro.** Criptografar com AES-256-GCM (chave em variável de ambiente `CREDENTIALS_KEY`, só no worker e nas edge functions). O painel nunca lê o segredo de volta, só "configurado / não configurado" e a data do último teste.
4. **`packages/core` tem teste.** Motor de template e filtros são funções puras com testes (Vitest). Um bug de preço errado em post público custa a credibilidade do grupo.
5. **Português do Brasil** em toda a interface, mensagens de erro e commits.
6. Commits pequenos, mensagem em português dizendo o que mudou e por quê.
7. Atualize `docs/` quando uma decisão mudar. Decisão sem registro some na próxima sessão.
8. Toda migration que criar tabela deve, na mesma migration, ativar RLS e, se a tabela for preenchida só pelo worker ou por Edge Function, rodar `revoke insert, update, delete, truncate on <tabela> from anon, authenticated`. Isso vale também para tabelas criadas por bibliotecas (ex.: pg-boss): coloque-as em um schema próprio fora do `public`.

## Identidade visual do painel

- Nome no topo: **IntelligentFlow** (wordmark em texto, sem ícone copiado de ninguém).
- Tema escuro por padrão, com modo claro.
- Cor de destaque: azul elétrico `#3B82F6` com ciano `#22D3EE` em gradientes. **Não usar preto+dourado** (é a identidade do concorrente).
- Fonte: Inter (interface) e JetBrains Mono (variáveis de template, IDs).
- Tokens de cor em CSS variables; nada de cor solta em componente.

## Padrão de marca dos posts

Já existe um padrão travado para os posts de Telegram do canal "Ofertas e Promoções BR" (ver `docs/PADRAO-MARCA.md`, copiado da pasta `01-promocoes-afiliados`). Ele vira o **template padrão** do sistema, ao lado dos modelos com variantes. Regras desse padrão que viram filtros do sistema:
- desconto < 10% ou > 80% → descarta (anti-desconto falso)
- nota < 4.0 ou avaliações < 50 → descarta (quando a loja informa)
- bloco de cupom sempre presente (com cupom / "aplique os cupons da loja")

## Trava do /admin com autenticador (`ADMIN_EXIGE_AAL2`)

- Variável do worker (`.env` da VPS; modelo em `apps/worker/.env.example`). **Vazia ou `0` = desligada (padrão e rollback).** `1` = toda rota `/admin` exige sessão `aal2` (senha + código TOTP); sem isso responde 403 com `mfa_necessario`. Valor fora de `1/true/0/false/vazio` conta como ligada e avisa no log.
- O `aal` é lido em `apps/worker/src/sessao.ts` do **mesmo token** que o `exigirConta` validou com `auth.getUser`; nunca de um parse separado do header. JWT forjado com `aal2` e assinatura inválida cai no 401 antes (`apps/worker/test/aal.test.ts`).
- O código é pedido só no `/admin` e em Configurações, nunca no login. O cadastro do autenticador (MFA nativo do Supabase) só aparece para administrador. Sem migration e sem segredo no código nem nos logs.
- Mudar a flag exige recriar o worker (`docker compose … up -d --force-recreate if-worker`). Detalhes e rollout em `docs/ADMINISTRACAO.md`.

