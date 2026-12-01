# Fases de construção — Painel IntelligentFlow

Regra: só passa para a próxima fase quando **todos** os critérios de aceite da atual forem verificados de verdade (não "deve funcionar"). Marque `[x]` com a data.

A ordem foi pensada para ter algo **postando de verdade** o quanto antes (fase 3), e deixar o que depende de scraping frágil e de recurso Premium para o fim.

---

## Fase 0 — Fundação (repo, banco, login, layout)
- [x] Monorepo (pnpm workspaces): `apps/web`, `apps/worker`, `packages/core`, `supabase/`. (06/10/2026)
- [x] Rodar `supabase/migrations/0001_schema.sql` num projeto Supabase novo. (feito pelo Guilherme antes de 06/10/2026: 26 tabelas, RLS, 5 planos, trigger `on_auth_user_created`; `revoke all on marketplace_status from anon` aplicado no banco e copiado para o arquivo em 06/10/2026)
- [x] Painel: login, cadastro, recuperar senha (+ tela "Criar nova senha" do link do email, + link mágico opcional); layout com barra lateral completa (19 itens na ordem da especificação, cadeado nos itens de plano superior conforme `plans.features`), topo com tema escuro/claro e menu do usuário, identidade IntelligentFlow. (06/10/2026)
- [x] Todas as telas existem como página com título, subtítulo e estado vazio (19 do menu + Extensão + Planos + 404). (06/10/2026)
- [x] Conta do Guilherme com `plan_id = 'owner'` — aplicado no banco pelo Guilherme (informado em 06/10/2026).
- [x] Deploy do painel no Netlify — no ar (informado pelo Guilherme em 06/10/2026).
- [x] Worker no Docker da VPS com HTTPS — feito na Fase 2 parte A, validado em produção em 07/10/2026 (06/10/2026: `deploy/vps/` agora usa o Nginx Proxy Manager da VPS, não o Caddy; passo a passo em `docs/DEPLOY-VPS.md`).

Aceite:
- [x] Cadastro cria conta + instância `if-xxxxxxxx` (trigger). — confirmado pelo Guilherme no Supabase real em 06/10/2026.
- [ ] Usuário A não vê nada da conta do usuário B (testar com 2 contas). — **ainda não testado** (06/10/2026).
- [ ] Todas as rotas do menu abrem sem erro, em celular e desktop. — verificado em 06/10/2026 com Playwright (390×844 e 1366×800, planos Teste e Dono, Supabase simulado): 22 rotas autenticadas + 4 públicas, sem erro de JS e sem rolagem horizontal. Falta repetir no celular, no Netlify com o Supabase real — **ainda não testado** (06/10/2026).
- [x] Worker responde `GET /health` via HTTPS na VPS. — validado em produção (`https://api.intelligentflow.app.br/health`), informado pelo Guilherme em 07/10/2026 (feito na Fase 2 parte A).

Status informado pelo Guilherme em 06/10/2026: Fase 0 mergeada na `main` e painel no ar no Netlify; Fase 1 liberada. Atualizado em 06/10/2026: cadastro e plano owner confirmados no banco; teste com 2 contas e rotas no celular pendentes; worker na VPS adiado para a Fase 2.

### Registro da Fase 0 (decisões e pendências)
- **Versões**: React 19, Vite 8, Tailwind 4 (tokens em CSS variables em `apps/web/src/index.css`), React Router 7, supabase-js 2, TypeScript 5.9, pnpm 10, Node 22 (mínimo 20).
- **shadcn/ui**: componentes copiados no padrão shadcn (`apps/web/src/components/ui`, `components.json` pronto para `pnpm dlx shadcn add …`).
- **Fontes** Inter e JetBrains Mono empacotadas via `@fontsource-variable` (sem Google Fonts, sem depender de CDN).
- **Worker**: `node:http` puro na Fase 0 (só `/health`). A escolha de framework HTTP fica para a Fase 2, quando entram os webhooks. Build com `tsup`, que já empacota `packages/core` junto. (Fase 2: Hono.)
- **HTTPS na VPS**: Nginx Proxy Manager que já existe na VPS (decisão da Fase 2; o plano inicial de Caddy/Traefik foi descartado e não existe mais no repositório).
- **Tela de telas sem função ainda**: cada uma mostra uma faixa "Esta tela ganha função na Fase N". Botões de ação ficam desabilitados até a fase deles.
- **Textos que a especificação não dava** (escritos por nós, revisar se quiser): subtítulos de Dashboard, Canais, Produtos, Configurações, Extensão e Planos; estados vazios de Produção, Disparar, Transmissão, Visão Business, Links, Páginas Ponte, Meta Ads, Campanhas, Monitoramento e Avisos.
- **Achado de segurança no schema — corrigido em 06/10/2026 pela migration `0002_fecha_escrita_navegador.sql`** (aplicada no banco pelo Guilherme; o arquivo no repo é cópia fiel). Antes, a policy `dono_update_accounts` deixava qualquer membro alterar qualquer coluna de `accounts` (inclusive `plan_id` e `trial_ends_at`, ou seja, se promover a `owner`), e as policies genéricas `for all` deixavam o navegador escrever em `ai_usage`, `alerts`, `dispatches`, `channel_whatsapp`, `group_member_events` e `meta_ad_spend`. Agora:
  - `accounts`: o navegador só altera `name` e `timezone`; sem insert/delete.
  - `ai_usage`, `dispatches`, `channel_whatsapp`, `group_member_events`, `meta_ad_spend`, `alerts`: só leitura para o navegador (policy `leitura_<tabela>`). Exceção: `alerts.resolved_at` pode ser atualizado (policy `resolver_alerts`).
  - `plans`, `account_members`, `link_clicks`, `group_daily_stats`: sem insert/update/delete pelo navegador.
  - **Regra daqui em diante**: escrita nessas tabelas só pelo worker ou por Edge Function com `service_role`. Nenhuma tela pode escrever nelas direto pelo supabase-js.
  - Conferido no código em 06/10/2026: o painel só escreve em `profiles` (Configurações → Perfil), que continua liberado. Nada a corrigir.

## Fase 1 — Núcleo puro (`packages/core`) com testes
- [x] Tipos (`Offer`, filtros, grupo): `types.ts`, `FiltrosGrupo` em `filtros.ts`. (06/10/2026)
- [x] Filtros: desconto mín./máx., preço, vendas, nota, avaliações, keywords (palavra inteira, sem acento, sem caixa), dedupe — `filtros.ts`, porta de `referencia/n8n/filtrar-produtos.code.js`. (06/10/2026)
- [x] Motor de template: variantes `---`, todas as variáveis, linhas `_line`, `{preco_completo}`, saída WhatsApp e Telegram (HTML com escape), limite de 1024 — `template/motor.ts`, porta de `referencia/n8n/montar-mensagem.code.js`. (06/10/2026)
- [x] Os 7 templates prontos (6 nossos no lugar dos do concorrente + "Padrão IntelligentFlow" do `PADRAO-MARCA.md`) — `template/prontos.ts`. (06/10/2026)

Aceite:
- [x] Vitest cobrindo: "gel" não bloqueia "geladeira"; desconto 85% descartado; preço sem "R$ R$"; título com `<` não quebra HTML do Telegram; `_line` vazia não deixa linha em branco dupla. — `packages/core/test/aceite-fase1.test.ts`, 06/10/2026. Conferido também por mutação: introduzir cada bug de propósito (R$ duplicado, substring no lugar de palavra, sem teto de desconto, sem escape, linha vazia mantida, sorteio sem semente) derruba pelo menos um teste.
- [x] Mesma semente → mesma variante no preview e no envio. — mesmo arquivo, 06/10/2026.

### Registro da Fase 1 (decisões)
- **Desconto é sempre recalculado** pelos preços (`discountPct` da loja é ignorado). Sem preço antigo maior que o atual = sem desconto.
- **Oferta sem preço antigo** (decisão do Guilherme, 06/10/2026): opção do grupo "Aceitar ofertas sem preço antigo" (`dispatch_groups.accept_without_original_price`, migration `0003`, padrão `false`; no core, `FiltrosGrupo.aceitarSemPrecoAntigo`). Desligada: descarta a oferta sem âncora, com ou sem desconto mínimo e mesmo em "Sem filtros". Ligada: a oferta passa pelo filtro de desconto (os outros filtros continuam) e o post sai com "Por R$ X", sem DE e sem % — no Padrão, a linha vira `🔥 POR R$ X` (`{preco_de_por}`). Pensado para a Shopee, que quase nunca informa preço original.
- **Anti-desconto-falso (> máximo, padrão 80%) vale mesmo com "Sem filtros"**. "Sem filtros" desliga o resto (desconto mínimo, preço, vendas, nota, avaliações, keywords).
- **Nota, avaliações e vendas só filtram quando a loja informa** (porta da exceção Amazon do n8n, generalizada). O n8n usava `sales` como substituto de avaliações; isso não foi portado (são dados diferentes).
- **Keywords obrigatórias** = pelo menos uma (OU). Não valem para Amazon, Mercado Livre e lojas com categoria selecionada no grupo (`marketplacesComCategoria`).
- **Variáveis novas [nosso]**: `{preco_de_por}` (linha de preço do Padrão: `DE R$ X | POR R$ Y` ou `POR R$ Y`), `{headline}` (validada pelas regras do PADRAO-MARCA.md §4; inválida vira "ACHADO DO DIA") e `{bloco_cupom}` (sempre presente: cupom ou "Aplique os cupons da loja antes de fechar o pedido"). Sem elas o "Padrão IntelligentFlow" não tem como ser montado.
- **Padrão IntelligentFlow mostra "DE R$ 279,90 | POR R$ 149,90"** — aceito pelo Guilherme em 06/10/2026. O n8n mostrava sem "R$".
- **PADRAO-MARCA.md corrigido em 06/10/2026**: o §2.2 falava em "omitir a linha 💰" e "💥 Por R$ X", que não existiam no template do §2. Agora o §2 e o §2.2 descrevem a linha de preço com as duas variantes acima.
- **Não portado do n8n** (é da conta do Guilherme, não multiusuário, ou é do worker): links fixos de cupom da Shopee/Amazon com a tag dele, cupom manual da planilha, encurtador de link (Bitly/is.gd), dados do card de imagem (Fase 5) e o corte de 10 por execução (vira o `limite` opcional de `aplicarFiltros`).
- **Linha extra do AliExpress** do padrão ("🪙 Use suas moedas…") entra por `{texto_extra}`; `TEXTO_EXTRA_PADRAO` traz a frase para a Fase 3 pré-preencher o campo do grupo.
- **Marcação**: o template é escrito na marcação do WhatsApp; no Telegram vira HTML. Dado da loja nunca vira marcação: no Telegram é escapado e protegido; no WhatsApp (que não tem escape) `*` e `~` do título viram `∗` e `∼`. Links nunca são alterados.
- **Limite de 1024 do Telegram** é contado como o Telegram conta: texto visível, sem as tags, em UTF-16 (emoji conta 2). O n8n contava o HTML cru, o que cortava título sem necessidade.
- **Semente do sorteio**: FNV-1a + mulberry32 sobre uma string (o id do item da fila). Preview e envio usam o mesmo id.

## Fase 2 — Canais

### Parte A — Telegram + worker em produção (código pronto em 06/10/2026, validado em produção em 07/10/2026)
- [x] Worker com Hono: `GET /health` público; rotas do painel autenticadas pelo JWT do Supabase com middleware único de conta (`apps/worker/src/conta.ts`). (06/10/2026)
- [x] Decisão "painel chama o worker direto" registrada em `02-ARQUITETURA.md` (substitui Painel → Edge Function → worker). CORS só para o Netlify e o localhost:5173; CSP do Netlify libera o worker. (06/10/2026)
- [x] Criptografia AES-256-GCM com `CREDENTIALS_KEY` (`apps/worker/src/cripto.ts`). (06/10/2026)
- [x] Telegram: conectar token (getMe → setWebhook com `secret_token` por conta e `allowed_updates: ["my_chat_member"]` → token cifrado), webhook `/tg/{account_id}` validando o header do segredo, descoberta por `my_chat_member`, adicionar por @canal/chat_id (getChat + getChatMember), envio com `migrate_to_chat_id` e 403, mensagem de teste (Padrão, 1 a cada 10 s por conta), desconectar. (06/10/2026)
- [x] Tela Canais > Telegram e card do Dashboard com status e @ do bot. (06/10/2026)
- [x] Migration `0004_security_advisor.sql` + teste SQL `supabase/tests/02_testes_rls.sql`. (06/10/2026) — **falta aplicar no Supabase** (Guilherme).
- [x] `deploy/vps/docker-compose.yml` para o Nginx Proxy Manager (`if-worker`, rede `npm_default`, sem portas, 512 MB, healthcheck) e `docs/DEPLOY-VPS.md`. (06/10/2026) — no ar na VPS (informado pelo Guilherme em 07/10/2026).

### Parte B — WhatsApp (código pronto em 07/10/2026; falta o número de teste)
- [x] Evolution API **v2.3.7** fixada (tag + digest) no `deploy/vps/docker-compose.yml` com Postgres e Redis próprios, só na rede `if_internal`, sem porta, sem domínio, Manager desligado; `if-worker` nas redes `npm_default` e `if_internal`; limites 768m/384m/128m, healthchecks, volumes nomeados; gravação de mensagens/contatos/chats desligada; webhook global, filas, websocket, S3 e bots desligados. (07/10/2026)
- [x] Migration `0005_whatsapp.sql` (foto, data da conexão, segredo do webhook cifrado, navegador sem acesso ao segredo, linha de `channel_whatsapp` para as contas existentes) + `02_testes_rls.sql` atualizado. (07/10/2026) — **falta aplicar no Supabase** (Guilherme).
- [x] Worker: instância criada sob demanda no primeiro Conectar ("já existe" = sucesso), webhook `/wa/webhook/{conta}` só com `CONNECTION_UPDATE`/`QRCODE_UPDATED` autenticado por header com segredo por conta cifrado, status/número/nome/foto em `channel_whatsapp`, QR Code, código por número (DDI 55), Desconectar, Recriar, Atualizar grupos (sem participantes; sumiu → inativo), convite (consultar → confirmar → entrar, 1 a cada 60 s), mensagem de teste (10 s compartilhado com o Telegram). (07/10/2026)
- [x] Tela Canais > WhatsApp (aviso de chip dedicado, abas QR Code e Código por número, renovação automática do QR que para ao conectar ou sair da tela, Recriar com confirmação, Desconectar, grupos, convite com aviso de ban, teste) e card do Dashboard com CONECTADO/DESCONECTADO + número. (07/10/2026)
- [ ] Subir a Evolution na VPS — **pendente** (Guilherme; passo a passo em `docs/DEPLOY-VPS.md`, seção 10).

Aceite:
- [ ] Conectou o número de disparo pelo QR e os grupos aparecem. — **pendente**: depende do número de teste (chega em alguns dias). Código e testes simulados prontos em 07/10/2026; nada disso foi feito com WhatsApp real.
- [x] Bot conectado e o grupo "Ofertas e Promoções BR" aparece sozinho. — validado em produção pelo Guilherme em 07/10/2026: bot conectado e o grupo apareceu sozinho pelo `my_chat_member`.
- [ ] Mensagem de teste enviada para 1 grupo WA e 1 grupo TG pela tela. — **TG validado em produção** pelo Guilherme em 07/10/2026 (mensagem de teste enviada pela tela). WA **pendente** (depende do número de teste; rota e tela prontas em 07/10/2026).
- [x] Worker responde `GET /health` via HTTPS na VPS (pendência da Fase 0). — validado em produção pelo Guilherme em 07/10/2026.

Validado em produção em 07/10/2026 (informado pelo Guilherme): `/health` respondendo pelo HTTPS; bot conectado; grupo "Ofertas e Promoções BR" apareceu sozinho pelo `my_chat_member`; mensagem de teste TG enviada pela tela. Chave do navegador: a `VITE_SUPABASE_ANON_KEY` do Netlify agora guarda a chave publishable (`sb_publishable_...`); o painel aceita `VITE_SUPABASE_PUBLISHABLE_KEY` com fallback para o nome antigo (nada a trocar no Netlify).

O que foi verificado de verdade em 06/10/2026 (sem Telegram nem Supabase reais):
- 87 testes Vitest no worker: middleware de conta (sem token, token inválido, usuário sem conta), isolamento A × B em todas as rotas e em cada função de `src/db.ts` com um banco em memória **sem RLS** (como a service_role), criptografia (ida e volta, chave errada, outra conta, byte alterado), parser do `my_chat_member` (adicionado, promovido, removido, rebaixado, canal sem permissão), segredo do webhook (sem header, errado, de outra conta), `migrate_to_chat_id`, 403, limite do teste, CORS. Conferido por mutação: tirar o filtro de `account_id` de qualquer função de `db.ts`, aceitar qualquer segredo, desligar a migração ou o limite derruba pelo menos um teste.
- Migrations 0001–0004 aplicadas num Postgres 16 local que imita o Supabase (`supabase/tests/01_simula_supabase_local.sql`) e `02_testes_rls.sql` passando. O teste falha sem a 0004 e falha se `marketplace_status` perder o filtro. O gatilho de cadastro continua disparando depois do revoke. A 0004 roda sem erro com e sem `rls_auto_enable()` e pode rodar duas vezes.
- Imagem Docker construída e contêiner `if-worker` `healthy` na rede `npm_default`, sem porta no host, limite de 512 MB.
- Tela Canais em Chromium (Playwright, 1366 px e 390 px, Supabase e worker simulados): conectar, lista de destinos, teste ok, teste bloqueado pelo limite, erro ao adicionar, desconectar; Dashboard mostra `CONECTADO @bot`; tela de login deslogado abre; o painel nunca manda `account_id`.

O que foi verificado de verdade em 07/10/2026 na parte B (sem número de WhatsApp):
- 157 testes Vitest no worker (70 novos): parser do webhook (QRCODE_UPDATED com e sem código, limite de QR, CONNECTION_UPDATE open/connecting/close/refused, evento de instância de outra conta recusado, imagem que não é PNG recusada), segredo errado / sem header / de outra conta / copiado da linha de outra conta → 401, instância de outra conta → 403, mapeamento de status, isolamento A × B em **todas** as rotas `/wa` (inclusive com `instanceName`/`account_id` injetados no corpo), limite de convite (60 s) e de teste (10 s, compartilhado com o Telegram), "já existe" como sucesso, corrida "em uso" depois do delete, Evolution não configurada (503, Telegram segue). A Evolution dos testes é falsa, no nível HTTP, imitando os códigos e corpos do código-fonte da 2.3.7. Conferido por mutação: aceitar qualquer segredo, não conferir a instância, tirar o limite de convite, separar o limite de teste, buscar com participantes, não inativar grupo sumido, tirar o filtro de conta e pôr `MESSAGES_UPSERT` derrubam pelo menos um teste cada.
- **Contra a imagem real `evoapicloud/evolution-api:v2.3.7`** (Docker local, com o compose de produção): Evolution, Postgres e Redis `healthy`, porta só exposta na rede interna; o cliente do worker criou, recriou ("já existe"), consultou estado, configurou webhook, fez logout (400 "not connected"), apagou e recebeu 404 "does not exist" exatamente como o código espera; o webhook chegou em `http://if-worker:3000/wa/webhook/<conta>` com o header `x-if-webhook-secret`, `event: "connection.update"`, `instance` certo e `apikey: null`. O worker rodou nas duas redes e alcançou `http://evolution:8080`. Isso achou dois problemas que os testes simulados não pegavam (CORS e loop de `connecting`), já corrigidos. **Não foi possível gerar QR**: os contêineres deste ambiente não têm saída para a internet (web.whatsapp.com inalcançável).
- Migrations 0001–0005 num Postgres 16 local + `02_testes_rls.sql` passando; o teste falha sem a 0005 (navegador lendo o segredo); a 0005 roda duas vezes.
- Tela Canais > WhatsApp no Chromium (1366 px e 390 px, Supabase e worker simulados, build só com `VITE_SUPABASE_ANON_KEY` = `sb_publishable_...`): QR → conectado → atualizar grupos → teste → convite (consulta, confirmação, limite) → Dashboard com número; sem erro de JS, sem rolagem horizontal; o painel nunca manda `account_id` nem instância.

### Registro da Fase 2 (decisões)
- **Framework do worker: Hono** (`hono` + `@hono/node-server`). Leve, testável com `app.request()` sem abrir porta. O tsup empacota tudo num arquivo; a imagem não tem `node_modules`.
- **Painel → worker direto** com o JWT do Supabase (ver `02-ARQUITETURA.md`). `WORKER_TOKEN` e as Edge Functions planejadas (`save-credential`, `whatsapp-*`) saem do plano.
- **HTTPS pelo Nginx Proxy Manager** já existente na VPS; o Caddy saiu do repositório.
- **Segredo do webhook guardado só como SHA-256** em `channel_telegram.webhook_secret` (quem lê o banco não consegue forjar updates). Comparação em tempo constante.
- **Contexto da conta como AAD na cifragem**: token copiado para a linha de outra conta não decifra.
- **Mesmo bot em duas contas é recusado** (409): o `setWebhook` de uma roubaria as atualizações da outra.
- **Bot adicionado como membro comum não vira destino sozinho** (a regra pedida é "virou admin"). Pelo "Adicionar por @" ele entra se o grupo deixa membros enviarem (fica marcado "Membro").
- **Mensagem de teste é só texto** (sem foto), para não depender de imagem de terceiros; o envio com foto e legenda está pronto e testado para a Fase 3.
- **Limite do teste em memória do worker** (1 a cada 10 s por conta). Reiniciar o worker zera o limite; aceitável com um worker só.
- **Desconectar mantém os destinos** (histórico, e para reconectar o mesmo bot sem readicionar).
- **Conta do usuário**: com mais de uma conta (ainda não existe), vale a de menor `account_id`, no worker e no painel.
- **Migration 0004**: `security_barrier` na view `marketplace_status` (além do comentário pedido), para um filtro do usuário não rodar antes do `is_member`.
- **Chave do navegador (07/10/2026)**: o painel lê `VITE_SUPABASE_PUBLISHABLE_KEY` e, se vazia, `VITE_SUPABASE_ANON_KEY` (onde a publishable está hoje no Netlify). Nada a trocar no Netlify.
- **Evolution v2.3.7 fixa** (tag + digest), escolhida em 07/10/2026 como última estável; detalhes, rotas com links e divergências doc × código em `02-ARQUITETURA.md` (seção WhatsApp).
- **`channel_whatsapp` não era criada no cadastro** (o gatilho grava o nome só em `accounts.whatsapp_instance`): a 0005 cria para as contas existentes e o worker cria sob demanda. O gatilho não foi alterado (menos risco no cadastro em produção).
- **Segredo do webhook WA cifrado, não hash** (diferente do Telegram): o worker precisa reenviar o mesmo segredo à Evolution quando a instância já existe.
- **Webhook WA por header** (`x-if-webhook-secret`): a 2.3.7 manda `webhook.headers` em todo evento (confirmado com a imagem real), então o segredo não vai no path.
- **`CORS_ORIGIN=*` na Evolution** (obrigatório: com lista, ela recusa chamadas sem `Origin`). A proteção é a rede interna + a chave.
- **`groupsIgnore: false`** na instância, para não ignorar os pedidos de reenvio vindos dos grupos.
- **Rede `if_internal` é bridge comum** (criada pela stack, não `external`), não `internal: true`: com `internal: true` a Evolution ficaria sem saída para o WhatsApp. Ninguém entra de fora porque nada publica porta.
- **Sessão do WhatsApp no Postgres da Evolution, Redis só cache** (no Redis a sessão teria TTL).
- **QR em memória do worker por 60 s** e painel consultando a cada 3 s (o worker é um só). Reiniciar o worker no meio da conexão: o `/wa/estado` busca o QR atual na Evolution.
- **Limite do convite (60 s) e do teste (10 s) em memória**, como na parte A. O do teste é um só para Telegram e WhatsApp.
- **Código por número com a instância já gerando QR**: apaga e recria com `number` (a Evolution só pede o código ao iniciar a sessão).
- **Sem `EVOLUTION_API_KEY` o worker sobe igual** (só sem WhatsApp), para o deploy do WhatsApp não derrubar o Telegram.

## Fase 3 — Primeira loja ponta a ponta: AliExpress + Shopee (APIs oficiais)

Dividida em duas sessões (decisão do Guilherme, 07/10/2026). Credenciais vão **painel → worker direto** (JWT + middleware de conta, igual à 2A), **sem Edge Function** (`save-credential` e `WORKER_TOKEN` saíram do plano na Fase 2). Detalhes em `02-ARQUITETURA.md`, "Credenciais de marketplace".

### Parte A — Marketplaces, credenciais e adaptadores (código pronto em 07/10/2026; nada é enviado para grupo)
- [x] Rotas do worker: `POST /credentials/:marketplace` (testa e só grava cifrado se passar; falha não troca nem apaga o anterior), `POST /credentials/:marketplace/retest`, `DELETE /credentials/:marketplace`, `POST /marketplaces/:marketplace/preview` (Testar busca, sem filtro e sem gravar). Limite de 1 teste a cada 10 s por conta e loja. CORS libera `DELETE`. (07/10/2026)
- [x] Logger que redige secret, app_secret, cookie, token, sign e afins (`apps/worker/src/log.ts`). (07/10/2026)
- [x] Adaptador AliExpress portado do n8n (product.query, link.generate quando falta `promotion_link`, erros mapeados em português, método numa constante para trocar por hotproduct.query). (07/10/2026)
- [x] Adaptador Shopee (GraphQL productOfferV2, assinatura do payload enviado, sem preço antigo/cupom, só palavra-chave). (07/10/2026)
- [x] Timeout de 15 s e 1 nova tentativa só em rede/5xx. (07/10/2026)
- [x] Tela Marketplaces: 9 cards com status e contador, modal de cada loja (selo AES-256-GCM, Abrir plataforma, campos da especificação, "Onde encontrar…" em texto, Testar e Salvar só em AliExpress/Shopee; as outras com "Disponível na Fase N"), segredo em password nunca pré-preenchido ("•••• salvo em {data}"), Testar de novo, Desconectar, Testar busca. (07/10/2026)
- [x] Dashboard: mini-card "Marketplaces config." x / limite do plano (owner = ∞) — já existia desde a Fase 0, conta os conectados da view. (07/10/2026)
- [ ] Conferir com as credenciais reais (Guilherme): Testar e Salvar nas duas lojas e Testar busca com a tag no link. **Pendente.**

### Correções da 3A (achadas pelo Guilherme testando em produção em 07/10/2026) — código pronto em 07/10/2026
- [x] **1. AliExpress, link longo**: o `promotion_link` do `product.query` vem com ~750 caracteres. A busca não gera mais link; `linksCurtos` chama `link.generate` em lote (20 URLs) **só para quem vai entrar na fila**; sem link ≤ 100 caracteres a oferta não entra ("link longo" nos descartes). O "Testar busca" mostra o link curto e o tamanho. Teste: nenhuma mensagem renderizada tem URL com mais de 100 caracteres (`core/test/fila.test.ts`, `worker/test/busca.test.ts`, `worker/test/envioFila.test.ts`). **Sem confirmar**: qual `promotion_link_type` devolve o formato curto (os SDKs só dizem 0 = "normal link, standard commission" e 2 = "hot link, hot product commission"). Usamos 0 (`TIPO_LINK_ALIEXPRESS`); se o "Testar busca" mostrar "Link LONGO", trocar para `'2'`.
- [x] **2. AliExpress, imposto**: `{imposto_line}` no core (`\n🧾 + impostos de importação no checkout` só com `marketplace = aliexpress`), nos 7 templates prontos logo abaixo da linha de preço. Não estima valor.
- [x] **3. Shopee, desconto**: sem preço original, o filtro usa o `priceDiscountRate` da loja (valor entre 0 e 1 vira ×100) e a origem `informado_loja` fica registrada na fila (`discount_source`) e aparece na tela; sem desconto nenhum a oferta é descartada ("sem desconto informado") a menos que o grupo ligue **"Aceitar ofertas sem desconto informado"** (`accept_without_discount`, migration 0006, substitui o "sem preço antigo"). O post da Shopee nunca mostra "De R$" nem o %.
- [x] **4. Shopee, ordenação**: busca por palavra-chave com `sortType: 2` (mais vendidos), **sem `listType`**, até 3 páginas. Referência: SDK npm `n8n-nodes-shopee-affiliate` 0.0.6 (`sortType` 1 Relevance, 2 Items Sold, 3 Price Desc, 4 Price Asc, 5 Commission Desc; `listType 0` é "Recommendation product list, **not available to sort**", o que explica a ordem por comissão ser ignorada). **Sem confirmar** na documentação oficial (exige login, proxy bloqueia a Shopee). Reserva: se a 1ª página voltar vazia, tenta a consulta da 3A uma vez. O "Testar e Salvar" continua na consulta validada em produção.
- [x] **5. AliExpress, ordenação**: **o `sort=LAST_VOLUME_DESC` já era o da 3A** (valor do tipo `AE_Sort_Filter` do SDK `ae_sdk` 0.6.0). Não há ordenação melhor para trocar: organizador de cabo primeiro em "fone" é a ordem por vendas. O que resolve é exigir a palavra no título (keyword obrigatória do grupo; sai como "Título sem a palavra-chave"). Antes/depois com a fixture sintética não prova a ordem real: conferir no "Testar busca" e no resumo de descartes.
- [x] **6. Padrões do grupo novo**: com Shopee ou AliExpress, Vendas mínimas = 20 e Nota mínima 4.0 já preenchidas (editáveis; não sobrescrevem o que o usuário digitou); placeholder das keywords bloqueadas "organizador, capa, cabo, suporte, película".

### Parte B — Grupos, Produtos, fila e envio (código pronto em 07/10/2026; WhatsApp só com Evolution falsa)
- [x] **Migration `0006_grupos_fila_historico.sql`** (renomeia `accept_without_original_price`, colunas novas, índices e escrita só pelo worker em grupos/fila) + `02_testes_rls.sql` ampliado (passa com a 0006, falha sem ela). — **falta aplicar no Supabase** (Guilherme).
- [x] **Tela Grupos**: lista em cards (lojas em chips, modo, destinos WA/TG, enviados hoje / máx. dia, switch, editar / duplicar / excluir com confirmação), estado vazio, painel lateral com as 11 seções na ordem da especificação, modal "Guia dos Filtros de Ofertas" (4.1), preview WA | TG com cada variante usando a mesma função do envio, 7 templates prontos, chips que inserem a variável no cursor, contador e aviso acima de 1024, Imagem (Card = "Fase 5"), IA ("Fase 8"), destinos WA (Atualizar e Adicionar por convite, rotas da 2B) e TG, modo Automático salvável com o aviso da Fase 4. Blocos do Mercado Livre e da Amazon implementados e ocultos (lojas ainda não selecionáveis); Shopee só por palavra-chave (select oculto, texto explica).
- [x] **Rotas do worker** `/groups*` com validação no servidor (nome, ≥ 1 loja conectada, ≥ 1 destino ativo da própria conta, template não vazio, limites).
- [x] **Tela Produtos**: busca manual (grupo, marketplace, 10/20/50, filtros rápidos) → `POST /search` (resposta com vieram / entraram / descartados por motivo); fila com cards, abas Todos / Pendentes / Enviados / Falhas, item completo, Enviar agora, Editar texto (preview igual ao envio), Remover, Limpar enviados e Excluir todos com confirmação; atualiza sozinha enquanto há item `enviando`.
- [x] **Enviar agora** (`POST /queue/:id/send`, 202, segundo plano): Telegram (foto + legenda, > 1024 em dois, upload se a URL da imagem for recusada, só texto como último recurso), WhatsApp (`sendMedia`, 8–20 s entre grupos), um dispatch por destino, `enviado` se ao menos um recebeu, aviso do máx./dia sem bloquear, um envio por vez por conta, recuperação de `enviando` preso (> 10 min) ao subir o worker.
- [x] **Histórico** (`POST /history`): tabela com data/hora, produto, loja, grupo, destino, canal, status + motivo e link; filtros por período, loja, grupo e status; paginação no servidor; estado vazio.
- [ ] Conferir em produção (Guilherme): migration, deploy, "Testar busca" (link curto e vendas), criar grupo, buscar, enviar 1 para o Telegram, Histórico. **Pendente.**

Aceite:
- [ ] Credencial salva aparece como "Conectado"; credencial errada mostra o erro exato e não salva. — **código e testes simulados prontos em 07/10/2026** (`test/rotasMarketplaces.test.ts`, lojas falsas que conferem a assinatura); falta conferir com as credenciais reais.
- [ ] Busca manual traz produtos reais filtrados pelo grupo. — **código e testes simulados prontos em 07/10/2026** (adaptadores falsos que imitam as respostas; nenhuma chamada real às lojas); falta conferir em produção.
- [ ] Um produto real sai no grupo do Telegram e do WhatsApp com link de afiliado que funciona (clicar e conferir a tag). — **código pronto em 07/10/2026**; Telegram: falta conferir em produção; WhatsApp: testado só com a Evolution falsa (ainda depende do número da Fase 2).

O que foi verificado de verdade em 07/10/2026 (parte A, **sem chamada real às lojas**: o proxy desta sessão bloqueia `api-sg.aliexpress.com`, `openservice.aliexpress.com` e `open-api.affiliate.shopee.com.br`):
- 237 testes no worker (80 novos) e 120 no core. Assinatura AliExpress: o teste **roda o Code node do n8n** (`referencia/n8n/gerar-assinatura-aliexpress.code.js`) com as mesmas entradas e compara a URL byte a byte; mais um vetor HMAC calculado com `openssl`. Assinatura Shopee: vetor calculado com `openssl`. URL AliExpress sem `session`/`access_token` (montada e realmente chamada). Parsers com fixtures **sintéticas** (`apps/worker/test/fixtures/*.sintetica.json`): centavos certos (`"149.9"`, `"0.99"`, `"1234.5"`), USD nunca usado, desconto calculado no AliExpress (46%, não os 50% da loja), Shopee sem preço antigo → "Por *R$ 149,90*", sem "R$ R$" no Padrão, oferta sem imagem e sem link descartadas, link.generate e descarte quando ele falha, retry em rede/5xx e não em 4xx, timeout. Rotas: teste falhando não grava (e não apaga o anterior), teste ok grava cifrado, resposta e console sem segredo, isolamento A × B (testar, ler, herdar campo em branco, apagar, buscar, segredo copiado), limite de 10 s, lojas de outras fases. Conferido por mutação: tirar o filtro de conta da leitura ou do delete, gravar com teste falho, usar o preço em USD, logar os campos crus derrubam pelo menos um teste.
- Tela Marketplaces no Chromium (Playwright, 1366 px e 390 px, Supabase e worker simulados): erro exato no modal, sucesso, placeholder "•••• salvo em 07/10/2026" com o campo vazio, contador atualiza, Amazon/Temu com botão desabilitado e fase, Testar de novo, Testar busca com "(informado pela loja)" e link, Desconectar; sem erro de JS e sem rolagem horizontal.

O que foi verificado de verdade em 07/10/2026 (parte B e correções, **sem chamada real a loja, Telegram ou WhatsApp**; o proxy desta sessão bloqueia AliExpress e Shopee):
- 157 testes no core (37 novos) e 430 no worker (193 novos). Cobrem: preview == texto enviado para a mesma semente (7 templates × 2 canais × 40 sementes, incluindo `custom_text`); dedupe por grupo e por `dedupe_days` (6 dias repete, 8 dias volta; vale também depois de "Limpar enviados"; não enxerga a conta B); contagem de descartes por motivo; status final do item (todos ok / parcial / todos falharam); recuperação do `enviando` preso (global, só > 10 min); Telegram com legenda > 1024; fallback de imagem por upload (e para só texto, e que erro que não é de imagem não baixa nada); WhatsApp desconectado não trava o Telegram; intervalo 8–20 s entre grupos de WhatsApp; um envio por vez por conta (inclusive dois pedidos ao mesmo tempo); aviso do máx./dia; nenhuma mensagem com URL > 100 caracteres; link curto só dos que entram, em lote; paginação (até 3 páginas); filtros rápidos; Shopee com desconto informado (fração 0,48 → 48%) sem "De R$"; `{imposto_line}` nos 7 templates; guarda contra endereço interno no download de imagem; upload multipart; `sendMedia` conferido contra o código da 2.3.7. **Isolamento conta A × B** em grupo, busca, fila, envio e histórico (rotas e cada função de `dbFila.ts`/`dbGrupos.ts` com banco em memória **sem RLS**, como a service_role): B não lê, não edita, não envia, não duplica, não exclui nem prende o destino da A; o envio da A só usa o bot e a instância da A.
- **Por mutação**: tirar o filtro de conta (`itemDaConta`, `grupoDaConta`, `destinosDoGrupo`, `destinosAtivosIds`, histórico e o nome do grupo no histórico), dedupe sem filtro de grupo, aceitar link longo, ignorar WhatsApp desconectado, status final sempre `falhou`, apagar item `enviando`, baixar imagem em qualquer erro, tirar a trava de um envio por vez, recuperar `enviando` recente, ignorar `custom_text` e paginar sempre a página 1 derrubam pelo menos um teste. (Duas mutações sobreviveram na primeira rodada e ganharam teste: o filtro de conta de `itemDaConta`, que o 404 do grupo mascarava, e a trava em memória do envio, que o `enviando` no banco mascarava.)
- Migrations 0001–0006 num Postgres 16 local + `02_testes_rls.sql` passando; falha sem a 0006; a 0006 roda duas vezes.
- **Painel no Chromium (Playwright, 1366 px e 390 px)** conversando com o **worker real** (rotas e banco falsos dos testes) e um Supabase simulado sobre o mesmo banco: 180 verificações, sem erro de JS e sem rolagem horizontal. Grupos (estado vazio, Guia, 11 seções na ordem, só Shopee/AliExpress habilitadas, vendas trancadas e depois 20/4.0, placeholders, aviso da Fase 4, "Sem filtros" recolhe, 7 modelos, 3 variantes no preview, imposto só na AliExpress, "Por R$" na Shopee, chip no cursor, aviso acima de 1024, Card "Fase 5", IA "Fase 8", validação sem nome e sem destino, criar / editar / duplicar / pausar / excluir com confirmação), Produtos (busca com resumo por motivo, link longo contado, nenhum item com link > 100, "informado pela loja", editar texto com preview, **Enviar agora** passando por "Enviando…" e "Enviado" sozinho, um dispatch por destino, Telegram recebeu o texto editado, `sendMedia` chamado, Limpar enviados) e Histórico (25 por página no servidor, colunas, filtros de status / loja / grupo / período, vazio).

### Registro da Fase 3 (decisões)
- **Credencial painel → worker direto** (sem Edge Function), rotas acima. Lojas sem adaptador respondem "disponível na Fase N".
- **Campo secreto em branco mantém o salvo**: dá para trocar só o Tracking ID sem redigitar o App Secret. O teste roda com a combinação final.
- **Falha no Testar e Salvar com credencial já salva não muda o status** (a salva continua sendo a que está lá); grava só `last_error`/`last_test_ok=false`. No **Testar de novo**, recusa da loja vira ERRO; falha temporária (rede, limite) não.
- **Desconectar apaga a linha** (não deixa segredo para trás).
- **App Key (AliExpress) e AppID (Shopee) vão cifrados** junto com o secret; `public_fields` só tem `tracking_id`.
- **"Testar busca" tem limite próprio** (10 s por conta e loja), separado do teste de credencial, para dar para buscar logo depois de salvar.
- **Shopee: desconto da loja só para filtro** — resolvido na 3B (correção 3): sem preço original o filtro usa o % da loja e registra a origem; nunca vira "De R$".
- **Shopee: sem categorias** até confirmar a origem dos ids com chamada real; a tela de Grupos (3B) não oferece "Categoria da Shopee" (select oculto, com texto).
- **AliExpress: product.query** até o hotproduct.query (Advanced API) ser aprovado; troca numa constante.
- **Fixtures sintéticas** (marcadas no nome e no campo `_sintetica`). Gravar respostas reais (com app key/secret/tracking trocados) quando houver acesso.
- **Limite do plano não é aplicado ao salvar** credencial (Fase 10).
- **3B — Quem escreve (07/10/2026)**: grupos, fila e `dispatches` só pelo worker (migration 0006 revoga a escrita do navegador); leitura direto do Supabase. O Histórico é rota do worker (`POST /history`) para a paginação e o isolamento serem do servidor.
- **3B — Dedupe por grupo**: `queue_items` (qualquer status) + `dispatches` `enviado` do mesmo grupo dentro de `dedupe_days`. `dispatches` ganhou `external_id` para o dedupe continuar valendo depois de "Limpar enviados".
- **3B — Busca**: palavra-chave obrigatória do grupo é a palavra de busca da Shopee e da AliExpress (sem ela, a loja volta com erro explicando); até 3 páginas por palavra e 6 chamadas por loja; em "Todos" a quantidade se divide entre as lojas; filtros rápidos só apertam; "Sem filtro" = só as regras do grupo (interpretação nossa da especificação).
- **3B — Adaptadores devolvem oferta sem imagem/sem link** (não descartam mais): o pipeline descarta e **conta** "sem imagem" e "sem link" (a especificação pede esses números). O "Testar busca" continua escondendo as sem imagem.
- **3B — `custom_text` é um template** (aceita variáveis e `---`), não texto final: o preview e o envio o renderizam pela mesma função.
- **3B — Telegram primeiro, WhatsApp depois**; o intervalo de 8–20 s é só entre grupos de WhatsApp.
- **3B — Dashboard**: "Enviados hoje" e "Esta semana" contam `dispatches` (um por destino), enquanto Produtos conta itens da fila. Com 2 destinos o Dashboard mostra o dobro. **"Enviados hoje" corrigido na 4A** (conta itens); o resto do Dashboard é 4B.
- **3B — Plano**: o limite de grupos do plano não é aplicado (Fase 10), como o de marketplaces.
- **3B — Sem pg-boss**: o processamento do "Enviar agora" é uma promessa no processo do worker (um por conta). Reiniciar o worker no meio deixa o item `enviando` até a recuperação (10 min).


## Fase 4 — Automações e agendador

Dividida em duas sessões (decisão do Guilherme, 07/10/2026). **Parte A**: correções do backlog + agendador + rodadas + modo geral + anti-ban + tela Automações. **Parte B**: Dashboard com números reais (gráfico de 7 dias, "Esta semana", Falhas) e Avisos completos (todas as regras e a tela).

Decisões do dono (registradas em `02-ARQUITETURA.md`, "Decisões do dono para a Fase 4"): **n8n desligado no deploy desta fase** (o painel é a única fonte de posts no "Ofertas e Promoções BR"); envio em **RODADAS** (intervalo 15 min–5h, mínimo 15; janela BRT; itens por rodada por canal; intervalo aleatório entre posts TG 60–180 s / WA 120–300 s); padrões 3h, 08:00–22:00, TG 10 / WA 3; várias automações ao mesmo tempo → **tetos e dedupe por destino**; tetos TG 15/h e 60/dia, WA 6/h e 25/dia, instância WA 20/h. **WhatsApp ainda sem número**: tudo de WhatsApp foi feito e testado com a Evolution falsa; "Enviar no WhatsApp" vem desligado e a automação funciona só com o Telegram.

### Parte A — código pronto em 07/10/2026 (sem chamada real a loja, Telegram ou WhatsApp)

Correções do backlog (achadas em produção em 07/10/2026), cada uma com teste:
- [x] **a)** Keyword obrigatória/bloqueada aceita plural simples por palavra ("fone" ⇄ "fones", carregador/carregadores, botão/botões, anel/anéis, item/itens…); continua palavra inteira ("gel" não casa "geladeira"). `core/test/backlog-fase4.test.ts`.
- [x] **b)** Teto separado para desconto **informado pela loja**: `dispatch_groups.max_informed_discount_pct`, padrão 70 (campo no grupo). Vale mesmo em "Sem filtros".
- [x] **c)** Desconto informado **nunca** no post: testado nos 7 templates × 2 canais × 30 sementes + `{desconto}`/`{preco_completo}` escritos à mão + linha com preço antigo gravado por engano.
- [x] **d)** Dedupe por **título parecido** (`core/src/similaridade.ts`): mesmo produto em lojas diferentes = repetido; produtos diferentes da mesma categoria (JBL × Lenovo, i12 × i15, 1m × 2m, Mondial × Philco) = não.
- [x] **e)** Migration `0007_automacoes_rodadas.sql` remove o índice duplicado `dispatches_conta_data`.
- [x] **f)** Dashboard "Enviados hoje" conta **itens** distintos (loja + id), não dispatches (vale depois de "Limpar enviados").
- [x] **g)** Shopee: fallback para a ordem por comissão mantido, agora no log (`[shopee] 1ª página vazia…`) e no resumo como "Fallback de ordenação" (não soma nos descartados).
- [x] **h)** Item com **mais de 2 h** na fila é rebuscado antes de enviar (manual e automação): sumiu → pulado; filtros valem de novo sobre o produto atual (preço mudou > 5% e não passa → pulado com o antes/depois); passou → atualiza preço/imagem e o post sai com o preço novo; loja fora do ar → não envia preço velho. **Sem confirmar**: `productdetail.get` (AliExpress) e `productOfferV2(itemId)` (Shopee) vêm dos SDKs públicos.
- [x] **i)** **Dedupe por destino**: id ou título parecido já enviado ao mesmo canal/grupo dentro de `dedupe_days`, venha de qual grupo vier — na busca (motivo "Repetido no destino"), no "Enviar agora" (pula o destino; todos repetidos = item pulado) e na rodada (de novo antes de cada post).
- [x] **j)** `{imposto_line}` fora dos 7 templates prontos e do template de grupo novo; a variável continua funcionando.

Agendador e rodadas:
- [x] pg-boss 12.33.5 no schema `pgboss` (0007 cria o schema sem acesso do navegador; o worker liga RLS nas tabelas dele a cada boot); tick a cada minuto por cron persistente; rodada como tarefa sem nova tentativa. **Testado contra Postgres 16 real**: schema, RLS em todas as tabelas, cron gravado uma vez só depois de reiniciar, rodada entregue, e o cron disparando o tick de verdade. Bundle único (sem `node_modules`) sobe com o pg-boss.
- [x] `next_cycle_at` ancorado no horário programado (atraso não desloca; worker parado roda 1 vez e segue); janela BRT inclusive virando o dia; vencida fora da janela pula.
- [x] Horários do grupo viram os horários das rodadas (intervalo ignorado); nenhuma hora dentro da janela → intervalo (nunca zero); texto "Marcado: o grupo posta nestas horas. Vazio: posta no intervalo da automação." e prévia "Próximas rodadas: …" na tela do grupo e na de Automações. No Mix os horários do grupo não valem.
- [x] Rodada: buscar fresco → filtrar → dedupe grupo/destino → enfileirar → reservar → rebusca → variedade → TG e WA em paralelo, cada um com seus itens por rodada e seu intervalo → dispatches com `automation_id`/`run_id`.
- [x] Uma rodada por automação por vez (índice único parcial); rodada que passa do fim da janela para no ponto (`fim_da_janela`).
- [x] Boot: rodada presa → `interrompida` com motivo; item que já saiu → `enviado`, o resto volta para a fila.
- [x] Máx./dia do grupo respeitado na automação (manual continua só avisando).

Anti-ban:
- [x] Teto por destino por hora e por dia (somando automações e manual), configurável na tela, com "x / teto hoje" por destino; teto por instância do WhatsApp por hora. Conferido no banco **antes de cada post**.
- [x] Pausa automática após 3 falhas seguidas no mesmo destino + aviso crítico.
- [x] WhatsApp desconectado: automação continua só no Telegram (sem dispatch de falha) e o tick abre aviso crítico `wa_desconectado` (resolve quando volta).
- [x] "Pausar todas" no topo da tela: grava no banco e para a rodada em andamento na hora (sinal que acorda a espera + conferência no banco antes de cada post).

Modo geral:
- [x] Grupo sem keywords obrigatórias = "Geral — a loja escolhe os produtos" (selo no form e nos cards).
- [x] Shopee sem keyword, mais vendidos, até 3 páginas. AliExpress: **lista fixa** de 10 palavras amplas em rodízio, uma por rodada, sem repetir a anterior (o `category.get` não foi usado: não deu para confirmar). Troca para `hotproduct.query` = a constante de sempre.
- [x] Variedade: no máximo 2 seguidos da mesma origem, lojas intercaladas (quando não dá para intercalar, não corta posts).

Tela Automações (seção 7, adaptada às rodadas):
- [x] Cards Frescos p/ enviar · Buscados hoje · Último disparo; aviso fixo "Comece com poucos posts por rodada no WhatsApp. Número novo que dispara muito é banido."; botão "Pausar todas as automações".
- [x] Lista (uma por grupo, ou Mix): grupo(s), lojas, intervalo, janela, itens por rodada TG/WA, intervalo entre posts, switch ativo, próxima rodada (+ prévia), última rodada (enviados/descartados, motivo e notas), "Rodar agora", editar, excluir; alerta de Mix × automação da mesma loja no mesmo destino.
- [x] Formulário: grupo ou Mix (grupos + lojas), intervalos 15 min–5h, janela, itens e intervalos por canal, "Enviar no WhatsApp" (desligado por padrão), ativo. Tetos por destino editáveis.

- [ ] **Conferir em produção (Guilherme)**: migration 0007, `DATABASE_URL`, deploy, desligar o n8n, primeira rodada (roteiro em `docs/DEPLOY-VPS.md`, seção 14). **Pendente.**

O que foi verificado de verdade em 07/10/2026 (parte A, **sem chamada real a loja, Telegram ou WhatsApp**; proxy bloqueia AliExpress e Shopee):
- **208 testes no core** (51 novos) e **466 no worker** (36 novos) + 1 de integração com pg-boss num Postgres 16 real (roda com `PG_TESTE_URL`). Cobrem todos os itens pedidos: next_cycle_at com atraso, janela com virada de dia, itens por rodada por canal (4º item só no TG), teto por destino somando duas automações, teto do dia e da instância, dedupe por destino entre grupos (id e título), similaridade de título, plural, desconto informado nunca no texto, rebusca (sumiu / mudou e ainda passa / mudou e não passa / loja fora), pausa após 3 falhas, "Pausar todas" interrompendo a rodada (pela rota e direto no banco), WA desconectado não trava o TG + aviso crítico, rodízio de categorias sem repetir, variedade, fim da janela, máx./dia do grupo, boot, Rodar agora e **isolamento A × B** em todas as rotas `/automations` (ver, editar, ligar, rodar, excluir, usar grupo da A, Pausar todas e tetos da B não afetam a A).
- **Por mutação**: tirar o filtro de conta de `automacaoDaConta`, tirar os tetos, tirar o dedupe na hora do post, tirar a pausa por falhas e tirar a checagem de "Pausar todas" no banco derrubam pelo menos um teste cada (as duas últimas sobreviveram na primeira rodada e ganharam teste próprio).
- Migrations 0001–0007 num Postgres 16 local + `02_testes_rls.sql` (ampliado para a 0007: padrões, intervalo < 15 recusado, trava de rodada, navegador só lê automações/tetos/rodadas, isolamento A × B, schema `pgboss` sem acesso) passando; falha sem a 0007; a 0007 roda duas vezes.
- **Painel no Chromium** (1366 px e 390 px, Supabase e worker simulados): tela Automações (cards, aviso, "x / teto hoje", selo Geral, prévia, conflito, última rodada, Pausar/Retomar chamando o worker, formulário com intervalos 15 min–5h e padrões, WA desligado, grupo com automação fora da lista, validação e erro do worker) e Grupos (selo Geral, teto informado 70, texto e prévia dos horários com as horas marcadas); sem erro de JS e sem rolagem horizontal.

### Registro da Fase 4A (decisões nossas — revisar se quiser)
- **Uma automação por grupo** (`kind = 'grupo'`) ou **Mix**; o tipo "por loja" do esquema antigo ficou sem uso (o grupo já diz as lojas).
- Intervalo entre posts editável, com piso no padrão do dono (TG ≥ 60 s, WA ≥ 120 s).
- Rodada busca **sempre** fresco (até o necessário para a rodada) e completa com a fila pendente mais antiga; itens da busca manual também saem na automação.
- Item reservado pela rodada fica `enviando` até o fim dela; o "Enviar agora" de outro item continua livre.
- "Rodar agora" ignora a janela (é ação explícita), mas respeita tetos e "Pausar todas".
- Dedupe por destino usa o `dedupe_days` do grupo que está enviando.
- Rebusca vale também para o "Enviar agora" (a regra é "antes de enviar").
- Variedade não corta posts quando não há como intercalar.
- Monitor do WhatsApp só avisa contas com automação ligada **e** "Enviar no WhatsApp" ligado (enquanto o número não existe, sem aviso falso).
- `DATABASE_URL` com `?sslmode=no-verify`: o certificado do pooler do Supabase não está na lista do Node; a conexão continua cifrada, mas sem verificar o certificado. Alternativa mais rígida: baixar o CA do Supabase e apontar o `pg` para ele (não feito).

### Fase 4B — robustez do agendador e desempenho do painel (código pronto em 17/10/2026; sem chamada real a loja)
Não acrescenta funcionalidade de produto: conserta o que a operação real de 16/10 expôs.
- [x] **1. Prazo por chamada de marketplace dentro da rodada.** `marketplaces/comTimeout.ts`: busca, link curto, rebusca e link de afiliado têm **35 s** (= 2 tentativas de 15 s do `http.ts` + folga; menos que isso cortaria a nova tentativa que o adaptador faz de propósito). Estourou → `ErroTempoEsgotado` (temporário, não marca a credencial como ERRO), a loja vira "A loja não respondeu a tempo" no resumo da rodada (descartes + nota "Shopee: A Shopee não respondeu a tempo…") e **a rodada segue com as outras lojas**. Esse motivo é aviso, não descarte de produto: não entra no total de descartados. A promessa pendurada não é cancelada (a interface do adaptador não tem sinal), a rodada só deixa de esperar.
- [x] **2. N+1 em `/automations/painel`.** De ~40 consultas em fila para 4 idas e voltas em sequência (automação→grupos→ligações/destinos→uso), as demais em paralelo. Resposta **idêntica** à antiga (conferido comparando o JSON dos dois códigos na mesma cena).
- [x] **3. Progresso parcial.** `fetched`/`queued`/`sent_*`/`discarded`/notas gravados depois da busca e a cada item enviado (gravações em fila, a mais nova vence; falha ao gravar o progresso não derruba a rodada). O fechamento confirma os números finais.
- [x] **4. Prólogo de `executarRodada`.** Sinal de parada, janela e `ctx` agora estão dentro do `try`: exceção depois de `iniciarRodada` fecha a rodada como `erro` e solta o índice único. `segundoPlano` (`segundoPlanoQueRegistra`) sempre registra com `log.erro` o que escapar (manual: Rodar agora / Enviar agora).
- [x] **5. `is_member` fora da API** — migration `0008`. **Desvio do pedido:** o `revoke execute … from authenticated` literal **quebra o RLS** (testado: `permission denied for function is_member` em qualquer leitura do navegador). Em vez disso a função foi movida para o schema `private` (`alter function … set schema` mantém o OID, então as políticas e a view continuam valendo sem recriar nada): some de `/rest/v1/rpc`, que era o que o advisor apontava. `02_testes_rls.sql` ampliado e passando; falha sem a 0008; a 0008 roda duas vezes.
- [ ] **6. TLS do Postgres sem `no-verify` — NÃO implementado (decisão, ver abaixo).**
- [x] **Dashboard real e Avisos**: feitos na Parte B (22/10/2026), abaixo.
- [ ] **Conferir em produção (Guilherme)**: migration 0008, deploy, e o roteiro "Como validar em produção" do PR. **Pendente.**

Decisão sobre o item 6: dá para resolver só com imagem e código (embarcar a CA e ignorar o `sslmode=no-verify` do `.env`), mas **não deu para validar**: o sandbox não resolve o host do pooler do Supabase, então não há como provar o handshake com a CA certa. Se a CA estiver errada ou o pooler usar outra cadeia, o worker não conecta ao banco no deploy manual (queda total, agendador junto) e a alternativa "cair para sem verificação" desfaz o objetivo. Fica para quando houver um jeito de testar de verdade (ex.: um modo diagnóstico que só registra no log se a verificação passaria).

### Parte B — Avisos e Dashboard reais (código e testes em 22/10/2026; telas só com typecheck e build, nada visto no navegador)
Sem migration. Regras de decisão são funções puras em `packages/core/src/avisos.ts`; o worker (`apps/worker/src/automacoes/avisos.ts`) só busca os números por conta e chama `abrirAlerta`/`resolverAlerta`, no mesmo tick do agendador.
- [x] **Tela Avisos**: abertos da conta, crítico → atenção → info e depois os mais novos; selo de nível, mensagem (texto puro), data, botão de ação e **Dispensar** (`resolved_at` direto do navegador); selo "N críticos", cards Marketplaces / Grupos ativos / Regras ativas (= automações com `dispatch_enabled`); estado vazio. Contador de críticos no item "Avisos" do menu (atualiza a cada 1 min e ao dispensar).
- [x] **Regras novas**: `sem_marketplace` (crítico), `sem_grupo_ativo` (info), `rodada_com_erro` (crítico), `fila_vazia` (atenção), `ml_aprovados_parados` (atenção). Um aviso por conta+código; resolvem sozinhas.
- [x] **Dashboard**: pendências para começar + até 3 críticos; gráfico de 7 dias em CSS (sem biblioteca); "Esta semana", "Falhas" e "Enviados hoje" por item; produtos por marketplace (pendente + aprovado).
- **Decisões nossas:**
  - `fila_vazia`: a contagem das 6 h só começa quando a janela da automação abre (às 08:30 o silêncio da noite não conta) e vale por automação ligada; um aviso por conta.
  - `ml_aprovados_parados`: a tabela **não guarda quando o item foi aprovado**, então a idade usada é a da **entrada na fila** (`created_at`). Para não acusar à toa um item velho aprovado agora, só abre se **nenhum envio do ML saiu nas últimas 3 h** e há automação ligada, sem "Pausar todas", dentro da janela, cobrindo o grupo. Para medir de verdade seria preciso uma coluna `approved_at` (migration; não feita).
  - `rodada_com_erro` olha só automações **ligadas**: desligar a automação resolve o aviso. A última rodada "terminada" (não conta `rodando`) decide.
  - `action_href` só vira link se começar com `/` e não for `//host` nem `/\host`.
  - Gráfico e "Esta semana" usam uma data por item (a do primeiro envio); leitura paginada de 1000 em 1000 (limite do PostgREST).
  - As regras rodam a cada tick (1 min), por conta: ~6 consultas + 2 por automação ligada. Para muitas contas, espaçar para a cada 5 min.

### Fase 4B, Parte C — grupo não perde loja, categorias nem destino em silêncio (código e testes em 23/10/2026; telas só com typecheck e build; sem migration)
Origem (produção, 23/10): o dono desconectou o ML sem querer → o grupo não salvava (`validarGrupo` recusava loja desconectada) → desligar o ML no grupo apagou `ml_categories` → num salvamento anterior o grupo ficou só com destino de WhatsApp e a automação tem `send_whatsapp = false` → rodada manual com 0 envios e nenhum aviso.
- [x] **Loja desconectada não sai do grupo.** `validarGrupo` recebe `marketplacesAtuais` (lojas do grupo salvo; na criação, nenhuma): loja desconectada só é erro quando está sendo **adicionada**. Continua exigindo pelo menos **uma** loja conectada. O worker (`PUT`/`POST /groups/:id`) passa as lojas do grupo salvo; o navegador (`FormGrupo.tsx`) também. A tela mostra "Ligado · desconectada" (com o link "conecte em Marketplaces"); a loja continua podendo ser desligada. Rodada: `lojaPronta` devolve nulo e a rodada diz `"<Loja>: desconectada, ficou fora desta rodada."` (o ML com sessão vencida mantém a nota própria); a lógica de reserva/envio não mudou.
- [x] **Categorias não somem ao desligar a loja.** `ml_categories` e `amazon_category` são validados e guardados mesmo com a loja desligada no grupo; só não são usados (`marketplacesComCategoria` já exige a loja ligada). Decisão: valor inválido nesses campos agora é erro também com a loja desligada (antes era ignorado em silêncio).
- [x] **Aviso crítico `sem_destino_efetivo`** (`semDestinoEfetivo` em `packages/core/src/avisos.ts`, avaliado no tick de `avaliarAvisos`): automação ligada (`dispatch_enabled`, sem `paused_at`) em que nenhum grupo dela tem destino efetivo (Telegram ativo, ou WhatsApp ativo **com** `send_whatsapp`). Grupo de automação de grupo; todos os grupos no Mix. Um aviso por conta; resolve sozinho. Decisão: automação sem nenhum grupo não avisa (é outro problema); a mensagem cita o primeiro grupo da primeira automação afetada.
- [x] **Palavras bloqueadas valem para o ML** — só teste (`apps/worker/test/grupoLojaDestino.test.ts`): item do ML coletado com palavra de `keywords_blocked` no título é descartado ("Palavra bloqueada no título"), em grupo sem palavras obrigatórias. Já valia; nenhuma correção foi necessária.
- **Não confirmado:** as telas (typecheck e build apenas) e o comportamento contra o banco real.

Aceite da Fase 4:
- [ ] Rodou 48 h seguidas sem intervenção, respeitando janela, tetos e máx./dia. — **pendente** (produção).
- [ ] Nenhum produto repetido no mesmo destino dentro de `dedupe_days` (inclusive vindo de grupos diferentes). — código e testes prontos em 07/10/2026; falta produção.
- [ ] Desligar o WhatsApp gera aviso crítico em até 5 min. — código e teste com Evolution falsa prontos em 07/10/2026; falta o número de WhatsApp.

## Fase 5 — Produção, Disparar, Convite automático, card de imagem

> **Card de imagem: fora do escopo, talvez no futuro (versão leve, sem Chromium).** Decisão do dono de 16/11/2026 (item 5a). A opção "Card IntelligentFlow" saiu do formulário do grupo, a linha de Playwright saiu da stack do `CLAUDE.md`, e nenhum plano ou tela promete card. As menções a card e Playwright nesta fase abaixo são histórico, não pendência.

**Fase 5 reduzida — feita em 20/10/2026 (código e testes; telas só com build e typecheck, sem navegador contra o worker real):**
- [x] **Disparar por URL (AliExpress e Shopee).** `POST /manual/lookup` e `POST /manual/queue` (`apps/worker/src/manual/rotas.ts`). `identificarProduto` (core, pura, testada) extrai loja e id **só de endereço completo** (AliExpress `/item/<id>.html`; Shopee `/product/<shop>/<item>` e `-i.<shop>.<item>`); link curto, página que não é de produto e lojas sem `buscarPorId` respondem "ainda não suportado; cole o endereço completo da página do produto" — **nenhum redirecionamento é seguido**. O servidor refaz a busca (`buscarPorId`) ao enfileirar: preço, título, imagem e link nunca vêm do navegador; só cupom e texto da mensagem são editáveis. Cria um item por grupo (`source = 'disparo_manual'`, já permitido pelo banco); "Disparar agora" envia pelo MESMO caminho do "Enviar agora" (`reivindicarItem` + `processarEnvio`, um envio manual por vez por conta, compartilhado com `/queue/:id/send`). Os filtros do grupo não se aplicam (quem cola escolheu o produto); o dedupe por destino do envio continua valendo (destino que já recebeu fica "pulado"). Só entram grupos que incluem a loja do produto.
- [x] **Produção básica.** Uma coluna por grupo com os próximos 5 itens pendentes, cada um renderizado como vai sair (foto + texto, aba TG/WA), com editar texto (`/queue/:id/texto`), remover e **pular** (`POST /queue/:id/pular`: `pendente/aprovado → pulado`, "Voltar à fila" desfaz; usa o status `pulado` que já existia — **sem migration**). A automação só pega `pendente/aprovado`, então item pulado sai da vez sem ser apagado.
- [x] **Aceite "item editado na Produção sai exatamente como no preview".** `montarEnvioItem` (core) é a única montagem do que sai (texto, tamanho, foto): o envio (`renderPorCanal`), o "Editar texto" e a Produção/Disparar chamam a mesma função. `apps/worker/test/manual.test.ts` prova, para os 7 modelos prontos, com e sem texto editado, que o texto e a foto da prévia são os que o Telegram e a Evolution (WhatsApp) recebem e o que fica gravado no Histórico.
- **Decisão:** "texto extra editável" do Disparar = campo **Cupom** + opção **Editar a mensagem** (vira o `custom_text` do item). O `extra_texts` por loja continua sendo do grupo.
- **Pendente da Fase 5:** convite automático completo, card de imagem (Playwright), IA, Disparar para Amazon/KaBuM/Mercado Livre, link curto resolvido por redirecionamento, ver o resultado do disparo na tela Histórico (hoje o Disparar mostra o status por grupo).
- Ainda pendentes (da revisão de 20/10):
  - Convite automático completo, **com imagem opcional** (JPG/PNG/WebP até 5 MB, Storage) [20/10].
  - Card IntelligentFlow (Playwright) como opção de imagem no grupo.
  - [20/10] **Suporte via WhatsApp no rodapé da barra lateral** com o número real (`VITE_SUPORTE_WHATSAPP`, link `wa.me` com mensagem pronta). Hoje o card diz "em breve". **Falta o dono informar o número.** Pode ir antes da Fase 5 (mudança pequena).
  - [20/10] **Dashboard: "Pendências para começar"** (loja, WhatsApp, grupo) e **bloco de avisos**.
  - [20/10] **Central de ajuda / Blog "Dicas e tutoriais"** (`/ajuda`, Markdown no repo, texto nosso) ligada no rodapé e nos "Onde encontrar…" dos modais. Ver `01` §20.1.

### Fase 5C — Fila: aprovação em todas as lojas, ordem manual e origem — 26/10/2026 (código e testes; telas só com typecheck e build)
- [x] **"Exigir aprovação antes de enviar (todas as lojas)"**: chave no formulário do grupo (`SecaoFiltros`), `estadoForm.ts` lê e grava o valor real (grupo antigo sem o campo = `false`; antes o painel forçava `false`). A chave do Mercado Livre fica desabilitada com aviso quando a geral está ligada. Produção: selo "Exige aprovação" na coluna e Aprovar em destaque. O worker já respeitava (`soAprovados` em `reservarItens`); teste que já existia: `mlModos.test.ts` ("require_approval=true … bloqueia"), mais os novos em `filaOrdem.test.ts`.
- [x] **Aviso `aprovacao_pendente`** (mesma estrutura de `core/avisos.ts`): grupo ativo com a chave ligada e itens `pendente` há mais de 6 h → "N ofertas esperando sua aprovação no grupo G". Não depende de janela. O texto fixa o N do momento em que o aviso abriu; ele fecha sozinho quando não sobra pendente antigo.
- [x] **Ordem manual** (`queue_items.position`, já existia): `POST /queue/:id/ordem { acao: 'primeiro' | 'subir' | 'descer' }`, só item da conta, `pendente`/`aprovado` e sem rodada. `ordenarFilaDeEnvio` (core) é a ordem única da rodada e da Produção: ordem manual → aprovado na mão → frescos da rodada → idade. A ordem só muda a prioridade: `soAprovados`, ML semi-automático e catálogo continuam decidindo quem pode sair. A reserva consulta também por `position`, para um item movido entrar mesmo no fundo de uma fila com mais de 200. Botões "Enviar primeiro", subir e descer (sem arrastar).
- [x] **Origem no Histórico**: o Disparar usa o mesmo `processarEnvio` → `gravarResultado` → `registrarDispatch` do "Enviar agora", então já aparecia no Histórico; faltava dizer de onde veio. Migration **0016**: `dispatches.source` (cópia de `queue_items.source`, preenchida também para os envios antigos cujo item ainda existe). Decisão: copiar para o dispatch, e não juntar com `queue_items`, porque "Limpar enviados" apaga o item. Coluna e filtro "Origem" no Histórico, validado no servidor (lista fechada, 400 fora dela). Envio cujo item já tinha sido apagado antes da 0016 mostra "—".
- Mutações (todas pegas): tirar a prioridade de `position` (core + worker); `soAprovados` liberando pendente (precisa tirar as DUAS barreiras, a consulta e a checagem na reserva, que se cobrem); tirar o filtro de conta da rota de mover (precisa combinações, pois consulta do alvo, lista e UPDATE se cobrem); aceitar origem fora da lista.
- Não confirmado (sandbox sem Supabase/VPS): a 0016 rodando de verdade, a ordenação por `position` no Postgres real (os testes usam banco em memória), telas no navegador.

### Convite Automático (resto da Fase 5) — 26/10/2026 (código e testes; tela só com typecheck e build)
- [x] Endpoint da Evolution **confirmado ao vivo** (26/10, pela VPS, só leitura): `GET /group/inviteCode/{instance}?groupJid=<jid>` → `{ inviteUrl: "https://chat.whatsapp.com/…", inviteCode }`. O número precisa ser admin do grupo.
- [x] `packages/core/src/convite.ts`: `validarConvite` (grupos de WhatsApp ativos da conta, mensagem 1–1000 com `{link}` obrigatório, imagem https opcional, intervalo 30–600 s, horas 0–23; ligado exige grupo e hora), `montarMensagemConvite`, `linkConviteValido` (só `https://chat.whatsapp.com/<código>`), `vagaConvite` (hora de Brasília → "AAAA-MM-DDTHH").
- [x] Worker: `POST /convite` (salva, upsert por conta), `POST /convite/enviar-agora` (1 por minuto por conta). Tick do agendador: conta com convite ligado e hora marcada → reivindica a vaga (`last_slot`, troca condicional) e envia em segundo plano: um grupo por vez, com o intervalo; texto com prévia do link, ou imagem com o convite na legenda. Resultado por grupo em `last_results`.
- [x] Tela Convite Automático: Ativo, grupos, mensagem com "Adicionar tag {link}", imagem (URL), intervalo, 24 horários + Marcar todos, Salvar e "Salvar e enviar agora", último resultado.
- [x] Migration **0014**: `image_url`, `last_slot` (not null default ''), `last_run_at`, `last_results`, índice dos ativos, escrita revogada do navegador.
- Decisões: imagem por URL colada (sem upload/Storage nesta fase); convite **não** conta nos tetos anti-ban das rodadas (é 1–2 por dia); sem conferir se o bot é admin antes (a Evolution recusa e o motivo fica no resultado).
- Mutações (todas pegas): vaga sem troca condicional; link sem validação; grupos sem filtro de conta; sem intervalo; ignorar WhatsApp desconectado; sem exigir `{link}`; sem fuso de Brasília.

Aceite:
- [x] Item editado na Produção sai exatamente como no preview (teste automatizado acima; falta conferir uma vez no canal real).
- [ ] Convite sai nos horários marcados, com o link certo de cada grupo.

## Fase 6 — Lojas via Awin (KaBuM, Nike, Adidas)
- Ingestão do feed, índice local, busca por desconto/categoria/keyword, link de afiliado Awin.
- [20/10] Credencial = Publisher ID + **URL completa do feed** (Toolbox → Create-a-Feed, campos produto, preço atual, preço antigo, imagem, categoria), não uma "chave". Categorias do grupo vêm do próprio feed.

Aceite:
- [ ] Oferta real de KaBuM postada com link rastreado (conferir no painel Awin).

## Fase 7 — Lojas frágeis: Amazon e Mercado Livre

Dividida em **7A (Mercado Livre)** e **7B (Amazon)**, como nas Fases 2, 3 e 4. A sessão de descoberta do Mercado Livre foi feita ao vivo em 16/10/2026 (DevTools, conta real) e está registrada abaixo; a da Amazon **não foi feita**.

### Fase 7A — Mercado Livre (código em 17/10/2026, endereços corrigidos em 20/10/2026; sem chamada real feita pelo sandbox — adaptador `experimental`)

**Descoberta de 16/10/2026 (confirmada ao vivo, não redescobrir):**
- Não existe API de afiliados do ML. Os escopos do app de desenvolvedor (`CDs IntelligentFlow`) são todos do lado vendedor.
- Endpoints internos em `www.mercadolivre.com.br`, autenticados por `Cookie` + `X-Csrf-Token` (sem `Authorization`; o token **não** é o cookie `_csrf`). **Corrigido em 20/10/2026 (validação ao vivo na conta real, DevTools):**
  - `GET /affiliate-program/api/v2/stripe/user/tags` → `{"tags":[{"tag","in_use","generated_date"}]}`. Usado como **teste de sessão** e como **fonte da tag** (a `in_use: true`, senão a primeira; cache em memória 1 h). O dono não digita a tag.
  - `POST /affiliate-program/api/v2/affiliates/createLink`, corpo `{"urls":["<url limpa>"],"tag":"<tag>"}` → `{"status":200,"urls":[{"short_url","long_url","origin_url",...}],"total_items","total_success","total_error"}`. Uma URL por chamada; URL só com `esquema+host+caminho` (sem `?query` nem `#`); `origin_url` pode vir sem `https://`.
  - **Não usar:** `GET /affiliate-program/api/affiliates/coupons?...` (e a variante `/v2/`) → **404** em 20/10 (era o teste de sessão de 16/10; "Testar e Salvar" nunca passava). `POST /affiliate-program/api/v2/stripe/user/links` → o próprio site levou **400** (`invalid_characters_in_input`) com corpo de 3 campos (`url`, `tag`, `buy_box_winner`) e URL longa de catálogo (`/p/MLB...?pdp_filters=...`).
  - `create-code` (cupons) segue só visto em 16/10, fora da 7A. A questão `in_use` dos **cupons** continua em aberto; em `stripe/user/tags`, `in_use: true` = "tag em uso" (outro objeto, observação, não conclusão).
- Busca na API oficial (`api.mercadolibre.com`) **sem token devolve 403**: o caminho é OAuth com o app do dono. **[ERRADO — corrigido em 20/10/2026]:** com token `client_credentials` válido a busca por palavra-chave **também dá 403** (do PC do dono e da VPS); a documentação oficial só lista busca por vendedor. Ver "Correção de rota" abaixo.
- Cupons (fase futura): o servidor ignora `items_per_page` > 14, não há filtro por seller, ~9 mil cupons (~640 páginas, ~400 ms entre páginas), `create-code` devolve `USER_ALREADY_ALIAS_COUPON` se já gerado. **Aberto:** `in_use` pode significar "já resgatado" ou "campanha ativa" — não assumir nenhum dos dois.

**Feito na 7A:**
- [x] **Credenciais em dois blocos** (`mercadolivre` no catálogo do core): app de desenvolvedor (`client_id` público, `client_secret` secreto, **opcionais**) e sessão do navegador (`cookie` em `textarea` e `csrf_token`, secretos, **obrigatórios**). Mesmo padrão da 3A: AES-256-GCM, só grava se o teste passar, nunca volta ao painel. Cookie de 3,5 KB testado contra o `bodyLimit` de 64 KB. Card e modal explicam que os valores saem do DevTools (aba Network) e **expiram**. (17/10/2026)
- [x] **Adaptador `mercadolivre`** (`apps/worker/src/marketplaces/mercadolivre.ts`), `experimental`: busca por palavra-chave via API oficial com token do app (`client_credentials`, em memória, renovado ao vencer), preço/preço antigo em centavos, `sold_quantity` → vendas, sem nota (a busca do ML não traz). Link = URL do produto, **sem tag**. (17/10/2026)
- [x] **Link de afiliado só depois do filtro** (`linksCurtos`, uma chamada por item aprovado, 400 ms entre elas, prazo do lote 28 s < 35 s da rodada); usa `short_url`; sem `short_url` = falha só daquele item. (17/10/2026)
- [x] **Sessão expirada**: detectada por 401, redirecionamento ao login e HTML de login com status 200. "Testar de novo"/salvar → mensagem em português com o passo a passo; teste **diário** no agendador; credencial vira `erro` + aviso crítico `ml_sessao_expirada` (fecha sozinho ao colar de novo). Na rodada só o ML sai (motivo próprio "Sessão do Mercado Livre expirada" no resumo, nota, não conta como descarte de produto). Sem migration: reaproveita `status = 'erro'` + `last_error` e a tabela `alerts`. (17/10/2026)

**Correção de 20/10/2026 (branch `fix/7a-ml-endpoints`):**
- [x] Link pelo `createLink` (uma URL limpa por chamada, tag vinda do `tags`, **uma tentativa só** no POST, log de quantos links por rodada). (20/10/2026)
- [x] Teste de sessão no `tags`: 401/login = sessão expirada; **404 = erro temporário** ("o endereço de teste pode ter mudado"); **403 = temporário `bloqueio_403`** (pode ser bloqueio do site) e só marca erro + aviso crítico no **2º seguido** (teste diário ou rodada; contagem em memória, sem migration). (20/10/2026)
- [x] Cookie com caractere fora de 0x20–0x7E (ex.: `LAST_SEARCH=escritório`): descarta só esse par `nome=valor`; rejeita só se sobrar < 20 caracteres. (20/10/2026)
- [x] Revisão do PR #10: `condition=new` na busca e no `normalizarItemMl`; `mensagemSessao` explícita no `ResultadoLoja` (não usa mais `avisos[0]`). (20/10/2026)

**NÃO CONFIRMADO (adaptador continua `experimental`):**
1. Se o `createLink` aceita o `permalink` da API de busca (`https://produto.mercadolivre.com.br/MLB-...-_JM`, outro subdomínio): o dono só viu aceitar URL de `www.mercadolivre.com.br`.
2. Se `tags` e `createLink` respondem quando chamados da **VPS** (WAF), e se `tags` exige o `X-Csrf-Token`.
3. Tamanho máximo do lote de `urls` (por isso uma por chamada).
4. Se o app aceita `client_credentials` e se a busca autenticada traz `original_price`; se `Referer`/`Origin`/`User-Agent` bastam; imagem só miniatura (`thumbnail`, `-I.jpg`); sem rebusca por id (`buscarPorId`) e sem modo geral para o ML. Se a busca não trouxer `original_price`, entra o caminho B (ScrapingAnt sobre `/ofertas`, com os dois bugs já pagos: fronteira de classe no regex e vendas abreviadas "5mil/1M"). **[20/10] Respondido: o app aceita `client_credentials` (depois de ligar o fluxo no DevCenter), mas a busca dá 403. ScrapingAnt descartado pelo dono (pago). Substituído pela Fase 7A.3.**

**Fora da 7A:** cupons do ML (catálogo + `create-code` + armazenamento), extensão do Chrome / página Extensão, renovação automática de cookie, Amazon.

**Estado em 20/10/2026 (PR #10 e #11 mergeados e implantados; `main` em `f6bc977`):**
- [x] Sessão validada na conta real a partir da VPS (`tags` respondeu; "Testar e Salvar" passou às ~14h10). `createLink` pela VPS ainda não aconteceu (só roda com oferta aprovada).
- [ ] **Busca: não funciona.** `GET api.mercadolibre.com/sites/MLB/search?q=` → 403 `forbidden` com token de app válido, inclusive do IP residencial do dono. `/products/search` e `/highlights` respondem, mas `/products/{id}` veio **sem preço** (`buy_box_winner` vazio) em 15 de 15 produtos. Página `/ofertas` lida pela VPS sem cookie → redireciona para `/gz/account-verification`. **A 7A NÃO está aceita: o ML não posta nada.**

**Correção de rota (20/10/2026, depois de reler o concorrente — ver `01-ESPECIFICACAO-TELAS.md` §2.1):**
O erro foi nosso: a arquitetura previa buscar na página de ofertas e descobrir as chamadas do painel de afiliados com a conta real; a 7A trocou a busca pela API oficial sem testar ao vivo. A fonte candidata é o **hub de afiliados**: `POST /affiliate-program/api/hub/search?is_affiliate=true&device=desktop` com o cookie de sessão — palavra-chave, categoria, mais vendidos, ganhos extras, 18 por página, com preço atual, preço antigo, nota, vendas e **% de comissão**. Testado só dentro do navegador logado.

### Fase 7A.3 — Busca do ML pelo hub de afiliados (pendente; NÃO escrever código antes do item 1)
1. [x] **Teste da VPS (dono, sem código) — 20/10/2026 16h18, PASSOU.** `POST hub/search` (busca "fone bluetooth", Chrome 141 no `User-Agent`, `Origin` e `Referer` do hub): **sem cookie → 401; só com `Cookie` (sem `X-Csrf-Token`) → 200, 18 itens, 16 com `previous_price`, sem `account-verification`.** `GET /ofertas?promotion_type=lightning` com `Cookie` → 200, 661 KB, com `previous_price` (sem cookie, em 20/10, redirecionava para a verificação). Uma rodada de teste só: **resistência a uso repetido não está provada.** **Gerador (navegador do dono, 20/10 16h30): uma URL de cada tipo — `/p/MLB...`, `produto.mercadolivre.com.br/MLB-...` e `/up/MLBU...` — gerou `meli.la` nas 3, num lote só de 3 URLs.** Em 107 cards reais (3 buscas × 2 páginas): 100% com `url` sem esquema, tipos `product` 60 / `user_product` 34 / `item` 13, 106 com texto de nota+vendas (formatos só `N` e `Nmil`), 91 com `previous_price` (sempre maior que o atual), 0 sem foto, 0 sem chip de comissão. `createLink` continua sem teste **pela VPS**. A conta tem várias tags; o gerador mostrava a tag em uso `de…` (não a `in_use` que o worker escolhe pode ser outra): conferir qual tag o worker usa. Forma dos dados (verificada no navegador): `url` vem **sem `https://`**; `metadata.type` = `product` (`/p/MLB...`), `item` (`produto.mercadolivre.com.br/MLB-...-_JM`) ou `user_product` (`/up/MLBU...`); foto = só o id em `pictures.pictures[0].id`, e `https://http2.mlstatic.com/D_NQ_NP_<id>-F.webp` carrega (1200 px); `D_<id>-I.jpg` é miniatura de 90 px.
2. [x] **Adaptador — feito em 20/10/2026 (código; nada chamado ao vivo, o sandbox não alcança o ML — adaptador segue `experimental`).** `search()` chama `POST hub/search?is_affiliate=true&device=desktop` só com o `Cookie` (**sem** `X-Csrf-Token`), com os cabeçalhos do teste de 20/10 (Chrome 141 no Windows). Corpo `{"search","sort":"relevance","filters","offset"}`; 18 por página, `offset` 18, 36…; no máximo **3 chamadas ao hub por busca/rodada no total** (não por palavra; o pipeline limita o ML a `MAX_PAGINAS`, o adaptador recusa a página 4), pausa mínima de **1,5 s** entre chamadas ao hub, **uma tentativa por chamada** (sem repetir em erro). 401/redirecionamento ao login → `sessao_expirada`; 403 → `bloqueio_403` (contagem de 2 seguidos já existente); 429 → temporário. Normalização em `mercadolivrePolycard.ts` (função pura, ~30 testes): `metadata.url` sem esquema ganha `https://` e passa pelo `limparUrlProduto`; preço em centavos; `originalPrice` só se **maior** que o atual; `discount_label` ignorado; nota e vendas do `alt_text` ("25", "1000", "5mil", "250mil", "1M"; `undefined` se não casar); `GANHOS`/`GANHOS EXTRAS` só em `raw` (`comissao_pct`, `comissao_extra`); imagem `https://http2.mlstatic.com/D_NQ_NP_<id>-F.webp`. `testCredentials`: `tags` + uma busca de teste ("fone", 1 página); se a busca falhar, a credencial **não é salva** e a mensagem diz que foi a busca. **Não confirmado:** `.webp` aceito como foto de post (Telegram por URL; Evolution `sendMedia` recebe `mimetype image/webp`); uso repetido do hub várias vezes por dia; `createLink` pela VPS.
3. [x] **App de desenvolvedor removido da conexão do ML — feito em 20/10/2026.** `client_id`, `client_secret`, bloco do app, token `client_credentials`, busca pela API oficial e o normalizador antigo saíram. Credencial = sessão (`cookie` + `csrf_token`; o `csrf_token` ainda é usado só no `tags`/`createLink`). Credencial antiga com `client_id`/`client_secret` não quebra: campos desconhecidos são ignorados ao ler (sem migration; o segredo antigo continua cifrado no registro até a próxima vez que o dono salvar). O painel não tinha código próprio do app: o modal sai do catálogo do core.
4. [~] **Grupo: só o modo geral do ML foi feito — 20/10/2026.** Keyword vazia = "mais vendidos" (`filters: [{"id":"best_seller","value":true}]`), igual à Shopee; `palavrasGerais('mercadolivre')` devolve palavra vazia. **[Rodízio feito em 22/10, ver 7A.4 PR B]** (antes: o modo geral do ML repetia a mesma consulta a cada rodada). Grupo com palavras-chave segue como antes (cada palavra gasta páginas do mesmo teto, hoje de 2 por coleta). **Pendente:** switches "só mais vendidos" e "só ganhos extras". `accept_without_discount` já vale (item sem `previous_price`). `LOJAS_COM_VENDAS` não foi alterado (Vendas mínimas padrão continua só para Shopee/AliExpress).
5. [x] Frequência: coleta do ML espaçada — **feita em 22/10/2026, ver 7A.4 PR B** (no máximo a cada 12 h por grupo, configurável).
6. [ ] Conexão mais simples para o dono, só depois do 1: aceitar o JSON do Cookie-Editor **filtrando só cookies de `mercadolivre.com.br`** e descobrir se dá para dispensar o `X-Csrf-Token` (o concorrente não pede).
**Fase 7A.4 — PR B: categorias do ML e coleta espaçada (código e testes em 22/10/2026; nada chamado ao vivo, o sandbox não alcança o ML; telas só com typecheck e build):**
- [x] **Categoria na busca.** `Busca.categoria?` (só o ML usa; Shopee/AliExpress não mudam). O hub recebe `filters: [{"id":"category","value":"MLB…"}, {"id":"best_seller","value":true}]` (palavra vazia) ou só `category` (com palavra). Verificado ao vivo em 22/10 (hub, 200): funciona com categoria-mãe e sub; **código inexistente (`MLB9999999`) NÃO dá erro: o hub ignora e devolve mais vendidos gerais** — por isso a tela do grupo avisa disso e o "Testar busca" do ML ganhou o campo Categoria e mostra o nome do primeiro produto. O adaptador recusa, sem chamar o hub, código fora de `MLB\d+`.
- [x] **Rodízio no modo geral do ML** (grupo sem palavras-chave): alvos = para cada categoria, as subs (ou a própria categoria se não tiver subs), em ordem, sem repetidos (`alvosMl`, core). A cada **coleta** usa o próximo alvo, com o MESMO mecanismo da AliExpress (`proximaCategoria` sobre os alvos; última guardada em `automations.state.categoria_ml`, jsonb que já existia: **sem migration, sem tabela nova, regra 8 não se aplica**). Sem categorias no grupo: `best_seller` geral, como antes. Grupo COM palavras-chave não usa as categorias na busca (o filtro de keywords já deixa de valer para o ML quando há categorias, comportamento antigo que não mexi). Na "Buscar produtos" manual o alvo muda a cada hora (como a palavra da AliExpress).
- [x] **Tipo de promoção** (`ml_promotion_type`): aparece desabilitado como "Indisponível por enquanto" no grupo; NÃO implementado (depende de `/ofertas`, que não passou como fonte estável).
- [x] **Coleta espaçada do ML.** Desenho: (1) `automations.state.coleta_ml[<grupo>]` guarda quando o grupo coletou o ML pela última vez (jsonb existente, sem migration); `fetch_enabled`/`last_fetch_at` do 0001 nunca foram usados no código e são por automação, não servem para o Mix. (2) Em `rodadaDoGrupo`, se passou menos que o intervalo, o ML sai da lista de lojas a buscar e a rodada só envia o que já está na fila, com nota "Mercado Livre: não coletei nesta rodada…"; Shopee/AliExpress buscam como sempre. (3) Intervalo padrão **12 h**, configurável por `ML_COLETA_INTERVALO_HORAS` no worker (`.env` da VPS; vale para todos os grupos). (4) A coleta **não envia**: os itens do ML recém-coletados ficam fora da reserva da própria rodada (`excluir` em `reservarItens`) e entram `pendente`; a rodada seguinte os pega (sem o PR A, qualquer `pendente` sai; com o PR A, só `aprovado` no semi-automático). (5) Sessão vencida (401) não conta como coleta, para a rodada seguinte à renovação do cookie já coletar; 403 conta (não insistir num bloqueio). **Máximo 2 páginas do hub por coleta** (antes 3; vale também na "Buscar produtos"), pausa ≥ 1,5 s, uma tentativa por chamada, erros como antes.
- [x] **Link curto no Disparar** (`s.shopee.com.br`, `a.aliexpress.com`): `resolverLinkCurto` (`apps/worker/src/manual/linkCurto.ts`) segue no máximo 2 saltos com `redirect: 'manual'` e prazo total de 5 s, **só abre hosts dessa lista**; destino em outro host é recusado sem abrir; o final passa em `identificarProduto`. Loop, sem `Location`, destino fora da lista e saltos demais → "Ainda não suportado"; timeout/rede → "Não consegui abrir o link curto a tempo". O log traz só o host. Outros links curtos (`amzn.to`, `shp.ee`, `meli.la`…) continuam recusados sem abrir a rede. **NÃO CONFIRMADO: se esses dois links respondem com `Location`** (podem redirecionar por JavaScript); o sandbox não alcança as lojas (403 do proxy). Se não responderem, o Disparar segue recusando o link curto, como antes, com a mesma mensagem.
- **Fora do escopo / pendente:** extensão do Chrome que confere preço, JSON do Cookie-Editor, remover o `X-Csrf-Token`, relâmpago/do dia, lista de categorias com nomes (hoje só códigos), cupons, Disparar para ML (a página do produto cai em captcha), Amazon, Convite automático, card de imagem. **NÃO confirmado:** `hub/search` repetido várias vezes por dia; subcategorias além das 5 testadas; se a tag do link é a certa.

Aceite da 7A.3: rodada real na VPS com ML trazendo ≥ 10 ofertas com preço antigo, 1 post no canal com `meli.la` gerado pela VPS, e o clique contando no painel de afiliados.

### Fase 7A.4 — Mercado Livre: semi-automático, automático, conferência e categorias (22/10/2026)
**Contexto (decisão do dono, 22/10):** o hub entrega o preço do anúncio, mas nem sempre bate com o da página (de 8 produtos conferidos: 5 bateram, 3 divergiram 3–12%; uma cadeira saiu R$ 116,02 quando a página mostrava R$ 331,52 — o hub devolveu 116,02, o código só repetiu). A VPS **não consegue** conferir: a página do produto manda para `/captcha/wall/logged`, e **não se tenta contornar captcha nem ler página de produto do ML**. Por isso o ML tem **dois modos por grupo** (interruptor `ml_require_approval`, migration 0009): **semi-automático** (padrão, `true`: o dono confere e aprova; só o `aprovado` sai) e **automático** (`false`: o `pendente` sai sozinho, por conta e risco do dono).

**PR A — Aprovação, modos e conferência (código e testes em 22/10/2026; telas só com typecheck e build):**
- [x] `POST /queue/:id/aprovar {aprovar}`: `pendente → aprovado` e `aprovado → pendente`, 409 fora desses status (`aprovarItem` em `dbFila.ts`; sem migration). Botão Aprovar/Desaprovar e selo do status na Produção e na Fila.
- [x] Migration `0009_ml_exigir_aprovacao.sql`: `dispatch_groups.ml_require_approval boolean not null default true` (sem tabela nova: RLS e grants do 0001/0002 valem). Em `DadosGrupo`/`grupoNovo` (padrão `true`), validação, leitura/gravação (o grupo é gravado por spread, o painel lê `*`) e no formulário do grupo (interruptor "Mercado Livre: exigir aprovação", só com ML no grupo; desligado mostra o aviso em `warning`).
- [x] `reservarItens`: `soAprovados` = `require_approval` do grupo (tudo exige aprovação); `mlSoAprovado` = `ml_require_approval` (ML só sai `aprovado`; Shopee/AliExpress `pendente` saem como antes). `require_approval = true` bloqueia o ML pendente mesmo no automático. As consultas são separadas (aprovados / pendentes que não são ML) para que muitos ML esperando aprovação não ocupem as 200 vagas e escondam os aprovados. Na hora de reservar, vale a regra do item (o dono desaprovar entre a consulta e a reserva não deixa o item sair). "Enviar agora" manual continua permitido nos dois modos.
- [x] Validade do preço do ML: `IDADE_MAX_ML_MS = 24 h` (core). Em **rodada automática**, ML com mais de 24 h na fila (contada de `created_at`; o ML não tem `buscarPorId`, então a rebusca de 2 h devolve `sem_suporte` e enviaria mesmo assim) cai no caminho `descartar` de `conferirItemVelho`: o item termina **`pulado`** com `error = "Expirado: o preço do Mercado Livre pode ter mudado. Colete de novo."` e entra no resumo da rodada como descarte `ml_expirado`. "Enviar agora" manual não passa por esse corte.
- [x] Conferência: em cada item do ML (Produção e Fila), botão "Abrir no ML" (`item.url`, `target="_blank"`, `rel="noopener noreferrer"`) e a linha "Preço vindo do Mercado Livre: confira no site antes de aprovar." Outras lojas não mostram.
- [x] "Testar busca": novo campo `descontoCalculadoPct` (de `descontoDaOferta`, core); a tela mostra "N% (calculado)" quando há preço antigo; o rótulo "informado pela loja" da Shopee não mudou.
- **Pontos de atenção (decisões):** (1) item **pulado** por expiração, se "Voltar à fila", volta `pendente` com o `created_at` antigo e é pulado de novo na próxima rodada: o certo é coletar de novo (o dedupe do grupo decide se o produto reentra). (2) Aprovar um item de mais de 24 h não o libera: a expiração vale também para `aprovado` (não há data de aprovação no banco). (3) O formulário do grupo ainda grava `require_approval: false` fixo (não tem interruptor próprio); só `ml_require_approval` é editável na tela.

**PR B (pendente):** categorias do ML na busca (`ml_categories`, rodízio), tipo de promoção como "Indisponível por enquanto", coleta do ML espaçada (12 h) separada do envio, link curto no Disparar.
**Fora do escopo / pendente:** extensão do Chrome que confere o preço no navegador do dono (única forma de conferir automaticamente no futuro), JSON do Cookie-Editor, remover o `X-Csrf-Token`, relâmpago/do dia, lista de categorias com nomes, cupons, Disparar para ML (a página do produto cai em captcha), Amazon.
**NÃO confirmado (ML segue `experimental`):** `hub/search` repetido várias vezes por dia; se a tag do link é a certa (`tagDaResposta`: `in_use`, senão a primeira). Nada do PR A foi chamado ao vivo (o sandbox não alcança o ML).

### Fase 7A.5 — Preço do ML: nunca postar o preço "no Pix" ou "com cupom" como preço cheio (23/10/2026; código e testes, nada chamado ao vivo)
**Descoberto ao vivo em 23/10 (Chrome do dono, só leitura):** em 72 cards do modo geral, 13 (18%) traziam em `current_price` um preço **condicionado** (`discount_label.text` = "28% OFF no Pix", "60% OFF no Pix ou Saldo no Mercado Pago", "62% OFF com Cupom"). O preço sem condição vem em `installments.values[]`, item `key: "price_total"`. Antes, 18% dos posts do ML saíam com o preço do Pix/cupom como "POR R$ X" e desconto inflado (explica o "preço do hub às vezes diferente da página" de 22/10).
**Catálogo de cupons de afiliado morto:** `GET /affiliate-program/api/affiliates/coupons` e `/affiliate-program/api/v2/affiliates/coupons` deram **404** em **20/10** e **23/10/2026**. Não há de onde tirar **código** de cupom; nada foi feito com `coupons`/`create-code`.
- [x] `analisarCardHub`/`normalizarCardHub` (`mercadolivrePolycard.ts`): condição = rótulo com `pix`, `saldo`, `mercado pago` ou `cupom` (sem acento, sem maiúsculas). Com condição e `price_total` > 0 → `price = price_total` (`originalPrice` só se `previous_price > price`). Com condição e sem `price_total` válido → card **descartado**, motivo `preco_condicionado` ("Preço só no Pix/cupom, sem preço cheio"), que aparece no resumo da rodada (`Busca.aoDescartar` → `motivos` do pipeline). Sem condição: igual a antes. `raw` guarda `condicao` e `preco_condicionado_centavos` (auditoria).
- [x] Condição de **cupom** → `coupon = "Cupom disponível na página do produto (ative antes de comprar)"` (campo `coupon` já existente, sem migration). Pix não vira cupom e não aparece no post.
- [x] Motor de template: cupom que é **frase** (tem espaço; código nunca tem) não é mais posto em maiúsculas nem entre crases e não ganha o prefixo "Cupom:". `{cupom_line}` → `🏷️ <frase>`; `{bloco_cupom}` → `<frase>`. Código continua `Cupom: \`ABC\``.
- Itens já na fila não foram migrados (expiram em 24 h). Filtro de desconto, motor da rodada e outras lojas não foram tocados.
- **NÃO confirmado:** nada foi chamado ao vivo (o sandbox não alcança o ML); as regras vêm dos 3 exemplos reais de 23/10. Rótulos de condição diferentes dos vistos (ex.: "no cartão") não são detectados.

### Fase 7A.6 — Mercado Livre: post com o preço do anúncio (Pix e cupom) e conferência do catálogo (23/10/2026; código e testes, nada chamado ao vivo)
**Decisão do dono (23/10):** o post do ML mostra o preço **do jeito que o anúncio mostra**, com o cupom quando houver. Isso **substitui** a regra da 7A.5 (postar só o `price_total`).
- [x] Migration `0010_ml_preco_condicionado.sql`: `queue_items.price_condition` (`pix`|`cupom`), `conditional_price_cents`, `ml_catalog`. Só colunas novas; `queue_items` segue sem escrita do navegador (0006). **Aplicar no SQL Editor antes do deploy do worker.**
- [x] Adaptador (`analisarCardHub`): Pix → `price = price_total`, `conditionalPrice = current_price`; Cupom → `conditionalPrice = current_price`, `price = price_total` ou, se não vier, `current_price` (**não descarta mais**); Pix sem `price_total` continua descartado. `mlCatalog = metadata.type === 'product'`. `originalPrice` só se maior que o preço do **anúncio**.
- [x] Desconto do filtro e do post = `originalPrice` contra `conditionalPrice ?? price` (`precoDoAnuncio` em `formatacao.ts`). O teto de 80% vale sobre esse número. Filtros de **preço** (mín./máx.) seguem usando `price`.
- [x] Motor: `{preco}` / `{preco_de_por}` / `{preco_completo}` usam o mesmo texto (`precoPor`): `R$ 275,08 no Pix (ou R$ 299,00 em outros meios)` ou `R$ 26,25 com cupom`. Sem condição: igual a antes.
- [x] Catálogo: selo "Catálogo: confira o preço" + botão "Abrir anúncio" (o `affiliate_url`) na Produção e na Fila. `reservarItens`: catálogo `pendente` não sai nem no modo automático.
- **Limitação do link de afiliado (conferida ao vivo em 23/10):** em card de catálogo (`type=product`, URL `/p/MLB…`) o `meli.la` abre a página do catálogo com o **vencedor da compra**, que pode ser outro vendedor e outro preço (1 de 3 conferidos divergiu: hub 179,92, página 199,74). `?pdp_filters=item_id:…` no `createLink` **não** resolve (o link gerado descarta o filtro). Em 72 cards: 45 catálogo, 27 anúncio (`user_product` 26, `item` 1). Por isso o catálogo só sai aprovado.
- **Tabela conferida (Pix/cupom, hub × página):** Pix `current 275.08 · total 299 · antigo 699` → página `DE R$ 699 · R$ 275,08 no Pix · ou R$ 299 em outros meios`; Cupom `current 26.25 · total 27.25 · antigo 69.89` → página `DE R$ 69,89 · R$ 26,25 com cupom` (sem "outros meios"); Pix com antigo = cheio `current 179.92 · total 239.9 · antigo 239.9` → página `DE R$ 239,90 · R$ 179,92 25% OFF no Pix · ou R$ 239,90`.
- **Não confirmado:** nada rodou contra o ML nem o Supabase. A página arredonda o % para baixo (699→275,08 = "60%"), o motor arredonda (61%): ver relatório do PR. Telas só com typecheck e build.
- **Fora do escopo:** ler página do produto pela VPS, fixar vendedor no link, cupom "por seguir a loja", outras lojas.

- **[23/10] Desconto truncado (decisão do dono):** `calcularDesconto` passou de arredondar para **truncar**, como o ML ("60% OFF" para 60,65%). Vale para todas as lojas: o post nunca anuncia desconto maior que o real; oferta no limite (ex.: 19,7% com mínimo 20%) passa a ser descartada. Conta em centavos inteiros (sem erro de ponto flutuante).

- **[23/10] Frase do cupom do ML:** passou a ser "Cupom da loja aplicado ao finalizar a compra" (antes: "Cupom disponível na página do produto (ative antes de comprar)"). Conferido na página da tapioqueira: o cupom de loja não tem código, aparece já marcado ("Você está economizando R$ 1 com 1 cupom") e o ML diz que os descontos "serão aplicados conforme suas condições ao concluir a compra". Ressalva: visto logado na conta do dono, em 1 produto; cupom "por seguir a loja" exige seguir a loja. Itens já na fila mantêm a frase antiga.

### Fase 7B — Amazon (pendente; a descoberta ainda não foi feita)
- Antes de codar: sessão de descoberta com a conta real (DevTools) e registro em `docs/`.
- Amazon: Ofertas do Dia por categoria + SiteStripe. [20/10] Como o concorrente: a busca **não usa a conta do usuário** (protege a conta); cookies (JSON do Cookie-Editor, opcionais) só para o link curto do SiteStripe. Antes de codar, ver se o painel de Associados tem vitrine interna parecida com o hub do ML.
- ML (resto): ofertas relâmpago / do dia por categoria e subcategoria (até 3×5, alternando) **se** a página `/ofertas` passar no teste da 7A.3; cupons; extensão do Chrome (**Amazon, ML e Shopee**, publicada na Chrome Web Store) + página Extensão.

Aceite da Fase 7:
- [ ] 7 dias rodando com ML e Amazon; taxa de falha registrada no Histórico.
- [ ] Cookie expirado detectado e avisado no mesmo dia. — código e testes prontos em 17/10/2026 (teste diário + aviso); falta produção.

## Extensão do Chrome (26/10/2026) — código e testes; extensão carregada num Chromium de teste (tela de login); fluxo com conta real não testado
Descoberta ao vivo no Chrome do dono (só leitura): `claude/EXTENSAO-DESCOBERTA.md` no Projeto.
- [x] `packages/core/src/extensao.ts` (com teste, inclusive com o que foi lido de 2 páginas reais): `identificarProdutoMl` (catálogo `/p/MLB…`, anúncio `/up/MLBU…` e `produto.mercadolivre…-_JM`; recusa catálogo com `pdp_filters`, porque o link de afiliado perde o vendedor escolhido), `centavosDoAriaMl` ("275 reales con 08 centavos"), `ofertaDaPaginaMl` (Pix/cupom + "outros meios" igual ao hub; preço grande conferido com `meta[itemprop=price]`; foto só `*.mlstatic.com`).
- [x] Worker: `/manual/lookup` e `/manual/queue` aceitam `pagina` (só ML) e `origem: 'extensao'` (vira `queue_items.source`). O ML só entra por aqui (colar endereço do ML no Disparar explica que é pela extensão). O link é sempre gerado no worker (createLink, sessão salva). **Decisão:** no ML o preço vem do navegador do dono (é o preço que o link abre); quem forjar só engana os próprios grupos.
- [x] `apps/extension`: Manifest V3, permissões mínimas (`activeTab`, `scripting`, `storage` + o worker e o Supabase). Lê a página só no clique (`executeScript`), não lê cookie. Login com a conta do painel (sessão no `chrome.storage.local`). Popup: prévia, grupos da loja, cupom, "Colocar na fila"/"Enviar agora". Shopee/AliExpress: só o endereço (API oficial, igual ao Disparar).
- [x] Build: `pnpm --filter @intelligentflow/extension build` monta `dist/` e o ZIP em `apps/web/public/extensao/` (não versionado), com as mesmas `VITE_*` do Netlify; o build do painel chama esse build antes. Página Extensão: botão "Baixar extensão", passo a passo e como usar.
- **Amazon fora:** a política de Associados (lida em 26/10) só permite divulgar preço obtido pela PA-API e proíbe encurtador que esconda a Amazon. Quando a conta de Associado estiver regularizada: posts da Amazon **sem preço**.
- Testes por mutação (todas pegas): sem conferir que a página é a do produto pedido; sem conferir o `meta` do preço; sem usar "outros meios" como preço; aceitar `pdp_filters`; aceitar foto fora do ML.
- [ ] **Conferir ao vivo (dono):** instalar o ZIP, entrar, abrir um produto do ML → prévia com o preço da página → "Colocar na fila" → item na Produção com origem Extensão.

## Fase 8 — Recursos "Profissional": Transmissão, Monitoramento, IA
- Transmissão (agora / agendada, todos ou selecionados).
### Fase 8A — Transmissão, só Telegram (26/10/2026; código e testes; tela só com typecheck e build; nada enviado ao vivo)
- [x] `packages/core/src/transmissao.ts`: `validarTransmissao` (texto 1–3500, destinos do Telegram ativos da conta, vazio = todos, agendar entre +1 min e +30 dias, intervalo 5–300 s), `textoTransmissaoTelegram` (texto escapado: nunca vira HTML), `destinosDaTransmissao`, `statusFinalTransmissao`.
- [x] Worker: `POST /transmissoes` (envia agora em segundo plano ou agenda), `POST /transmissoes/:id/cancelar` (só agendada), `DELETE /transmissoes/:id` (não enquanto envia). Envio um destino por vez com o intervalo escolhido; resultado de cada destino gravado em `broadcasts.results` conforme avança. Tick do agendador pega as agendadas vencidas e reivindica cada uma com troca condicional de status (dois ticks nunca enviam a mesma). Boot fecha as que ficaram em `enviando` com o que já saiu.
- [x] Tela Transmissão: mensagem, destinos (todos ou escolhidos), agendar (horário do navegador), intervalo, lista com status e resultado por destino, cancelar/excluir.
- [x] Migration **0012**: `broadcasts.results`, `broadcasts.sent_at`, status `cancelada`, índice das agendadas, escrita revogada do navegador.
- [x] **Transmissão no WhatsApp (26/10/2026)**: grupos do WhatsApp da conta entram nos destinos ("todos" = Telegram + WhatsApp ativos; Telegram primeiro). Texto sai como digitado (*negrito*/_itálico_ do WhatsApp, prévia do primeiro link). Com algum grupo WA, intervalo mínimo e padrão de **30 s**. Canal desconectado não derruba a transmissão: os destinos dele falham com o motivo e os outros saem. Testes por mutação (todas pegas): sem o mínimo de 30 s; "todos" sem o WhatsApp; texto do WA escapado como HTML; aceitar grupo WA de outra conta.
- Decisões (8A): sem imagem nesta versão; transmissão **não** conta nos tetos anti-ban do Telegram das rodadas (é envio deliberado do dono, poucas mensagens).
- Testes por mutação (todas pegas): sem troca condicional de status; sem intervalo; sem escape; sem conferir destino da conta; cancelar e excluir sem filtro de conta.
- Monitoramento (webhook de participantes, estatística diária, evasão, retenção D7/D30, gráfico).
### Fase 8B — Monitoramento de membros do WhatsApp (26/10/2026; código e testes; tela só com typecheck e build; nada recebido ao vivo)
- [x] Evento `GROUP_PARTICIPANTS_UPDATE` da Evolution assinado no webhook (`EVENTOS_WEBHOOK`). Formato lido no código-fonte das tags Evolution 2.3.7 e Baileys 7.0.0-rc.9: `participants` vem em **objeto** (`{ id, lid?, phoneNumber?, admin? }`) no Baileys 7 e em texto (jid) nas versões antigas; `participantsData` da Evolution resolve mal o objeto (manda `"[object Object]"`) e é ignorado nesse caso. O worker loga o **formato** (chaves, sem números) dos 20 primeiros eventos para conferir ao vivo.
- [x] `packages/core/src/monitoramento.ts` (com teste): `interpretarParticipantes` (add → entrou; remove pelo próprio → saiu, por outro → removido; promote/demote; modify ignorado), identidade = número quando vem, senão `lid:…`; `retencao` e `resumoMonitoramento` (série por dia de Brasília, entradas, saídas, saldo, evasão = saídas ÷ participantes no início do período, retenção D7/D30, participantes repetindo a última foto).
- [x] Webhook grava `group_member_events` (uma linha por participante) com **hash** HMAC-SHA256 por conta (chave do worker), nunca o número; só grupos que são destino da conta; o número do bot não conta; falha ao gravar → 500 (a Evolution reenvia).
- [x] Tick do agendador, no máximo 1 vez por hora por conta conectada: reconfigura o webhook da instância uma vez por processo (instâncias conectadas antes desta versão não recebiam o evento), lê o nº de participantes (`GET /group/findGroupInfos`) de cada grupo ativo e grava em `destinations.participants` e `group_daily_stats` do dia.
- [x] `POST /monitoramento/resumo { destination_id?, dias: 7 | 30 }` e tela Monitoramento (grupo, período, 6 números, barras de participantes/entradas/saídas, explicação das métricas).
- [x] Migration **0015**: escrita de `group_member_events` e `group_daily_stats` só pelo worker, índice `(destination_id, at desc)`, e `revoke truncate` de todas as tabelas do `public` para anon/authenticated (TRUNCATE ignora RLS; nenhum cliente usa).
- Testes por mutação (todas pegas): sem excluir o bot; hash sem a conta; destino sem filtro de conta; "remove" sempre como saída; sem o limite de 1 foto por hora; resumo aceitando grupo de outra conta; retenção contando saída anterior à entrada; aceitar jid de grupo como pessoa; sem assinar o evento.
- Decisões: monitora todos os grupos de WhatsApp da conta (sem escolher quais); retenção por pessoa é aproximada (LID × número); a contagem começa no deploy (sem histórico); plano só checado na tela (Fase 10).
- [x] **Conferido ao vivo em 26/10/2026 (14h56):** o dono saiu e entrou de novo no "Teste promo" → `saiu` e `entrou` com o mesmo hash; tela com 1 entrada, 1 saída, 2 participantes. Log do formato real: `participants` = objeto `(admin, id, phoneNumber)`, `participantsData` = `(jid, phoneNumber)`, autor em LID no `remove` e ausente no `add` por link.
- IA de títulos/copies (Claude API) com fallback para o template e contador mensal.

## Fase 9 — Recursos "Premium": Links, Páginas Ponte, Meta Ads, Campanhas, Visão Business
- Redirecionador no worker (`go.intelligentflow.app.br/{slug}`), rotação "enche e passa", UTM, cliques.

### 9A — Links Inteligentes, versão mínima (26/10/2026) — código pronto, falta colocar no ar
Uso: link curto para **entrar no canal/grupo** e medir cliques. **Não** embrulha link de afiliado de produto (os termos do ML proíbem alterar o link gerado).
- [x] Redirecionador no worker (`LINKS_HOST`, `go.intelligentflow.app.br/<slug>` → 302). Clique gravado em segundo plano, sem IP; robôs de prévia entram como `device = bot` e ficam fora dos totais; limite de 60 cliques/min por IP (em memória).
- [x] Destinos `type: url` (1 a 5) com **allowlist de host** (WhatsApp, Telegram, Instagram e o painel), só `https`, conferida na criação **e** de novo no redirect. Rotação `unico` e `aleatorio`.
- [x] Regras puras em `packages/core/src/links.ts` (com teste): `validarSlug`, `validarDestino(s)`, `validarLink`, `escolherDestino`, `deviceDoUserAgent`, `utmDaQuery`, `montarClique`.
- [x] Rotas autenticadas no worker (`/links`: listar, criar, editar, excluir, `/links/:id/stats`); o navegador não grava (migration 0011).
- [x] Tela: lista com Copiar e cliques hoje / 7 dias / total, formulário, detalhe com gráfico de 7 dias, por `utm_source` e por dispositivo.
- [ ] **Falta (dono):** migration 0011, DNS `go`, Proxy Host no Nginx Proxy Manager, `LINKS_HOST` no `.env` da VPS, deploy e teste com um link real no celular.
- Decisões: o **endereço (slug) não muda** depois de criado (links divulgados quebrariam); teto de 200 links por conta até a Fase 10; UA vazio conta como robô; HEAD redireciona mas não conta clique; contagem "hoje/7 dias" usa o dia de Brasília (UTC−3).
- Fora de 9A (continua na Fase 9): rotação "enche e passa", destino `wa_group`, Páginas Ponte, Meta Ads, Campanhas, Visão Business, geolocalização. O recurso `links` hoje só é checado na interface; **o worker ainda não bloqueia por plano** (entra na Fase 10, antes de vender).

### 9B — Páginas Ponte (26/10/2026) — código pronto, falta migration e deploy
Página exibida antes do grupo, ligada a um Link Inteligente (`go.<host>/<slug>` responde 200 com a página em vez do 302).
- [x] `packages/core/src/paginaPonte.ts` (com teste): `renderizarPaginaPonte` (HTML completo, tudo escapado, tema só `#RRGGBB`, Open Graph, `noindex`, sem fonte externa) e `validarPaginaPonte` (título 1–80, texto 0–600, botão 1–30, imagem https ≤500, pixel Meta só dígitos 5–20, GA `G-…`). Pixel/GA só entram no `<script>` depois do regex.
- [x] Redirecionador: link com página **da mesma conta** → 200 + CSP restrita, `no-store`, `nosniff`, `strict-origin-when-cross-origin`. Clique gravado na visita. Botão → `/<slug>/entrar` (302, mesma rotação/allowlist, **não** grava clique). Página apagada, de outra conta ou com falha de leitura → 302 direto.
- [x] Rotas autenticadas `/paginas-ponte` (listar com nº de links, criar, editar, excluir) e campo `bridge_page_id` em `/links` (o worker confere que a página é da conta). Excluir página solta os links na mesma operação (duas escritas, sem transação: se a 2ª falhar, os links já foram soltos). Teto de 50 páginas por conta.
- [x] Telas: Páginas Ponte (lista, formulário com prévia ao vivo em `iframe sandbox` usando a mesma função, pixel desligado) e select "Página ponte" no formulário do link.
- [x] Migration 0013: `revoke` de escrita em `bridge_pages` e índice parcial em `smart_links (bridge_page_id)`.
- [ ] **Falta (dono):** aplicar a migration 0013, deploy do worker e teste no celular (página, botão, prévia no WhatsApp).
- Decisões: só a visita conta (clique no botão não é medido nesta fase); imagem por URL https colada, sem upload; o `slug` de `bridge_pages` é automático (`p-` + 8 caracteres) e não aparece na tela; sem consentimento de cookies (vem com as páginas legais).
- Meta Ads (OAuth, importação diária de gasto).
- Campanhas e Visão Business (custo por entrada = gasto ÷ entradas monitoradas no período). Deixar claro na tela que a atribuição é aproximada.

## Fases finais — suporte, Central de ajuda e Hostgator (28/10/2026)
Backup antes de começar: `main` em `ef397e2` (merge do #33). Trabalho em branch própria; a `main` não foi tocada. Código e testes; login real, Supabase, VPS e Hostgator não foram alcançados.
- [x] **Suporte no rodapé do menu.** O card "em breve" virou link `wa.me` com mensagem pronta e o número visível. Número: `VITE_SUPORTE_WHATSAPP` (opcional) ou o da empresa, 24 99951-2371 (decisão de 20/10). Número inválido na variável cai no padrão. `core/src/suporte.ts` com teste.
- [x] **Central de ajuda `/ajuda` (pública).** 10 artigos em `apps/web/src/ajuda/*.md` (primeiros passos, Shopee, AliExpress, Mercado Livre, Telegram, WhatsApp, primeiro grupo, automação, "não está postando", extensão). Leitor de Markdown próprio e seguro em `core/src/ajudaMarkdown.ts` (só https, rota interna e âncora; HTML no texto continua texto). Card "Dicas e tutoriais" no menu; os modais de Shopee, AliExpress e Mercado Livre apontam para o artigo. Texto nosso.
- [x] **Dashboard "Pendências para começar"** já existia (conferido no código e na tela).
- [x] **Disparar:** botão "Ver no Histórico" depois de enviar ou colocar na fila.
- [x] **Hostgator:** `apps/web/public/.htaccess`, `pnpm build:hostgator` (gera `painel-hostgator.zip`), build da extensão lê `apps/web/.env.local`, CORS do worker e lista de destinos dos links liberam `painel.intelligentflow.app.br` e `intelligentflow.apponline.app.br` (endereço em uso desde 28/10/2026). Guia: `docs/DEPLOY-HOSTGATOR.md`.
- Já existia e não foi refeito: interruptor "Exigir aprovação" no grupo (5C) e origem no Histórico.
- **Não feito, de propósito:** (1) nomes das categorias do Mercado Livre: a lista oficial não é alcançável daqui e um nome errado para um código faz o hub devolver "mais vendidos gerais" sem aviso; falta o dono colar o JSON de `https://api.mercadolibre.com/sites/MLB/categories` aberto no navegador. (2) clique do botão da Página Ponte: exige coluna nova em `link_clicks` e filtro em todas as contagens atuais. (3) card de imagem Playwright e imagem no Convite: o dono descartou em 28/10 e em 26/10.

## Administração da plataforma e plano Cortesia (28/10/2026) — código pronto, falta migration e deploy
Pedido do dono (fora do roteiro numerado): criar a conta de outra pessoa (um amigo, sem cobrança) e controlar o plano dela pelo painel, sem que ela veja a administração. Detalhes e operação: `docs/ADMINISTRACAO.md`.
- [x] `packages/core/src/admin.ts` (com teste): planos atribuíveis (o Dono nunca), validação de e-mail, senha (10 a 72 bytes) e nome, e gerador de senha sem viés.
- [x] Migration 0017: `platform_admins` (RLS; o painel só lê a própria linha; escrita revogada), `admin_log` (RLS sem policy, ninguém lê pelo navegador) e plano `cortesia` (igual ao Dono, fora da lista à venda). O dono entra em `platform_admins` pelo e-mail.
- [x] Worker `src/admin/`: `GET /admin/contas`, `POST /admin/contas` (cria usuário no Supabase Auth com e-mail já confirmado e aplica o plano) e `POST /admin/contas/:id/plano`. O middleware confere `platform_admins` antes de qualquer rota. A senha não é devolvida, logada nem gravada no `admin_log`. Conta de administrador não muda de plano por aqui.
- [x] Tela `/admin` ("Administração", menu "Plataforma"): só aparece para administrador; criar conta (com gerador de senha e "copiar tudo"), lista de contas e troca de plano com confirmação.
- [x] Testes: 32 no worker (acesso negado a usuário comum em todas as rotas, senha fora de resposta/log/console, plano Dono recusado, e-mail repetido, troca de plano, falha de log) e 22 checagens em Chromium com worker e Supabase simulados.
- [ ] **Falta (dono):** aplicar a migration 0017, deploy do worker e conferir no ar com a conta real.
- **Não feito, de propósito:** suspender e excluir contas (suspender só bloquearia o login e deixaria as automações da conta rodando; excluir apaga dados em cascata). Fazer pelo Supabase até a Fase 10. A cobrança e os limites de plano continuam na Fase 10: hoje nenhum plano limita nada no worker.

## Fase 10 — Venda: planos, limites e cobrança
- Limites por plano aplicados no banco (trigger/função) e na interface (cadeados, "x / y").
- Tela Planos (mensal/anual), teste de 7 dias, cobrança (Mercado Pago ou Stripe — decidir aqui), webhooks de pagamento, bloqueio ao vencer.
- [x] Termos de uso, Política de Privacidade (LGPD) e Contato e reembolso, com aceite no cadastro. (14/11/2026; código e testes; ver "Documentos legais" no fim. Falta migration 0020, deploy e o nome/cidade do responsável.)

## Fase 11 — Experimentais: Temu e Shein
Só se houver demanda. O concorrente mantém as duas "em manutenção".

## Ajustes da fila do Mercado Livre (30/10/2026)

- **Validade de 24 h para todo ML na fila.** Antes só valia no momento da reserva, então o ML de catálogo pendente (que nunca sai sozinho) acumulava para sempre com preço velho. Agora, no início de cada rodada do grupo, ML pendente/aprovado com mais de 24 h vira `pulado` ("Expirado: o preço do Mercado Livre pode ter mudado. Colete de novo."), e conta nos descartes da rodada como "Mercado Livre: preço com mais de 24 h na fila". Função `expirarMlVelhos` (worker).
- **Pelo menos 1 do ML por rodada quando a fila já tem ML elegível.** `priorizarUmMl` (core) sobe o ML mais antigo para logo depois dos itens com ordem manual. Não coleta nada a mais (a coleta do ML segue espaçada para proteger a conta), não libera catálogo pendente nem ML em grupo semi-automático.
- Decisão registrada: aumentar a frequência da coleta do ML NÃO foi feito (risco para a conta de afiliado).

## Mix: re-sorteio e "por que não saiu nada" (30/10/2026)

**Problema (conta do amigo, 29/10):** o Mix sorteava UMA loja por rodada; se ela voltasse sem nada (sem oferta nova e sem item pronto na fila), a rodada acabava ali, sem nota. Foram ~3 de 8 rodadas perdidas.

- **Re-sorteio.** `ordemLojasMix` (core) dá a ordem de tentativa: a sorteada primeiro (nunca a da rodada anterior, havendo outra), as demais sorteadas depois, a anterior por último. A rodada para na primeira loja que **mandar ao menos um post** (`lojaRendeu`). Cada tentativa já consulta a fila do grupo, então "sem oferta nova" usa o que está pendente. Só entram no sorteio lojas aceitas por algum grupo ativo da automação. A "vez" (`ultima_loja_mix`) avança para a loja que de fato mandou posts.
- **Nota obrigatória.** Toda loja do Mix que não mandou nada deixa nota: quantos produtos vieram, quantos entraram na fila e os 3 principais descartes **só daquela loja** (`diferencaDescartes`); se nenhuma render, nota de fecho (`notaMixSemOferta`).
- **Tela Automações.** `explicarRodada` (core) monta os números, os descartes por motivo e todas as notas; o cartão destaca "Nada saiu nesta rodada. Por quê:" quando a rodada terminou bem sem nenhum post.
- **Limites (honesto):** o re-sorteio só ajuda quando o Mix tem mais de uma loja. No Mix do amigo (só Shopee) o ganho é a explicação na tela; mais oferta ali depende de afrouxar filtros ou ampliar fontes (decisão do dono). Rodada que não envia por teto (hora/dia) também tenta as outras lojas, o que pode enfileirar produtos extras sem enviar.
- **Não corrige** o ML do amigo voltar com 0 em 29/10 (causa ainda desconhecida; precisa do log do worker).

## Revisão de 30/10/2026: segurança, coleta do ML e rateio

Achados no banco de produção e corrigidos (cada um com teste que falha sem a correção):
- **Segurança (migration 0018):** `marketplace_status` (view com o privilégio do dono) estava gravável por qualquer usuário logado (padrão do Supabase). Dava para mover a própria credencial para outra conta (desvio de comissão) e inserir status falso em outra conta. Volta a ser só leitura. Teste em `supabase/tests/02_testes_rls.sql`.
- **Coleta do ML das 20h nunca rodava:** a coleta das 08h começa 08:00:35 e a rodada das 20h às 20:00:2x, segundos antes das 12 h. Folga de 15 min (`FOLGA_COLETA_ML_MS`); a frequência pretendida (12 h) não muda. O ML passa de 1 para 2 coletas por dia.
- **Rateio do ML:** o ML coletado saía quase todo numa rodada só (10 no "teste ML" às 11h, nada depois). `cotaMlDaRodada` (core) divide o estoque elegível pelas rodadas até a próxima coleta; `limitarMl` aplica na reserva. ML com ordem manual sempre sai; grupo que nunca coletou não raciona. Continua valendo: ML só sai com menos de 24 h e catálogo não sai sozinho.
- **/health mentia:** com a senha do banco errada o container ficou "healthy" com o agendador parado. Agora o /health devolve 503 com `agendador: falhou` (sem expor o motivo) e o worker tenta de novo a cada 5 min.

Ficam por decisão do dono: o grupo "teste ML" manda para os mesmos destinos do grupo principal (seu ML ocupa o "não repetir no destino" do principal); a meta de ML na coleta do grupo com 3 lojas é ~3 itens (metade de catálogo); proteção contra senha vazada no Supabase Auth (liga no painel).

## Fase 10 (parte de código) e Administração: suspender/excluir (30/10/2026)

**Limites do plano aplicados no servidor** (antes só a tela esmaecia; nada era limitado). Valores da tabela `plans` (não mudaram):

| Plano | Grupos | Marketplaces | Disparos/dia | Intervalo mínimo | Recursos |
|---|---|---|---|---|---|
| Teste Gratuito | 1 | 1 | 50 | 1 h | — |
| Básico | 3 | 3 | 50 | 1 h | — |
| Profissional | 10 | 4 | ilimitado | 15 min | Transmissão, Monitoramento, IA |
| Premium / Dono / Cortesia | ilimitado | ilimitado | ilimitado | 15 min | todos |

- Regras puras em `packages/core/src/limitesPlano.ts` (com teste); plano lido em `apps/worker/src/plano.ts`. Conta sem plano válido cai no mais restrito.
- **Recursos:** criar/editar/usar Transmissão, Monitoramento, Links e Páginas Ponte dá 403 sem o recurso; listar e excluir continuam (quem baixou de plano limpa o que tinha). Links e páginas já criados continuam funcionando para o público.
- **Grupos/lojas/intervalo:** criar ou duplicar grupo, conectar loja NOVA e salvar automação abaixo do intervalo mínimo dão 403 com o motivo. Nada que já existe é apagado.
- **Disparos/dia:** um disparo = um post num destino, somando automações e manual, no dia de Brasília. Na rodada não é falha (não pausa a automação; a nota explica); no envio manual o destino falha com o motivo.
- **Não feito (depende do dono):** cobrança, vencimento do teste (`trial_ends_at` ainda não bloqueia nada), cadastro público.

**Administração:** suspender/reativar (migration 0019, `accounts.suspended_at`): conta suspensa leva 403 em todas as rotas do worker e as automações dela não rodam; os dados ficam. Excluir: só com o e-mail da conta digitado; o banco apaga tudo em cascata e o worker apaga os logins que só pertencem a ela (admin_log guarda o registro). Conta de administrador não é suspensa nem excluída. Limitações: a conta suspensa ainda consegue ENTRAR no painel e ver os próprios dados (leitura direta do Supabase); a instância do WhatsApp dela na Evolution não é apagada ao excluir (apagar à mão na VPS).

## Mercado Livre parado desde 31/10: catálogo fora da fila, nota e rodízio automático (02/11/2026; código e testes; nada rodou ao vivo no worker)

**Achado no banco (02/11 10h):** o grupo "Mercado Livre" (automático) tinha 13 itens pendentes, todos de catálogo, e 0 ML enviado em 01/11 e 02/11. A causa principal não era o catálogo: sem categoria, o hub devolvia sempre os mesmos 36 mais vendidos gerais e, com 7 dias sem repetir, as coletas de 31/10 08h, 31/10 20h e 01/11 08h enfileiraram **0** (27 de 36 repetidos). Em 10 dias entraram 47 catálogos: 1 saiu, 33 expiraram com 24 h, 13 na fila. A rodada de 02/11 08h ficou com `notes = []`.

Decisão do dono (02/11): "tudo automático, mesclando produtos", sem ter que escolher nem lembrar de categorias. **Liberar catálogo sem aprovação foi recusado** (1 de 3 conferidos em 23/10 tinha outro preço; regra 4).
- [x] **Catálogo fora da fila no automático.** Grupo com `ml_require_approval = false`: a triagem da rodada descarta o catálogo que passou nos filtros com o motivo `ml_catalogo` ("Mercado Livre: catálogo (preço não garantido no link; grupo no automático)"). Semi-automático e busca manual não mudam. Core: `triarCandidatas({ descartarCatalogoMl })`.
- [x] **Nota da rodada.** Grupo com ML pronto e nenhum ML enviado: a nota diz o que a coleta fez (quantos entraram ou os 3 principais descartes) e o estado da fila (prontos guardados pelo rateio, catálogo esperando aprovação, aguardando aprovação no semi-automático, fila vazia). Core: `contarFilaMl`, `notasMl`; worker: `filaMlDoGrupo`.
- [x] **Rodízio automático.** Grupo de ML sem categoria alterna por `CATEGORIAS_ML_AUTOMATICAS` (10 categorias-mãe, uma por coleta; categorias do grupo substituem a lista). Códigos conferidos em 02/11 pelo "Testar busca" na conta do dono, contra a busca com código inexistente: MLB1051 celulares, MLB1574 casa, MLB1000 áudio e vídeo, MLB1246 beleza, MLB263532 ferramentas, MLB5726 eletrodomésticos, MLB1276 esportes, MLB1648 informática, MLB1132 brinquedos, MLB1071 animais. MLB1144 (games) ficou de fora: só cartão-presente sem preço antigo.
- **Limites (honesto):** 10 categorias × 2 coletas/dia = cada uma volta a cada 5 dias, menos que os 7 dias sem repetir: ainda haverá repetidos, bem menos que 27/36. Cada categoria-mãe traz os mais vendidos dela (informática veio quase só filamento 3D). Se a semana mostrar estoque baixo, o próximo passo é subcategorias ou 3 páginas por coleta (mais chamadas: risco para a conta).
- **Conferir após o deploy:** coleta das 20h e rodada das 08h seguinte (o que entrou, `ml_catalogo` nos descartes, notas preenchidas, categoria usada em `automations.state.categoria_ml`).

## Rodadas vazias na conta do amigo (02/11/2026; código e testes)
**Achado no banco:** Mix só Shopee, só destino WhatsApp (4 por rodada). A página da busca encolhia com a meta (4 → 18 por página), então a rodada via só os **54 primeiros** mais vendidos; com 7 dias sem repetir, 31/10 14h, 01/11 14h e 20h e 02/11 08h vieram com 28–31 repetidos e 0 novos. A busca manual (quantidade 50, 150 produtos) achava novidade e o amigo salvava com "Rodar agora".
- [x] Shopee e AliExpress pedem **50 por página** em qualquer busca (mesmas chamadas; `TAMANHO_PAGINA_API`). ML não muda.
- [x] Busca de **uma palavra só** sem nenhuma aprovada até a 3ª página segue até a **6ª** (`MAX_PAGINAS_SEM_APROVADA`, dentro do teto de 6 chamadas por loja). Com várias palavras, 3 por palavra, como antes.
- **Não garante** post em toda rodada: se 300 produtos forem repetidos ou fora do filtro, sai vazia (com a nota do Mix). Garantia real = mais de uma loja no Mix (decisão do amigo/dono).

## Documentos legais e aceite no cadastro (14/11/2026; código e testes; nada conferido ao vivo)

Decisões do dono (14/11): Meta Ads, Visão Business, parte Meta de Campanhas e IA de títulos ficam **fora**; cobrança será pelo **Mercado Pago**; o responsável é **pessoa física**; contato público é **só o WhatsApp** (24) 99951-2371, sem e-mail.

- [x] **Páginas públicas** `/termos`, `/privacidade` e `/contato` (abrem sem login), na mesma moldura da Central de ajuda (`MolduraPublica`). Texto em Markdown em `apps/web/src/legal/`, lido pelo leitor seguro da ajuda.
- [x] **Rodapé legal** (`RodapeLegal`) nas páginas públicas, no login/cadastro/recuperar senha e na barra lateral.
- [x] **Aceite no cadastro:** caixa "Li e aceito", desmarcada por padrão. Sem marcar, nada é enviado (`validarCadastro`, no core). Marcada, o cadastro leva `terms_version` nos metadados e o gatilho `handle_new_user` grava em `terms_acceptances` com a **hora do servidor** (migration 0020: RLS, leitura só para membro via `private.is_member`, navegador sem insert/update/delete/truncate).
- [x] **Versão dos documentos:** `VERSAO_TERMOS` em `packages/core/src/legal.ts` (data `AAAA-MM-DD`). O gatilho só grava aceite de versão que está na lista dele (`versoes_conhecidas`, hoje só `2026-11-14`): `2099-01-01` e `1999-01-01` não gravam. **Mudou qualquer um dos três textos: nova data em `VERSAO_TERMOS` + migration nova com a data na lista.** O teste do core falha se as duas não baterem.
- [x] **Privacidade escrita a partir do código:** tabelas das migrations 0001–0020, `link_clicks` sem IP (`CliqueParaGravar`), participante só como HMAC (`hashMembro`), Evolution sem gravar mensagens/contatos (`deploy/vps/docker-compose.yml`), credenciais em AES-256-GCM, `admin_log` da exclusão guarda e-mail e plano, banco em São Paulo (`sa-east-1`, conferido no Supabase em 14/11).
- **Provas:** `packages/core/test/legal.test.ts` (aceite, versão, textos sem e-mail, só o telefone da empresa, links internos válidos, pendências); `supabase/tests/02_testes_rls.sql` em Postgres 16 local (aceite gravado, data do servidor, isolamento A/B, navegador não escreve, anon não lê); mutações: 6 no SQL e 7 no core/tela, todas acusadas. Conferido no Chromium com Supabase simulado em 390 px e 1366 px.
- [x] **Responsável preenchido** nos três textos (nome completo e cidade/UF informados pelo dono em 14/11). O teste agora falha se sobrar qualquer `[PREENCHER]`.
- [ ] **Falta (dono):** aplicar a migration 0020; deploy do painel; criar uma conta de teste e ver a linha em `terms_acceptances`.
- **Limites (honesto):**
  - Conta criada pela Administração, conta antiga e cadastro feito direto na API do Supabase ficam **sem aceite gravado**. Não existe tela pedindo o aceite a quem já tem conta, nem novo aceite quando a versão muda. Precisa existir antes de abrir o cadastro público.
  - O aceite é apagado junto com a conta (cascade). Se o dono quiser guardar a prova depois da exclusão, muda a FK e o texto da Privacidade.
  - O texto promete resposta a pedidos da LGPD em 15 dias e remoção manual da instância do WhatsApp após excluir conta (até o item 2b ficar pronto).
  - Decreto 7.962/2013 (comércio eletrônico) pede nome, **CPF/CNPJ e endereço físico e eletrônico** do fornecedor em local de destaque. Hoje os textos têm só nome e cidade/UF, e não há e-mail por decisão do dono. Resolver antes de vender.
  - Regra de reembolso depois dos 7 dias do CDC ainda não existe: o Contato diz que será publicada antes de a venda começar (item da cobrança).
  - Texto não revisado por advogado.
  - Produção roda Postgres 17; o teste local rodou em Postgres 16.


## Item 2: limitações do #41 (16/11/2026)

**Critérios de aceite (escritos antes do código).**

(a) Conta suspensa não lê nem escreve pelo navegador
- A1. Usuário logado de conta suspensa lê **0 linhas** em toda tabela/view protegida por `private.is_member`: `accounts`, `destinations`, `dispatch_groups`, `dispatch_group_destinations`, `queue_items`, `automations`, `automation_groups`, `automation_settings`, `automation_runs`, `channel_whatsapp`, `marketplace_status`, `terms_acceptances`, `smart_links`, `link_clicks`.
- A2. Não escreve: `update accounts set name` altera 0 linhas.
- A3. Reativar (`suspended_at = null`) devolve a leitura, sem outro passo.
- A4. A suspensão de uma conta não muda nada para outra conta.
- A5. `/admin` continua: administrador lê a própria linha de `platform_admins` e os próprios dados com outra conta suspensa; `service_role` (worker) lê e reativa a conta suspensa.
- A6. `private.is_member` mantém schema, dono e privilégios (0008): `authenticated` executa, `anon` não.
- A7. Painel: quem tem vínculo mas não enxerga a conta vê a tela "Conta suspensa" (mensagem, contato e Sair), não o painel vazio com erro genérico. Regra pura no core.

(b) Excluir conta apaga a instância na Evolution
- B1. Com o e-mail confirmado, o worker faz logout e `DELETE /instance/delete/<instância DA conta>` antes de apagar a conta; `admin_log.detail.whatsapp = { instancia, resultado: 'apagada' }`.
- B2. Instância que nunca existiu na Evolution (404): `resultado: 'nao_existia'`, sem aviso.
- B3. Evolution falha (5xx ou fora do ar): a conta é excluída mesmo assim; `admin_log` guarda `resultado: 'falhou'`, o nome da instância e o código do erro; a resposta traz aviso com o nome da instância.
- B4. Worker sem Evolution configurada: `resultado: 'sem_evolution'`, com aviso.
- B5. Recusa (e-mail errado, conta de administrador) não chama a Evolution; a instância de outra conta nunca é tocada.
- B6. Privacidade §8 reescrito; `VERSAO_TERMOS = '2026-11-16'`; migration nova recria `handle_new_user` com `['2026-11-14','2026-11-16']`; o teste do core lê a migration nova; no SQL, cadastro com `2026-11-16` grava aceite e `2099-01-01` continua não gravando.

(c) Clique do botão da Página Ponte
- C1. `link_clicks.kind` (`'visita'` | `'botao'`, `not null default 'visita'`): linhas antigas viram visita; navegador continua sem escrever.
- C2. `GET /<slug>/entrar` de link **com** página grava 1 linha `kind = 'botao'`. Não grava: HEAD, link sem página. Robô grava como `device = 'bot'` e fica fora das contagens.
- C3. Visita grava `kind = 'visita'`.
- C4. **Todas** as contagens atuais (lista: hoje / 7 dias / total; estatística: total, série, por origem, por dispositivo) não mudam quando há cliques de botão.
- C5. A estatística ganha `botao` (cliques no botão em 7 dias, sem robôs) e a tela mostra.
- C6. Falha ao gravar o clique do botão não derruba nem atrasa o redirect.

Prova exigida: teste automatizado para cada critério e mutação (bug de propósito, teste falhando).

**Feito (16/11/2026; código e testes; nada conferido ao vivo).**

- [x] **(a) Conta suspensa** — migration `0021_conta_suspensa_sem_leitura.sql`: `private.is_member` recusa conta com `suspended_at`. Painel: `situacaoDaConta` (core) e tela `ContaSuspensa`. A1–A6 em `supabase/tests/02_testes_rls.sql`; A5 também em `apps/worker/test/admin.test.ts` (listar e reativar com a conta suspensa); A7 em `packages/core/test/adminSuspensao.test.ts` e no Chromium (390 e 1366 px, Supabase simulado).
- [x] **(b) Instância na Evolution** — `apps/worker/src/admin/instancia.ts` + rota de excluir. B1–B5 em `apps/worker/test/admin.test.ts` (Evolution de mentira no nível HTTP). B6: Privacidade §8 e §4, Termos §10, `VERSAO_TERMOS = '2026-11-16'`, migration `0023_termos_versao_2026_11_16.sql`; `packages/core/test/legal.test.ts` lê a 0023.
- [x] **(c) Clique do botão** — migration `0022_clique_botao_pagina_ponte.sql` (`link_clicks.kind`). C1 no SQL; C2–C6 em `apps/worker/test/paginasPonte.test.ts` e `links.test.ts`; tela conferida no Chromium com worker simulado.
- **Mutações (todas acusadas):** 5 no SQL da 0021; 1 no core (`situacaoDaConta`); 7 no worker e 4 no SQL da 0022; 11 no worker da exclusão; 6 na versão dos termos (4 no core, 3 delas também no SQL, 1 só no SQL).
- **Trava nova:** a impressão digital (SHA-256) dos três textos legais fica presa à versão em `legal.test.ts`. Mudar o texto sem trocar a data e a migration falha o teste.
- **Ordem do deploy (importa):** migrations 0021, 0022 e 0023 → worker → painel. Worker novo sem a 0022 perde cliques e a lista de links dá erro; painel novo sem a 0023 cadastra sem aceite gravado.
- **Decisões tomadas aqui (contestáveis):**
  - Evolution falhou → a conta é excluída mesmo assim. Travar a exclusão deixaria os dados do banco reféns da Evolution; o preço é uma instância órfã, registrada com nome e erro.
  - `/entrar` de link **sem** página ponte não grava clique de botão (não existe botão).
  - A versão `2026-11-14` continua aceita pelo gatilho (aba antiga aberta registra o texto que a pessoa leu).
  - O motivo da suspensão não aparece para o usuário (o navegador não consegue lê-lo).
- **Limites (honesto):**
  - O login da conta suspensa continua funcionando no Supabase Auth; ela vê só o aviso. Bloquear o login exigiria banir os usuários no Auth (por usuário, não por conta) e não foi feito.
  - Conta suspensa ainda lê o que não passa por `is_member`: o próprio vínculo, o próprio perfil, `plans` e a própria linha de `platform_admins`.
  - Enquanto a conta carrega, o painel abre por um instante antes da tela "Conta suspensa" (as consultas voltam vazias). Vem de `RequireAuth` liberar a tela durante o carregamento; não mexi.
  - Usuário membro de duas contas com a primeira suspensa vê "Conta suspensa" (painel e worker escolhem a primeira conta por `account_id`).
  - Depois do `DELETE` na Evolution o worker não confere se a instância sumiu (a Evolution apaga em segundo plano).
  - Cliques de botão anteriores ao deploy não existem; o número começa do zero. Visita e clique não são pessoas únicas.
  - Produção roda Postgres 17; o teste local rodou em Postgres 16.


## Item 3: Campanhas sem Meta (16/11/2026)

**Respostas do dono antes do código (16/11):**
1. A campanha vincula **grupos de WhatsApp** (destinos), não grupo de disparo: é o que o Monitoramento mede.
2. Duas campanhas no mesmo grupo em dias que se cruzam: cada uma mostra **todas** as entradas do grupo, com **aviso** nomeando as outras. Sem divisão inventada.
3. Gasto em **lançamentos mistos**: valor com dia opcional. Com dia, entra na tabela diária; sem dia, vale para o período todo.

Assumido sem pergunta (contestável): início e fim obrigatórios e inclusivos, dia em horário de Brasília; campanha de no máximo 366 dias; sem entradas ou sem gasto o custo aparece como "—", nunca R$ 0,00; a tela segue atrás do recurso `campanhas`.

**O número não é atribuição.** Entrada em grupo de WhatsApp não carrega a origem. "Custo por entrada" = gasto ÷ entradas do grupo no período, venha a pessoa do anúncio ou não. O link também não sabe para qual grupo manda (destino é URL desde a Fase 9A): o vínculo link ↔ grupo é declarado pelo dono e o sistema não confere.

**Critérios de aceite (escritos antes do código).**

(D) Banco — migration 0024
- D1. `campaign_spend` (nova): RLS ligada, leitura só para membro via `private.is_member`, navegador sem insert/update/delete/truncate. Conta B não lê gasto da A; `anon` não lê nada.
- D2. `amount_cents` é `integer` e > 0: zero e negativo são recusados pelo banco.
- D3. `campaigns` (existe desde a 0001 com escrita liberada ao navegador): passa a leitura só para membro via `private.is_member`, sem escrita do navegador (o worker confere que link e grupos são da conta; RLS não consegue conferir um `uuid[]`). `ends_on < starts_on` é recusado.
- D4. Excluir a campanha apaga os lançamentos dela.
- D5. Roda duas vezes sem erro.

(C) Cálculo — `packages/core`, puro
- C1. Janela: 00:00 de Brasília do primeiro dia (inclusive) até 00:00 de Brasília do dia seguinte ao último (exclusive). 23:59:59 do último dia conta; 00:00:00 do dia seguinte não; 23:59:59 da véspera do início não.
- C2. Campanha em andamento: a série vai só até hoje (Brasília). Campanha que ainda não começou: nenhum dia, tudo zero.
- C3. Gasto total é soma de inteiros em centavos (R$ 0,10 + R$ 0,20 = 30 centavos exatos). Lançamento que não é inteiro positivo é recusado.
- C4. Custo por entrada = gasto ÷ entradas, arredondado ao centavo. Sem entradas → `null` com motivo `sem_entradas`; sem gasto → `null` com motivo `sem_gasto`. Nunca 0, `Infinity` nem `NaN`.
- C5. Série diária: visitas, cliques no botão e entradas por dia de Brasília. Gasto e custo do dia só existem quando **todo** lançamento tem dia; com um lançamento sem dia, ficam `null` em todos os dias.
- C6. Texto → centavos sem float: `12,34` → 1234; `1.234,56` → 123456; `12` → 1200; `12.5` → 1250. Recusa vazio, letras, negativo, zero, três casas decimais e `1,234`.
- C7. Sobreposição: outra campanha com pelo menos um grupo em comum **e** pelo menos um dia em comum gera aviso com o nome dela e os grupos. Termina no dia X e a outra começa no dia X: sobrepõe. Sem grupo ou sem dia em comum: nada.
- C8. Monitoramento incompleto: grupo cujo primeiro evento gravado é depois do início da campanha (ou que não tem evento nenhum) gera aviso com a data.
- C9. Validação: nome de 1 a 80 caracteres; início e fim obrigatórios e datas que existem (30/02 não); fim ≥ início; no máximo 366 dias; link obrigatório; de 1 a 20 grupos, sem repetir.

(R) Rotas — worker
- R1. Criar e editar exigem link **da conta** e grupos de **WhatsApp da conta**. Destino de Telegram, link ou grupo de outra conta: recusado, sem gravar.
- R2. Cliques: só `kind = 'visita'`, sem robôs, do link vinculado, na janela. Clique do botão (`kind = 'botao'`) aparece separado. Clique de outro link e clique fora da janela não entram.
- R3. Entradas: só `action = 'entrou'`, dos grupos vinculados, na janela. Saída, outro grupo, fora da janela e grupo de outra conta não entram.
- R4. Lançar gasto: `amount_cents` inteiro de 1 a 10.000.000 (R$ 100 mil); dia opcional, dentro do período e não no futuro. Número quebrado, texto, zero, negativo, dia fora do período ou futuro: recusado.
- R5. Isolamento: a conta B não lista, não abre, não edita, não exclui, não lança nem apaga gasto de campanha da A (404, nada muda).
- R6. Mudar o período deixando lançamento datado de fora: recusado, dizendo o dia.
- R7. Plano sem `campanhas`: criar, editar e lançar gasto dão 403; listar, abrir e excluir continuam.
- R8. Link excluído depois: a campanha continua, cliques viram `null` (a tela diz "link excluído"), entradas e custo seguem. Grupo excluído depois: sai da conta das entradas e a resposta diz quantos sumiram.
- R9. Limites: 100 campanhas por conta, 400 lançamentos por campanha.

(T) Tela
- T1. Aviso de estimativa visível na lista e no detalhe, sem precisar clicar. O texto diz "estimativa" e não promete "custo real"; o subtítulo antigo ("custo por entrada real") e a explicação da ajuda saem.
- T2. Sem entradas: "—" e "sem entradas no período". Sem gasto: "—" e "sem gasto lançado".
- T3. Visitas e cliques no botão em números separados.
- T4. Aviso de sobreposição e de monitoramento incompleto aparecem no detalhe.
- T5. 390 px e 1366 px sem rolagem lateral.

Prova exigida: teste automatizado por critério e mutação (bug de propósito, teste falhando).

**Feito (16/11/2026; código e testes; nada conferido ao vivo).**

- [x] **(D) Banco** — `supabase/migrations/0024_campanhas.sql`. `campaigns` perde a policy `membro_campaigns` (FOR ALL, da 0001) e a escrita do navegador; ganha `leitura_campaigns` e o check de período. `campaign_spend` nova, com RLS, `private.is_member` e revoke na mesma migration. D1–D5 em `supabase/tests/02_testes_rls.sql`.
- [x] **(C) Cálculo** — `packages/core/src/campanhas.ts`; C1–C9 em `packages/core/test/campanhas.test.ts` (32 testes).
- [x] **(R) Rotas** — `apps/worker/src/campanhas/rotas.ts` e `dbCampanhas.ts`; R1–R9 em `apps/worker/test/campanhas.test.ts` (22 testes, banco em memória sem RLS: a consulta que esquecer a conta enxerga a linha da outra).
- [x] **(T) Tela** — `apps/web/src/pages/Campanhas.tsx`; ajuda da página reescrita (`explicacoes.ts`). T1–T5 conferidos no Chromium em 390 e 1366 px por `scripts/conferir-tela-campanhas.cjs` (Supabase simulado; worker de verdade com banco em memória). **Esse roteiro não roda no `pnpm test`**: precisa de Chromium e de dois processos no ar.
- **Mutações:** 50 acusadas (20 no core, 16 no worker, 9 no SQL, 5 na tela). **3 sobreviveram, de propósito testadas e relatadas:** tirar o `account_id` da consulta de entradas (os grupos consultados já são filtrados pela conta antes), e tirar o limite de data das consultas de cliques e de entradas (o core filtra a janela de novo). São filtros redundantes; ficam como segunda barreira e como economia de leitura no banco, mas nenhum teste falha sem eles.
- **Ordem do deploy (importa):** migration 0024 → worker → painel. Worker novo sem a 0024 dá erro em toda rota de campanha (`campaign_spend` não existe). Painel novo com worker antigo mostra "rota não encontrada" em `/campanhas`.
- **Decisões tomadas aqui (contestáveis):**
  - Início **e** fim obrigatórios, até 366 dias. Campanha "sem data de fim" não existe: estenda o fim.
  - Vários lançamentos no mesmo dia somam (não há edição: apaga e lança de novo).
  - Dia de gasto no futuro é recusado.
  - "Monitoramento incompleto" só avisa quando o primeiro evento gravado do grupo é de um dia **posterior** ao primeiro dia da campanha (ou não existe evento). Evento no próprio primeiro dia não avisa.
  - Entradas contam eventos, como no Monitoramento: quem saiu e voltou conta duas vezes.
  - `meta_campaign_id` continua na tabela, sem uso.
  - Excluir campanha, listar e abrir não exigem o plano (quem baixou de plano consegue limpar), como em Links.
- **Limites (honesto):**
  - **Não é atribuição** (ver o topo deste item). Grupo que cresce sozinho faz qualquer campanha parecer barata.
  - O sistema não confere se o link aponta para os grupos marcados.
  - Entradas só existem enquanto o WhatsApp estava conectado e o webhook gravando. O aviso de monitoramento incompleto pega o começo tardio; **não pega buraco no meio** (WhatsApp caiu dois dias durante a campanha).
  - Cliques do botão só existem desde o deploy da 0022.
  - Acima de 20 mil cliques ou 20 mil entradas no período a tela avisa e mostra um piso.
  - A lista faz 4 consultas por campanha (até 400 com 100 campanhas). Aceitável para uma conta; rever antes de vender.
  - Campanhas de Telegram não existem: o Monitoramento não mede Telegram.
  - Produção roda Postgres 17; o teste local rodou em Postgres 16.

**Proposta (NÃO implementada; aguarda o dono): destino das telas Meta Ads e Visão Business.** Ver o PR e `docs/ESTADO-2026-11-16.md`.


## Item 4a: Licenças de acesso (venda manual) — 16/11/2026

Sem cobrança automática e sem cadastro público: o dono vende por fora (WhatsApp), gera uma licença no painel e entrega ao cliente. A licença vale um plano por N dias. Cobrança (Mercado Pago) continua sendo o item 4b.

**Decisões que mudam o pedido (contestáveis):**
- **Formato `IF-XXXXX-XXXXX-XXXXX-XXXXX` (4 grupos de 5), não 4 de 4.** Alfabeto sem ambíguos (sem `0 O 1 I L`) tem 31 símbolos; 16 caracteres dão 79,3 bits, **abaixo do mínimo de 80 pedido**. Com 20 caracteres: 99,1 bits.
- **Coluna nova `accounts.plan_expires_on` (date, dia de Brasília), separada de `trial_ends_at` e `plan_renews_at`.** `trial_ends_at` existe desde a 0001 e **nenhum código o aplica** (teste grátis nunca expirou); `plan_renews_at` nunca foi usada. Reaproveitar misturaria "fim do teste" com "fim do plano pago". Efeito colateral aceito: o teste gratuito continua sem expirar; só conta com `plan_expires_on` preenchido vence.
- **Chave do HMAC própria (`LICENSE_HMAC_KEY`, ≥ 32 caracteres), não a `CREDENTIALS_KEY`.** Uma chave por finalidade. Sem ela as rotas de licença respondem 503 e o resto do worker sobe normal.
- **"Dias" = último dia de acesso é `base + dias`** (base = hoje, ou o vencimento se ele ainda não passou). Licença de 30 dias comprada hoje, dia 16, vale até o dia 46 (inclusive).
- **Licença de plano diferente na renovação troca o plano da conta** (e soma os dias). Consequência: licença Premium sobre uma conta Básica com 20 dias restantes dá Premium pelos 20 dias + os da licença. Alternativa mais dura (contar a partir de hoje quando o plano muda) perderia dias já pagos pelo cliente.
- **Planos vendáveis por licença: `basico`, `profissional`, `premium`.** `trial`, `cortesia` e `owner` não têm sentido numa licença.
- **Achado corrigido junto:** transmissões agendadas e convites automáticos **nunca checaram conta suspensa** (só `executarRodada` checava). A trava nova cobre suspensa e bloqueada nos dois.
- **Fica funcionando para conta bloqueada:** redirecionador público de links e webhooks de entrada (Telegram/Evolution). Não são disparo. Monitoramento (leitura de participantes) também não é disparo e não foi tocado.

**Critérios de aceite (escritos antes do código).**

(L) Licença — `packages/core`, puro
- L1. Alfabeto de 31 símbolos sem `0 O 1 I L`; 20 caracteres; `LICENCA_BITS` ≥ 80 (o teste calcula `20·log2(31)`, não confia na constante).
- L2. Formato `IF-` + 4 grupos de 5. O gerador recebe a fonte de bytes e **descarta byte ≥ 248** (sem viés de módulo): o teste alimenta 248..255 e confere que são ignorados e que 0..247 mapeiam uniformemente (cada símbolo exatamente 8 vezes).
- L3. Normalização: aceita minúsculas, espaços, hífens e traços de outros tipos, ou sem hífen; devolve a forma canônica. Recusa tamanho errado, caractere fora do alfabeto, texto vazio e não-string.

(E) Estado — `packages/core`, puro, dia de Brasília
- E1. `hoje ≤ vencimento` → `ativa`. `vencimento + 1` a `vencimento + 7` → `carencia`. `vencimento + 8` em diante → `bloqueada`. Testado em cada limite (véspera, dia, +1, +7, +8).
- E2. `diasRestantes` na carência = `7 − dias depois` (último dia de carência = 0); na ativa `null`.
- E3. Sem vencimento (`null`/ausente) → `ativa` sem prazo. Plano `owner` ou `cortesia` → sem prazo **mesmo com data preenchida**. Data malformada → `bloqueada` (nunca acesso grátis por defeito).
- E4. Virada de dia em Brasília: 23:59:59 BRT ainda é o dia; 00:00:00 BRT é o seguinte (testado com instantes UTC).
- E5. Renovação: sem vencimento → `hoje + dias`; vencimento ≥ hoje → `vencimento + dias`; vencimento < hoje (carência ou bloqueada) → `hoje + dias`. Virada de mês, de ano e 29/02/2028.
- E6. Validação do corpo de "gerar": plano vendável, dias inteiros de 1 a 730, validade do resgate `AAAA-MM-DD` de hoje até hoje+365, rótulo de 1 a 80 caracteres sem as pontas.

(B) Banco — migration 0025
- B1. `license_keys`: RLS ligada, **sem policy**, `revoke all` de `anon` e `authenticated` na mesma migration. `authenticated` fazendo `select` recebe **permissão negada** (não "0 linhas"); `anon` idem; `service_role` lê e grava.
- B2. Só o hash: `key_hash` é hex de 64 caracteres, único; nenhuma coluna guarda o texto.
- B3. Checks: plano vendável, dias 1–730, rótulo 1–80, `redeemed_account_id` só com `redeemed_at`, **não pode ser revogada e resgatada ao mesmo tempo**.
- B4. **Uso único com concorrência real:** duas sessões do Postgres rodam ao mesmo tempo `update … where redeemed_at is null returning`; exatamente uma devolve linha.
- B5. `accounts.plan_expires_on date` anulável; check: `owner` e `cortesia` não podem ter data. Contas existentes ficam nulas. O navegador (`authenticated`) não consegue alterá-la.
- B6. Excluir a conta mantém a licença (`redeemed_account_id` vira nulo).
- B7. `handle_new_user` não muda. Roda duas vezes sem erro.

(R) Resgate — worker
- R1. **Público** `POST /licencas/cadastro { licenca, email, senha, nome?, aceitouTermos }`: valida e-mail, senha e aceite **antes** de tocar na licença. Sem aceite → 400 e a licença continua disponível.
- R2. Sucesso: usuário criado pela admin API com `terms_version = VERSAO_TERMOS` nos metadados; conta recebe o plano da licença e `plan_expires_on = hoje + dias`; licença fica com `redeemed_at` e conta; `terms_acceptances` tem a linha (o worker confere e grava se o gatilho não gravou); `admin_log` registra `resgatar_licenca` (id da licença, sem o texto). A resposta não traz licença, hash nem senha.
- R3. Falha ao criar o usuário (e-mail já existe, senha fraca, Auth fora do ar) → a licença **volta a ficar disponível**.
- R4. Licença inválida, mal formada, usada, revogada ou expirada → **a mesma resposta, byte a byte** (mesmo status e corpo).
- R5. **Resgate duplo simultâneo** da mesma licença (`Promise.all`): exatamente 1 sucesso e 1 conta criada; o outro recebe a resposta genérica.
- R6. **Autenticado** `POST /assinatura/resgatar { licenca }`: renova pela regra E5, troca o plano pelo da licença, funciona para conta ativa, em carência e bloqueada. Conta `owner`/`cortesia` → recusa **sem consumir** a licença.
- R7. Duas licenças diferentes resgatadas ao mesmo tempo na mesma conta: **os dias das duas somam** (sem perda por escrita concorrente).
- R8. Limite de tentativas (acertos e erros contam): **10 por IP e 5 por licença digitada, a cada 15 minutos**; a 11ª/6ª → 429 sem consumir nada; a janela volta a abrir. Autenticado: também 10 por conta. Em memória, um processo só (ver limites).
- R9. **A licença nunca aparece em log** (texto digitado, forma canônica e hash), em nenhum dos fluxos acima, inclusive com erro. `redigirTexto` ganha a regra do formato como segunda barreira.
- R10. Sem `LICENSE_HMAC_KEY` → as rotas de licença respondem 503; o worker sobe.

(A) Administração
- A1. Só administrador da plataforma (403 para os demais).
- A2. **Gerar** `{ plano, dias, valida_ate, rotulo }`: a resposta traz a licença **uma vez**; a linha guarda só o hash; `admin_log` `gerar_licenca` sem o texto.
- A3. **Listar** com status (`disponivel`, `usada`, `revogada`, `expirada`), rótulo, plano, dias, validade, datas e **quem usou** (nome da conta e e-mail). Nenhum campo da resposta contém a licença nem o hash (o teste varre o JSON).
- A4. **Revogar** só se não usada: usada → 409; já revogada → 409; expirada e não usada pode. Revogar e resgatar ao mesmo tempo: exatamente um ganha.
- A5. **Ajustar vencimento à mão** `{ vencimento: 'AAAA-MM-DD' | null }`: recusa conta `owner`, `cortesia` e de administrador; data entre hoje−365 e hoje+1100; `admin_log` `ajustar_vencimento` com de/para.
- A6. Lista de contas passa a trazer vencimento e situação da assinatura.

(W) Bloqueio — worker
- W1. Conta `bloqueada`: toda rota do painel responde 403 `{ ok:false, bloqueada:true }`, **exceto** `GET /assinatura` e `POST /assinatura/resgatar`. Ativa e carência passam.
- W2. `GET /assinatura` devolve estado, vencimento, dias restantes e nome do plano (nos três estados).
- W3. `executarRodada` (agenda **e** manual) de conta bloqueada não inicia: sem busca, sem envio, sem linha de rodada. Em carência roda.
- W4. O agendador não enfileira rodada de conta bloqueada, e segue enfileirando as das outras contas.
- W5. Transmissão agendada vencida e convite devido de conta **bloqueada ou suspensa** não saem (a transmissão continua `agendada`, a vaga do convite não é reivindicada); os de outras contas saem.
- W6. Renovar desbloqueia na requisição seguinte.

(T) Tela
- T1. Carência: faixa no topo com "faltam N dias" (0 = último dia), contato do suporte e campo para colar a licença.
- T2. Bloqueada: tela "Assinatura vencida" com o WhatsApp (24) 99951-2371, campo da licença e Sair; dados preservados.
- T3. Cadastro pede licença, e-mail, senha e aceite; não chama `signUp` do Supabase (cadastro público continua desligado).
- T4. Admin: gerar (mostra uma vez, com aviso e botão copiar), listar, revogar, ajustar vencimento.
- T5. 390 px e 1366 px sem rolagem lateral.

**Mutações exigidas (bug de propósito, teste tem de falhar):** limites 7/8 e 0/1 dias; `redeemed_at is null` do resgate e do SQL; resgate em duas etapas (ler e depois gravar); descarte de byte ≥ 248; tamanho da licença; limite por IP e por licença; renovação sem base no vencimento; allowlist do bloqueio; trava na rodada, no agendador, na transmissão e no convite; licença no log.

**Não dá para provar aqui (declarado antes):** Supabase Auth real (`createUser` com metadados), Postgres 17 (o teste é em 16), concorrência por HTTP/PostgREST de verdade, `X-Real-IP` atrás do Nginx Proxy Manager, limite de tentativas com mais de um processo, fluxo de ponta a ponta no painel publicado.

**Feito (16/11/2026; código e testes; nada conferido ao vivo no Supabase nem na VPS).**

- [x] **(L)(E) Core** — `packages/core/src/licenca.ts` e `assinatura.ts`; testes em `test/licenca.test.ts` e `test/assinatura.test.ts` (41 testes).
- [x] **(B) Banco** — `supabase/migrations/0025_licencas_acesso.sql`; B1–B3, B5–B7 em `supabase/tests/02_testes_rls.sql`; B4 (concorrência real, duas sessões) em `supabase/tests/03_licenca_concorrencia.sh`.
- [x] **(R)(A)(W) Worker** — `apps/worker/src/licencas/`, `admin/licencas.ts`, `assinatura.ts`, trava em `conta.ts`, `automacoes/rodada.ts`, `automacoes/agendador.ts`, `transmissao/servico.ts`, `convite/servico.ts`; testes em `test/licencas.test.ts` (46) e `test/assinaturaDisparo.test.ts` (12).
- [x] **(T) Painel** — cadastro por licença, faixa de carência, tela "Assinatura vencida", administração de licenças e vencimento; conferido no Chromium em 390 e 1366 px por `scripts/conferir-telas-licencas.cjs` (worker de verdade com banco em memória; Supabase simulado).
- [x] `LICENSE_HMAC_KEY` em `deploy/vps/.env.example`; operação em `docs/ADMINISTRACAO.md`; deploy em `docs/DEPLOY-VPS.md` (seção 16).

**Provado.**
- Core 667 testes; worker 964 (1 pulado: o de integração do pg-boss); typecheck dos quatro pacotes e build do painel passam.
- SQL em Postgres 16 local: `02_testes_rls.sql` termina em `RLS OK` com as 25 migrations; a 0025 roda duas vezes; `03_licenca_concorrencia.sh`: em 40 rodadas de resgate duplo, 1 rodada com a primeira sessão segurando a linha e 40 de resgatar × revogar, **sempre exatamente um vencedor**.
- **Mutação (bug de propósito):** 25 no core, 12 no SQL e cerca de 55 no worker (contagem à mão; os roteiros de mutação não estão no repositório), **todas acusadas depois de fechar 5 lacunas de teste** que a própria mutação achou (fim do teste não limpo na renovação; renovação que falha não devolver a licença; log da falha de ativação; convite de conta bloqueada na frente da lista; ajuste de vencimento em conta de administrador). Duas não acusam e não são lacuna: no core, `vencimento > hoje` no lugar de `>=` dá a mesma data (equivalente); no worker, pôr a licença no log de "usuário sem conta" só é visível se a segunda barreira (`redigirTexto`) também cair, e com as duas derrubadas o teste falha.
- No Chromium: gerar (aparece uma vez e some), revogar, cadastro com e sem aceite, licença inválida (mensagem genérica), faixa com "Faltam 4 dias", renovar a partir de hoje na carência (16/11 + 30 dias = 16/12), tela vencida com o WhatsApp, desbloqueio sem recarregar a página. Isso achou um defeito: a faixa sumia ao renovar e levava a confirmação junto (corrigido: barra de confirmação no painel).

**Ordem do deploy (importa):** migration 0025 → `LICENSE_HMAC_KEY` no `.env` da VPS → worker → painel. **Worker novo sem a 0025 derruba o painel inteiro** (toda rota lê `accounts.plan_expires_on`); o painel novo com worker antigo mostra o cadastro falhando e a faixa nunca aparece.

**Decisões tomadas aqui (contestáveis) além das do topo:**
- Conta sem `plan_expires_on` **nunca vence** (inclui toda conta que já existe e o teste gratuito). **Quem já paga hoje precisa ter o vencimento ajustado à mão** em Administração → Vencimento, senão nunca expira.
- Licença que falha no meio (Auth recusou) é **devolvida**; se o usuário foi criado e a ativação do plano falha depois, a licença **fica usada** e o cliente é mandado ao suporte (liberar à mão: SQL em `docs/ADMINISTRACAO.md`). Devolver nesse ponto poderia dar dois acessos pela mesma licença.
- Revogar licença **usada** é recusado (como pedido). Para cortar o acesso de quem já usou: Suspender ou ajustar o vencimento.
- Transmissão agendada que venceu durante o bloqueio **sai na hora** quando a conta renova (não é cancelada). O convite não gasta a vaga da hora enquanto a conta está bloqueada.
- Redirecionador de links, webhooks e Monitoramento seguem funcionando para conta bloqueada (não são disparo).

**Limites (honesto):**
- **Limite de tentativas em memória**, um processo só: reiniciar o worker zera os contadores. O IP vem de `X-Real-IP` (Nginx Proxy Manager); se o worker ficar alcançável sem o proxy, o cabeçalho é falsificável e o limite **por IP** cai (o **por licença** e o **por conta** continuam). Sem CAPTCHA.
- O cadastro revela "e-mail já existe" (409), mas só a quem digitou uma licença **válida**.
- Resgate: se o worker cair entre reivindicar a licença e criar a conta, a licença fica "usada" sem conta (só se vê na lista; liberar à mão).
- `GET /admin/licencas` lê os usuários do Auth (até 10 mil) quando há licença usada; igual à lista de contas.
- **Os Termos e o Contato não falam de vencimento, carência de 7 dias, bloqueio nem renovação.** Texto novo exige `VERSAO_TERMOS` nova + migration 0026 (regra da 0020) e o teste de impressão digital acusa. Não mexi. Resolver antes de vender de verdade.
- `validarCadastro` (core, com testes) ficou sem uso no painel: o cadastro agora usa `validarCadastroComLicenca`.
- Produção roda Postgres 17; os testes SQL foram em 16.
- Meta Ads / Visão Business: a decisão do item 3 continua pendente.


## Item 4b: Termos, Privacidade e Contato com vencimento, carência e renovação — 16/11/2026

Os textos legais passam a descrever a licença de acesso (item 4a). Nova `VERSAO_TERMOS` = `2026-11-17` (a `2026-11-16` já existe) e migration `0026`.

**O que contesto no pedido (antes de escrever):**
- **"Não duplicar" não basta: há trechos que o item 4a tornou falsos e precisam ser trocados, não só acrescentados.** Termos §7 diz "a conta nova começa no teste gratuito" e "hoje não há cobrança pelo painel" (hoje o cadastro é só por licença); Contato diz "nenhum plano pago está à venda, não existe valor a devolver" e que a regra de reembolso "será publicada antes da venda"; Termos §10 fala em "ficar sem pagamento quando houver cobrança"; Termos §3 já tem "não revenda nem empreste o acesso" (vira o item de licença pessoal, sem repetir). Deixar os dois textos lado a lado seria contrato contraditório.
- **Reembolso "7 dias a partir do resgate":** o CDC (art. 49) conta da contratação **ou do recebimento do serviço**; resgate como início é defensável e mais favorável ao cliente, **mas licença comprada e nunca resgatada não tem prazo correndo** (a validade do resgate chega a 365 dias). O texto segue o pedido; o ponto fica registrado como risco.
- **Reembolso não diz o que acontece com o acesso** (reembolsada = acesso encerrado?). Não vou inventar a regra no texto; fica pendência do dono.
- **"Sem e-mail" × Decreto 7.962/2013, art. 2º:** o decreto pede também **endereço eletrônico**. Hoje o único contato é WhatsApp (decisão do dono, 14/11). Registrado na pendência do fornecedor.
- **Bloqueado não é "tudo parado":** pelo item 4a, redirecionador de links, webhooks e Monitoramento seguem funcionando em conta bloqueada. O texto pedido diz "nenhum envio automático ou agendado" (verdade) e não menciona isso. Não vou acrescentar o que não foi pedido; fica registrado.

**Critérios de aceite (escritos antes do código).**

(V) Versão e migration
- V1. `VERSAO_TERMOS = '2026-11-17'`, formato `AAAA-MM-DD`, data real.
- V2. Migration `0026_termos_versao_2026_11_17.sql` recria `handle_new_user` **com o mesmo corpo da 0023** e a lista `versoes_conhecidas` = `2026-11-14`, `2026-11-16`, `2026-11-17` (nenhuma sai). `create or replace` mantém o `revoke execute` da 0004 (testado). Roda duas vezes.
- V3. `legal.test.ts` passa a ler a 0026 como "migration mais nova", compara com a 0023 (nada sai da lista, a atual é a maior), e a impressão digital dos três textos é atualizada junto com a versão.
- V4. SQL (`02_testes_rls.sql`): cadastro com `terms_version = '2026-11-17'` grava o aceite com a hora do servidor; as versões anteriores continuam gravando; `2099-01-01` continua sem gravar; `handle_new_user` segue sem `execute` para `anon` e `authenticated`.

(T) Textos (três arquivos em `apps/web/src/legal/`)
- T1. **Licença pessoal:** acesso pessoal, de uso único e intransferível; proibido compartilhar login ou revender o acesso; conta com uso abusivo ou que viole os termos pode ser suspensa. Sem repetir o aviso de banimento do WhatsApp nem o de preço errado (já existem; o teste conta 1 ocorrência de cada).
- T2. **Prazo:** dias do plano contratado, contados do resgate; sem renovação automática e sem cobrança recorrente; o último dia vale até o fim do dia no horário de Brasília (como o código faz).
- T3. **Vencimento:** 7 dias de carência (tudo funciona, painel mostra aviso); passada a carência, acesso bloqueado: nenhum envio automático ou agendado, painel só mostra a situação e aceita nova licença; dados preservados e excluídos só a pedido do titular.
- T4. **Renovação:** nova licença soma os dias ao vencimento, ou conta a partir de hoje se já venceu; de outro plano, a conta passa para o plano dessa licença.
- T5. **Reembolso:** 7 dias corridos a partir do resgate, art. 49 do CDC, devolução do valor pago; pedido pelo WhatsApp (24) 99951-2371.
- T6. **Privacidade:** guarda a data de vencimento e o registro de resgate da licença (que licença, quando, por qual conta; **só uma versão embaralhada do código, nunca o código**), para controle de acesso; esse registro **fica depois da exclusão da conta** (a conta some do registro, o resto fica); atendimento ao titular pelo WhatsApp.
- T7. **Sem contradição:** o texto antigo que a licença tornou falso é trocado (lista acima); nenhuma frase diz "hoje não há cobrança", "teste gratuito ao criar a conta" ou "regra será publicada".
- T8. **Teste:** os três textos citam "7 dias de carência"/"carência de 7 dias", "7 dias" de reembolso e o WhatsApp `(24) 99951-2371`; nenhum tem endereço de e-mail (regex) nem `mailto`; todo "email" do Contato aparece só na negação "Não há atendimento por email"; nenhum `[PREENCHER]`; a frase do banimento do WhatsApp e a do preço errado aparecem **uma vez** em todo o conjunto. Os testes antigos (links internos, leitor de Markdown, só o telefone da empresa) continuam passando.

(F) Fornecedor
- F1. Os textos têm **nome completo e cidade/UF**. **Faltam CPF, endereço físico completo e endereço eletrônico.** Não invento. Registrado abaixo como pendência que **bloqueia a venda**.
- F2. Aceite para contas antigas: **não implementado**, registrado como pendência.

**Não dá para provar aqui (declarado antes):** a 0026 no Supabase real (Postgres 17; o teste local é em 16); cadastro real pelo Auth gravando `2026-11-17`; as telas `/termos`, `/privacidade`, `/contato` publicadas; que o texto está **juridicamente** correto (não revisado por advogado).

**Feito (16/11/2026; texto e testes; nada conferido ao vivo).**

- [x] **(V)** `VERSAO_TERMOS = '2026-11-17'`; migration `0026_termos_versao_2026_11_17.sql` (corpo da 0023, lista com as três versões; roda duas vezes); `legal.test.ts` lê a 0026 como a mais nova e a 0023 como a anterior; impressão digital dos três textos atualizada.
- [x] **(T)** Termos (itens 3, 7, 8 e 10), Contato (Cancelamento e Reembolso, que perderam o "hoje não há cobrança") e Privacidade (itens 2 e 8) reescritos com licença pessoal, prazo, carência de 7 dias, bloqueio, renovação, reembolso de 7 dias corridos a partir do resgate e o registro da licença. Texto antigo que a licença tornou falso **foi trocado**, não só acrescentado (ver o topo desta seção).
- [x] **Provas:** core 681 testes (14 novos); worker 964 (1 pulado) e typecheck dos quatro pacotes e build do painel passam; SQL em Postgres 16 local: `02_testes_rls.sql` termina em `RLS OK` com as 26 migrations, a 0026 roda duas vezes, e o cadastro com `2026-11-17` grava o aceite com a hora do servidor (mesmo forjando `accepted_at`) sem tirar as versões antigas. Mutações: 11 nos textos/versão/migration e 2 no SQL, todas acusadas.
- Testado no texto: 7 dias de carência (preso a `DIAS_CARENCIA` do core), 7 dias corridos de reembolso e o WhatsApp nos **três** documentos; nenhum endereço de e-mail nem `mailto`; "email" só em usos listados no teste; nenhum `[PREENCHER]`; texto antigo sumiu; banimento do WhatsApp, API do Mercado Livre e informação errada das lojas aparecem **uma vez só**; o exemplo "30 dias de 16/11 vão até 16/12" é conferido contra `novoVencimento`.

### PENDÊNCIA QUE BLOQUEIA A VENDA: identificação do fornecedor (Decreto 7.962/2013, art. 2º)

Os três textos identificam o fornecedor só por **nome completo** (Guilherme de Souza Oliveira Soares), **pessoa física** e **cidade/UF** (Engenheiro Paulo de Frontin/RJ). **Falta, e não foi inventado:**
1. **CPF** do fornecedor (ou CNPJ, se abrir empresa);
2. **endereço físico completo** (rua, número, bairro, CEP) — cidade/UF não bastam;
3. **endereço eletrônico**: o decreto pede também; hoje o único canal é o WhatsApp, por decisão do dono (14/11). Decidir se o WhatsApp basta (risco jurídico: o decreto fala em "endereço eletrônico" e a prática é e-mail) ou se entra um e-mail só para fins legais.

Preencher muda os textos: **nova `VERSAO_TERMOS` + migration 0027** (regra da 0020). Fazer junto com a próxima mudança de texto, para não gastar duas versões.

### Pendência: aceite para contas antigas (NÃO implementado, por pedido)

Não existe tela pedindo o aceite a quem já tem conta, nem novo aceite quando a versão muda. Contas criadas até `2026-11-16` aceitaram um texto **sem** carência, bloqueio e renovação; a regra nova passa a valer para elas sem nenhum aceite gravado da versão `2026-11-17`. Quem se cadastra por licença grava `2026-11-17`. Resolver antes de aplicar o bloqueio por vencimento a contas que já pagam (é o que prende o "Ajustar vencimento" do item 4a).

### O que contesto e fica registrado (decisões do dono pendentes)

- **Reembolso "a partir do resgate":** licença comprada e **nunca resgatada** não tem prazo correndo (a validade do resgate vai até 365 dias). Mais favorável ao cliente que o CDC, que conta da contratação ou do recebimento.
- **Reembolso e acesso:** o texto não diz que a licença reembolsada encerra o acesso. Hoje o sistema não tem a ação "reembolsar" (revogar licença usada é recusado; só suspender ou ajustar o vencimento). Regra a definir **e** botão, ou o dono faz à mão.
- **Depois dos 7 dias:** nenhuma regra de reembolso foi escrita (a frase "será publicada" foi removida). Vale só o que a lei garante.
- **Renovação com plano menor:** a regra pedida troca o plano mesmo para **menor** (Básico colado sobre Premium com dias sobrando rebaixa a conta e os dias restantes passam a valer no plano menor). O texto diz isso com todas as letras ("inclusive quando ele for menor"). Alternativa: recusar rebaixamento enquanto houver dias.
- **Bloqueada não é tudo parado:** redirecionador de links, webhooks e **Monitoramento continuam registrando** cliques e entradas/saídas de grupo em conta bloqueada (decisão do 4a). O texto diz só que não há envio automático ou agendado, o que é verdade, mas não fala disso. Dados de terceiros continuam sendo coletados para quem não paga; decidir se para ou se o texto passa a dizer.
- **Dados "só excluídos a pedido":** conta bloqueada para sempre guarda dados para sempre. Coerente com a Privacidade ("enquanto a conta existir"), mas a LGPD (art. 15/16) pede fim do tratamento quando a finalidade acaba; sem prazo máximo no texto.
- **Rótulo da licença é dado pessoal:** é o nome do cliente digitado pelo dono, fica em `license_keys` e `admin_log` e **sobrevive à exclusão da conta**. A Privacidade agora diz isso. Se o dono quiser que suma com a conta, muda o código e o texto.
- **"Sem renovação automática"** vale até o item de cobrança (Mercado Pago, adiante) existir; o texto terá de mudar de novo.
- Texto **não revisado por advogado**.

## Item 5a: fora do produto (Meta Ads, Visão Business, IA, card de imagem), ML automático por padrão, licença de outro plano e reembolso — 16/11/2026

Um PR, commits por letra (A a F). Migrations novas usam o próximo número livre: B = `0027`, D = `0028`, F = `0029` (a 0026 é a última aplicada).

**O que contesto no pedido (antes de codar):**
- **D: mudar o padrão da validação (core, ~linha 408) tem um efeito colateral.** `POST /groups/:id` é substituição completa e o validador usa o padrão quando o campo vem **ausente**. Com padrão `false`, uma edição que não mande `ml_require_approval` (cliente antigo, API) **tornaria automático um grupo existente que exige aprovação**, na direção insegura. O painel sempre manda o campo, mas "NÃO altere grupos existentes" exige travar isso: na edição, o worker preenche o campo ausente com o valor que o grupo já tem. Teste no worker.
- **E: plano diferente só depois do vencimento impede o "upgrade no meio do período"** (Básico com 20 dias → comprar Premium: a licença Premium só vale depois do vencimento). É consequência direta da regra pedida, que também fecha a brecha. Quem quiser subir antes fala com o dono, que ajusta à mão na Administração. Decisão do dono, registrada aqui.
- **E: conta sem vencimento e que não é owner/cortesia** (teste gratuito e contas pagas ainda sem data): "o vencimento passou" nunca acontece. Se recusar plano diferente, o teste gratuito nunca poderia virar plano pago. **Decisão minha:** sem vencimento = nada a proteger, qualquer plano vale e conta a partir de hoje (como hoje). Data malformada conta como vencida (a conta já está bloqueada, a licença é a saída).
- **F: "7 dias corridos a partir da COMPRA"**: o sistema **não registra a data da compra** (a licença só guarda quando foi gerada e quando foi resgatada). A conferência da data é do dono, pelo WhatsApp. Não há como o código provar o prazo.
- **F: "passados os 7 dias, não há reembolso"** dito sem ressalva pode ser lido como exclusão de direitos que a lei garante de qualquer jeito (defeito do serviço, CDC arts. 18 e 20). Escrevo como pedido e **não** acrescento ressalva por conta própria; fica como risco para o dono (texto não revisado por advogado).
- **C:** `image_mode` valia `foto`, `card` ou `nenhuma`. Só `foto` e `nenhuma` são aceitos hoje (o validador recusa `card`; o formulário já mapeia `card` para `foto`). Tirar a opção da tela não muda envio nenhum. O check do banco continua aceitando `card` (não mexo em coluna).
- **B:** a tela de grupo ainda tem um interruptor desligado "IA para títulos e copies (Fase 8)". Isso também promete IA numa tela; tiro junto (o validador continua recusando `ai_copy: true`).

**Critérios de aceite (escritos antes do código).**

(A) Meta Ads e Visão Business
- A1. Nenhum item do menu aponta para `/meta-ads` ou `/visao-business`. O menu continua com 17 itens (era 19).
- A2. `/meta-ads` e `/visao-business` redirecionam para `/campanhas` (substituindo o histórico).
- A3. Pixel da Meta da Página Ponte intocado. Tabelas `meta_ad_accounts` e `meta_ad_spend` intocadas (nenhuma migration as toca).

(B) Planos
- B1. A migration 0027 tira `ia`, `meta_ads` e `business` de `plans.features` de todos os planos, sem tocar nos outros recursos nem em outras colunas; roda duas vezes sem mudar nada. Não há check/constraint que liste recursos (confirmado): nada a ajustar nele.
- B2. Teste SQL: depois das migrations, nenhum plano lista os três; `transmissao`, `monitoramento`, `links`, `paginas_ponte` e `campanhas` continuam onde estavam.
- B3. `PlanFeature` e `PLANO_MINIMO` (core) perdem os três. A tela de Planos não cita IA, Meta Ads nem Business; as explicações (`explicacoes.ts`) e o formulário de grupo também não.
- B4. Teste de texto no core varre `Planos.tsx`, `explicacoes.ts`, `menu.ts` e `SecaoTemplate.tsx` e falha se aparecer IA/Meta Ads/Visão Business/Business como promessa.

(C) Card de imagem
- C1. `SecaoTemplate.tsx` só oferece "Foto do produto" e "Sem imagem". Envio de foto (`image_mode === 'foto'` na fila e no pipeline) **não muda**; teste existente continua passando.
- C2. Linha "Render de card de imagem | Playwright" sai da tabela de stack do `CLAUDE.md`; `docs/03-FASES.md` marca card como "fora do escopo, talvez no futuro (versão leve, sem Chromium)". Nenhum plano ou tela promete card.

(D) ML automático por padrão
- D1. `grupoNovo().ml_require_approval === false`; validação sem o campo, em **criação**, dá `false`; `true` explícito continua `true`.
- D2. Migration 0028: `alter column ml_require_approval set default false`. **Não** roda `update`: grupos existentes ficam como estão (teste SQL: linha antiga com `true` continua `true`).
- D3. Worker e core (`!== false`): intocados. `null`/ausente continua exigindo aprovação (teste).
- D4. Edição sem o campo **mantém** o valor atual do grupo (teste no worker, com `true` e com `false`).
- D5. O formulário mostra o interruptor como freio opcional; o aviso vira texto informativo curto ("o preço vem do marketplace e pode diferir da página"). Descarte de catálogo e intervalo de coleta do ML intocados.

(E) Licença de plano diferente
- E1. Core: `decidirRenovacao` puro. Mesmo plano: soma ao vencimento (ou a partir de hoje se já passou). Plano diferente: só se `vencimento < hoje` (o último dia de acesso é o próprio vencimento); no dia do vencimento **recusa**, no dia seguinte **aceita**. Sem vencimento: aceita, a partir de hoje. Data malformada: aceita. Conta owner/cortesia: segue recusando como hoje.
- E2. Mensagem: "Você ainda tem o plano X ativo até DD/MM. Use esta licença depois dessa data." (X = nome do plano da conta).
- E3. Worker: recusa **antes** de reivindicar (a licença nem é tocada) e responde 409 com a mensagem. Se a conta renovar em paralelo e mudar o quadro **depois** da reivindicação, a decisão é refeita dentro da gravação e a licença é **devolvida** (`redeemed_at` volta a nulo).
- E4. Depois do vencimento (carência ou bloqueio), licença de qualquer plano vale, conta a partir de hoje, troca o plano. Cadastro por licença (conta nova) não muda.
- E5. Resgate duplo simultâneo continua com um só vencedor (testes existentes de concorrência passam; novos para os dois caminhos).
- E6. Mutações nos limites do dia (`<` por `<=`, nos dois lados) e em "mesmo plano" são acusadas.
- E7. Texto da tela de colar licença: nada fala em troca de plano (conferido; hoje não fala).

(F) Termos '2026-11-18'
- F1. `VERSAO_TERMOS = '2026-11-18'`; migration 0029 recria `handle_new_user` com o corpo da 0026 e a lista `2026-11-14`, `2026-11-16`, `2026-11-17`, `2026-11-18`; `legal.test.ts` lê a 0029 como a mais nova; impressão digital dos textos atualizada.
- F2. Reembolso (termos, contato, privacidade): 7 dias corridos a partir da **compra**, art. 49 do CDC, devolução do valor pago; passados, sem reembolso. Nenhuma frase fala em "a partir do resgate".
- F3. Renovação (Termos, item 7): mesmo plano soma; outro plano só depois do vencimento, o sistema recusa antes sem gastar a licença; some a frase de plano menor.
- F4. Testes exigem "7 dias corridos" e "compra" no reembolso e proíbem "rebaix" e "plano menor".
- F5. Registro: o dono decidiu **não** publicar CPF/endereço (pessoa física, contato por WhatsApp); risco do Decreto 7.962/2013, art. 2º, informado. Textos **não** mudam por causa disso.
- F6. SQL: cadastro com `2026-11-18` grava o aceite com a hora do servidor; versões antigas continuam; `2099-01-01` não grava.

**Não dá para provar aqui (declarado antes):** nenhuma das três migrations no Supabase real (Postgres 17; o teste local é em 16); o que o PostgREST faz com o resgate; o painel publicado; que os textos estão juridicamente certos; que os dados reais de `plans` (que o dono pode ter editado) ficam como esperado depois da 0027 (a migration só tira três valores, mas não vi o banco).

**Feito (16/11/2026; código e testes; nada conferido no Supabase real nem na VPS).**

- [x] **(A)** Meta Ads e Visão Business fora do menu (17 itens); `/meta-ads` e `/visao-business` redirecionam para `/campanhas`; páginas e explicações apagadas. Pixel da Meta da Página Ponte e tabelas `meta_ad_*` intocados.
- [x] **(B)** Migration `0027_planos_sem_ia_meta_business.sql`; `PlanFeature` e `PLANO_MINIMO` sem os três; Planos sem "IA de copies" e sem "Meta Ads/Business"; o interruptor desligado "IA para títulos e copies (Fase 8)" saiu do formulário do grupo. Não há `supabase/seed` (as sementes são as migrations 0001 e 0017, que continuam como foram aplicadas; a 0027 limpa depois). Admin não referenciava os recursos. `plans.ai_offers_month` fica (coluna sem uso; apagar é irreversível).
- [x] **(C)** Só a opção "Card IntelligentFlow" saiu de `SecaoTemplate.tsx`; envio da foto (`image_mode = 'foto'`) não mudou. Linha de Playwright fora da stack do `CLAUDE.md`; card marcado "fora do escopo, talvez no futuro (versão leve, sem Chromium)" na Fase 5.
- [x] **(D)** Migration `0028_ml_automatico_por_padrao.sql` (só o default, sem `update`); `grupoNovo` e a validação em `false`; **edição sem o campo mantém o valor do grupo** (worker); aviso do formulário virou "o preço vem do marketplace e pode diferir do que aparece na página do produto"; o artigo de ajuda do ML deixou de dizer que o semi-automático é o padrão. `!== false` do worker e do core: intocado.
- [x] **(E)** `decidirRenovacao` (core, pura) + `lerLicencaDisponivel`, `lerPlanoDaConta` e `renovarConta` com a decisão refeita dentro da gravação (worker). Recusa de outro plano antes do vencimento: 409, mensagem do pedido, **a licença nem é reivindicada**. Texto da tela de colar licença: não falava em troca de plano (nada a mudar); `docs/ADMINISTRACAO.md` e a seção 16 do `DEPLOY-VPS.md` atualizados.
- [x] **(F)** `VERSAO_TERMOS = '2026-11-18'` + migration `0029_termos_versao_2026_11_18.sql` (corpo da 0026, lista com as quatro datas). Reembolso a partir da **compra**; renovação de outro plano só depois do vencimento; sem frase de plano menor. Impressão digital e testes atualizados.

**Decisão do dono registrada (F5): NÃO publicar CPF nem endereço.** O dono vende como pessoa física e o contato é por WhatsApp. O risco do Decreto 7.962/2013, art. 2º (identificação do fornecedor com CPF/CNPJ, endereço físico e eletrônico), **foi informado a ele**. Os textos **não** mudaram por causa disso e nada foi inventado. A pendência "que bloqueia a venda" do item 4b passa a ser **risco aceito pelo dono**, não mais "a preencher".

**Provado.**
- Core 712 testes (31 novos desde o início do dia: `escopo.test.ts`, `decidirRenovacao`, grupo/ML, textos); worker 984 (+1 pulado, o do pg-boss); typecheck dos quatro pacotes e build do painel passam.
- SQL em Postgres 16 local, 29 migrations: `02_testes_rls.sql` termina em `RLS OK` (0027: nenhum plano com os três, outros recursos mantidos, `meta_ad_*` existem; 0028: default `false` e `not null`; 0029: cadastro com `2026-11-18` grava o aceite com a hora do servidor e as três versões antigas seguem valendo). A 0027, a 0028 e a 0029 rodam duas vezes. **0028 num banco que já tinha um grupo:** o grupo antigo continua `true`, o novo nasce `false`. `03_licenca_concorrencia.sh`: 40 resgates duplos, 1 com sessão travada e 40 de resgatar × revogar, sempre um vencedor (o SQL da reivindicação não mudou).
- **Mutações (bug de propósito, o teste tem de falhar), todas acusadas:** `decidirRenovacao` com `>=`→`>` e `>=`→`>= hoje+1` (os dois lados do dia do vencimento), troca de plano sempre falsa, sem tratar data malformada (**esta sobreviveu até eu achar a lacuna e escrever o teste com `lixo`, `9999-99-99` e `2026-13-01`**), sem a recusa de owner/cortesia, soma errada; worker sem a recusa prévia (o teste conta os acessos à tabela de licenças: 1 = só leitura), sem devolver a licença na recusa, sem a decisão dentro da gravação, sem `plan_id` na gravação (achou uma lacuna: o primeiro teste da corrida não a pegava; reescrito para trocar o plano **no instante do `update`**), sem `redeemed_at is null` na reivindicação; D: `grupoNovo` em `true`, validação com padrão `true`, `ml_require_approval === true` no core, edição sem preencher o campo e sem o `?? true`; F: texto do reembolso de volta para "resgate", sem "Passados os 7 dias", sem "sem gastar a licença", de volta a "plano menor"; B/C: "Meta Ads" de volta em Planos, card de volta no formulário; SQL: premium com `ia` e 0029 sem a data nova. **Uma mutação sobrevive e é equivalente:** trocar a licença "inexistente" por um padrão na leitura prévia não muda nada, porque a reivindicação seguinte recusa do mesmo jeito.
- Chromium (390 e 1366 px, Supabase simulado, worker real com banco em memória): menu sem Meta Ads/Visão Business, as duas rotas caem em `/campanhas`, Planos sem IA/Meta/Business, formulário de grupo com **duas** opções de imagem, sem erro de JavaScript; e o roteiro de telas de licença do item 4a segue passando inteiro.

**NÃO provado.**
- **As migrations 0027, 0028 e 0029 no Supabase real** (Postgres 17; o teste foi em 16). Não vi a tabela `plans` de produção: se o dono editou os recursos à mão, a 0027 só tira os três nomes, mas não sei o que sobra.
- **O que o PostgREST faz** com a gravação condicional da renovação (`update … eq(plan_id) eq(plan_expires_on)`): provei com o banco em memória e a lógica equivalente em SQL; o HTTP real não.
- **Grupo novo criado pelo painel publicado nasce automático**, e o aviso novo do formulário do ML: não abri no navegador (o interruptor só aparece com o ML conectado, e o Supabase simulado não conecta lojas).
- A corrida da renovação foi provada com um gancho no banco em memória, que força o intervalo entre leitura e gravação; **não** com duas requisições HTTP de verdade contra o Postgres.
- Os textos legais publicados (`/termos`, `/privacidade`, `/contato`) no navegador; que o texto está **juridicamente** certo (não revisado por advogado).
- Cadastro real pelo Auth gravando `2026-11-18`.

**Ordem do deploy:** 0027 → 0028 → 0029 → worker → painel. O painel novo sem a 0029 manda `2026-11-18` e o cadastro fica **sem aceite gravado, em silêncio**. Rodar `02_testes_rls.sql` no fim (tem de terminar em `RLS OK`).

**O que contesto (para o dono decidir):**
- **Não existe mais "subir de plano" por licença no meio do período.** Quem tem Básico com 20 dias e compra Premium só consegue usar a licença depois do vencimento. Se o dono quiser permitir o upgrade, a regra tem de ser outra (por exemplo, converter os dias que sobram), não esta.
- **O reembolso por data de compra não é conferível pelo sistema.** A licença guarda quando foi gerada e quando foi resgatada, não quando foi vendida. A conferência é da conversa de WhatsApp. Se isso virar disputa, o prazo fica sem prova no sistema; vale gravar a data da venda ao gerar a licença.
- **"Passados os 7 dias, não há reembolso"** sem ressalva pode ser lido como exclusão de direitos que a lei garante de qualquer jeito (defeito do serviço, CDC arts. 18 e 20). Escrito como pedido, sem ressalva.
- **Privacidade:** a linha do registro da licença dizia que o registro serve para "conferir o prazo de 7 dias a partir do resgate". Com a compra como marco, o registro do resgate não confere o prazo; troquei por "identificar qual licença foi usada e por qual conta" e apontei o prazo para o Contato.
- A tela de Planos ainda diz "Teste grátis por 7 dias. Cancele quando quiser." e tem o botão "Assinar (em breve)". O primeiro texto promete um teste que o cadastro por licença não oferece. Não mexi (fora do pedido).

## Item 4c: bônus por chave, gestão de clientes no /admin, garantia de 7 dias — 16/11/2026

Um PR, um commit por letra (G a M). Migrations novas a partir da **0030** (a 0029 é a última aplicada): G = `0030`, H = `0031`, J = `0032`, K = `0033`, M = `0034` (I e L não mexem no banco). Preço, períodos de plano e Mercado Pago ficam de fora.

### Mapa: quem lê o plano da conta (feito antes de codar)

| Onde | Lê | Efeito durante o bônus | Tratamento |
|---|---|---|---|
| `worker/plano.ts` `planoDaConta` (limites e recursos: grupos, lojas, intervalo, disparos/dia, `exigirRecursoDoPlano`) | `accounts.plan_id` | é **a** trava de verdade | passa a usar o **plano efetivo** (abaixo): não depende do job |
| `worker/assinatura.ts` `lerAssinatura` (`planId` só para "sem prazo": owner/cortesia) | `plan_id` | nenhum (bônus nunca vale em owner/cortesia) | intocado; o banco recusa bônus nesses planos |
| `worker/licencas/db.ts` `lerPlanoDaConta` / `renovarConta` (regra E) | `plan_id` | **compararia com o plano temporário** | passa a comparar com o plano **pago**; a gravação guarda `paid_plan_id`/`bonus_ends_on` |
| `worker/licencas/rotas.ts` `situacaoParaTela` (nome do plano em `/assinatura`) | `plan_id` | mostraria o plano errado após o fim do bônus se o job parasse | usa o plano efetivo |
| `worker/admin/*` (lista de contas, trocar plano, vencimento, excluir) | `plan_id` | lista mostra o plano; trocar plano deixaria `paid_plan_id` velho | lista mostra plano efetivo + plano pago + bônus; trocar plano **encerra** o bônus |
| `apps/web` `AuthProvider` (`accounts(plan_id, plans(features…))` por PostgREST: menu com cadeado, tela Planos) | `plan_id` | só visual; o worker é quem recusa | depois de `/assinatura`, se o plano efetivo diferir do `plan_id`, o painel busca os recursos do plano efetivo |
| RLS e funções SQL | **nenhuma** política, função ou view lê `plan_id` ou `plans` (conferido por `grep` nas 29 migrations; só a FK de 0001 e a policy pública de leitura de `plans`) | — | nada a mudar |

### O que contesto no pedido (antes de codar)

1. **Job de hora em hora sozinho não garante "no máximo ~1h de Premium".** Se o job parar, a conta fica Premium indefinidamente (e o limite real é aplicado pelo worker lendo `plan_id`). **Acrescento o plano efetivo na leitura:** `planoEfetivo(conta, hoje)` devolve `paid_plan_id` quando `bonus_ends_on < hoje`. `planoDaConta` e `/assinatura` usam isso, então **a trava de recursos e limites volta à meia-noite de Brasília mesmo com o job parado**. O job fica como faxina (grava `plan_id` de volta, registra no log) e o alerta do /admin dispara se ele não rodou. Mantém o modelo sugerido (`paid_plan_id`, `bonus_ends_on`, `bonus_used_at`); só acrescenta a leitura segura.
2. **"Dias" do bônus segue a convenção já existente:** `bonus_ends_on = hoje + bonus_days` (como `plan_expires_on = base + dias`). Bônus de 30 dias começado em 16/11 vai **até 16/12 inclusive**, e a conta volta em 17/12. Como `bonus_days ≤ days`, o bônus nunca passa do vencimento.
3. **Reembolso: dia 7 dentro, dia 8 fora** é lido como `dias entre a venda e hoje ≤ 7` (a venda é o dia 0). Contar a venda como dia 1 daria um dia a menos. Escolhi a leitura mais favorável ao cliente, a mesma da carência (vencimento + 7 dentro). Decisão do dono se quiser a outra.
4. **"Revoga a licença" não serve para licença já usada:** o banco proíbe `revoked_at` e `redeemed_at` juntos (0025) e revogar licença usada é recusado de propósito. Coluna nova `refunded_at` (+ quem, valor e motivo no log). Licença **não usada** reembolsada é revogada de verdade. Licença reembolsada não pode ser reembolsada duas vezes.
5. **Reembolso bloqueia a conta inteira**, não só aquela compra: se a conta tem outras licenças usadas (renovações), o bloqueio atinge todas. A tela avisa quantas outras licenças a conta usou. Não invento outra regra.
6. **Bônus em renovação recusa a licença inteira** (como pedido), sem gastar a chave. Efeito: um cliente que já usou bônus e compra uma chave promocional **não consegue usar o que pagou** até o dono gerar outra chave sem bônus. Alternativa melhor (aceitar a licença e ignorar só o bônus, avisando) **não foi adotada**, por ser contra o pedido; o risco fica registrado.
7. **Concessão manual** conta como bônus usado, respeita "um por conta" (recusa se a conta já usou) e **não prorroga o vencimento** (`bonus_ends_on ≤ plan_expires_on`; conta sem prazo aceita). Conta vencida (carência/bloqueio), owner, cortesia e conta de administrador: recusa.
8. **Ajustar vencimento para antes do fim de um bônus ativo é recusado** (senão o bônus passaria do prazo pago). Quem quer cortar tudo suspende a conta.
9. **A lista "o que a conta perde" usa features E limites** (grupos, lojas, disparos por dia, intervalo mínimo). Só features esconderia o que mais dói ao voltar do Premium (limites). Os rótulos são um mapa fixo no core, a **lista** vem do cálculo.
10. **A ficha do cliente é por conta, não por licença:** quem comprou e ainda não se cadastrou tem só o rótulo da licença. Some junto com a conta (`on delete cascade`): é dado pessoal e o titular pode pedir exclusão.
11. **Busca por e-mail** vem do Supabase Auth (já lido para a lista); a busca é feita no worker sobre as contas lidas. A lista continua limitada a 500 contas (limite antigo, que cortava em silêncio); passa a avisar quando corta.
12. **Texto "Assinar (em breve)"** da tela Planos (botão desligado) é outra promessa de cobrança que não existe; **não está no pedido (L cita só o subtítulo)**, fica anotado, não mexo.

### Critérios de aceite (escritos antes do código)

(G) Data da venda
- G1. Migration 0030: `license_keys.sold_on date` anulável; check: não aceita data futura (dia de Brasília). Linhas antigas ficam nulas. Roda duas vezes. RLS/`revoke` da tabela já vêm da 0025 (teste confirma que continuam: `authenticated` lendo `sold_on` = permissão negada).
- G2. Core `dataBaseReembolso`/`prazoReembolso`/`dentroDoPrazoReembolso` (puros, dia de Brasília): base = `sold_on`, ou o **dia de geração em Brasília** se nulo; limite = base + 7 dias, **inclusive**. Limites testados: dia 7 dentro, dia 8 fora; virada de dia em Brasília (23:59:59 BRT x 00:00:00 BRT) com instantes UTC; fim de mês/ano; data malformada → fora do prazo (falha fechando).
- G3. `validarNovaLicenca`: `vendida_em` opcional, padrão hoje (Brasília); recusa data futura, formato ruim e data impossível; aceita até 3 anos no passado (cadastro tardio da venda).
- G4. Gerar grava `sold_on`; a lista traz `vendida_em`, `base_reembolso` (`venda`/`geracao`) e `reembolso_ate`; a tela mostra as duas datas. Log `gerar_licenca` leva `vendida_em`.

(H) Bônus por chave
- H1. Migration 0031: `license_keys.bonus_plan_id` (FK `plans`, só planos vendáveis) e `bonus_days`; checks: os dois nulos ou os dois preenchidos; `1 ≤ bonus_days ≤ days`; `bonus_plan_id ≠ plan_id` e **superior** (basico < profissional < premium). `accounts.paid_plan_id`, `bonus_ends_on`, `bonus_used_at`; check de coerência: bônus ativo ⇔ `paid_plan_id` e `bonus_ends_on` preenchidos, com `bonus_used_at` preenchido, `paid_plan_id ≠ plan_id`, ambos vendáveis; sem bônus ⇒ os dois nulos; owner/cortesia nunca em bônus. Navegador não escreve nas colunas novas (teste SQL).
- H2. Core (puro): `planoEfetivo` e `planoPago` (limite: `bonus_ends_on` é o **último dia inclusive**: no dia ainda é o plano do bônus, no dia seguinte já é o pago), `estadoBonus` (`ativo`/`vencido_sem_voltar`/`nenhum`), `validarBonusDaLicenca` (plano vendável, diferente, superior; dias 1 a `days`), `decidirRenovacao` ampliada: regra E compara com o plano **pago**; licença com bônus só vale se `bonus_used_at` nulo e sem bônus ativo (bônus vencido pendente conta como sem bônus ativo, mas **`bonus_used_at` preenchido recusa**); recusa em PT-BR **sem gastar a chave**.
- H3. Cadastro com chave de bônus: conta nasce com `plan_id` = plano do bônus, `paid_plan_id` = plano pago, `bonus_ends_on = hoje + bonus_days`, `bonus_used_at` = agora, `plan_expires_on = hoje + days`.
- H4. Renovação com bônus: só se nunca usou e não há bônus ativo; senão 409 com mensagem clara e a licença **continua disponível** (a leitura prévia recusa antes de reivindicar; se a conta mudar entre a leitura e a gravação, a gravação é refeita e a licença é devolvida). Se vale, o bônus começa **hoje**. Renovação **sem** bônus durante um bônus ativo soma dias ao vencimento e **não mexe no plano da conta** (continua no plano do bônus).
- H5. Gravações guardadas por `plan_id`, `paid_plan_id`, `bonus_ends_on`, `bonus_used_at` e `plan_expires_on` lidos (a corrida das duas licenças continua com um só vencedor; um bônus só).
- H6. Admin trocar plano durante o bônus: `plan_id` = escolhido, `paid_plan_id` e `bonus_ends_on` nulos, `bonus_used_at` **mantido**; log `trocar_plano` com `bonus_encerrado`.
- H7. Concessão manual `POST /admin/contas/:id/bonus { plano, dias }`: regras do item 7 acima, log `conceder_bonus`; resposta com a data.
- H8. Job `encerrarBonusVencidos` (core decide, worker grava): para contas com `paid_plan_id` e `bonus_ends_on < hoje`, grava `plan_id = paid_plan_id`, nulos nos dois, **só se as colunas ainda têm o valor lido** (guarda no `update`); log `encerrar_bonus` por conta, em uma só inserção. Idempotente (segunda rodada: zero alterações, zero logs), duas rodadas concorrentes não duplicam, não toca bônus ativo (no dia do fim, `bonus_ends_on = hoje`, **não encerra**). Roda no `tick` no máximo **uma vez por hora** por processo (o `tick` já é singleton do pg-boss), logo no primeiro tick depois de subir; falha do job não derruba o `tick`.
- H9. Alerta do /admin: bônus vencido que não voltou, **com tolerância de 2 horas** depois da virada do dia em Brasília (senão alertaria toda meia-noite). Limite testado: 01:59 não alerta, 02:00 alerta.
- H10. Leitura segura: com o job **desligado**, `planoDaConta` já devolve os limites e recursos do plano pago no dia seguinte ao fim do bônus (teste), e `/assinatura` já mostra o plano pago.
- H11. `/admin` ao gerar licença escolhe plano e dias de bônus (ou nenhum); a lista mostra o bônus da licença e o da conta.

(I) Avisos da promoção (core, textos e datas testados; a tela só mostra)
- I1. `textoBonusAtivado`: "Plano Básico ativado, com Premium grátis até DD/MM. Depois dessa data a conta volta para o Básico." (datas reais; `DD/MM` do último dia inclusive). Sai na resposta do cadastro e da renovação (campo `aviso_bonus`) e é mostrado ao cliente.
- I2. `textoFaixaBonus`: "Premium promocional até DD/MM. Depois volta para o Básico." Faixa fixa no painel enquanto há bônus ativo (também no último dia).
- I3. Aviso reforçado quando faltam **7 dias ou menos** (7 dentro, 8 fora; último dia = 0 dentro), listando o que a conta perde: lista calculada pela diferença entre os planos (recursos e limites), não escrita à mão. Sem diferença: sem lista. Singular/plural certos ("falta 1 dia", "hoje é o último dia").
- I4. Depois do último dia o bônus não aparece (o plano efetivo já é o pago).

(J) Reembolsar
- J1. Migration 0032: `license_keys.refunded_at timestamptz`; check: reembolsada exige usada ou revogada (nunca "disponível"); roda duas vezes.
- J2. `POST /admin/licencas/:id/reembolsar { motivo, valor, confirmacao? }` só administrador (403 para os demais, **teste de autorização por tabela de todas as rotas novas**). Motivo (1 a 200) e valor em texto livre (1 a 40) obrigatórios.
- J3. Dentro do prazo (G2): licença usada → `refunded_at` + conta **suspensa com motivo `reembolso`** (mecanismo existente); licença não usada → revogada. Log `reembolsar_licenca` com data, motivo, valor, licença, base do prazo e `dentro_do_prazo`. Não apaga nada.
- J4. Fora do prazo: sem `confirmacao` igual a `REEMBOLSAR` (sem diferença de maiúscula/espaço nas pontas) → 409 com o aviso (data limite, dias de atraso) e **nada muda**; com ela, segue e o log marca `fora_do_prazo: true`.
- J5. Já reembolsada → 409. Conta de administrador → recusa. Dois cliques ao mesmo tempo: um só ganha (gravação condicional em `refunded_at is null`); se suspender a conta falhar, a marca é desfeita e a resposta é erro (nada pela metade).
- J6. Painel: botão por licença, janela com prazo, campos motivo e valor, campo de confirmação digitada só quando fora do prazo, aviso de quantas outras licenças a conta usou.

(K) Clientes no /admin
- K1. Migration 0033: `customer_profiles` (conta, nome, WhatsApp, e-mail de contato, origem, observações; tamanhos limitados), **RLS ligada, sem política, `revoke all` de `anon` e `authenticated`**, `on delete cascade`. Teste SQL: `authenticated` e `anon` leem/escrevem = **permissão negada**; `service_role` lê e grava. Função `admin_uso_por_conta(desde)` (contagem de grupos, disparos enviados desde, WhatsApp conectado) **sem execute** para `public`, `anon` e `authenticated`.
- K2. Lista `GET /admin/contas?busca=&filtro=&ordem=` (sem parâmetros: igual a hoje + campos novos): busca por nome, e-mail, WhatsApp (só dígitos casam com pedaço do número); filtros `plano`, `vencendo_7d`, `suspensas`, `em_bonus`, `bloqueadas`; ordem `vencimento`, `criada_em`, `ultimo_acesso` (nulos por último). Regras puras no core, testadas nos limites (vence em 7 dias dentro, 8 fora).
- K3. **Sem consulta por linha:** o número de consultas ao banco e ao Auth da lista é **o mesmo** com 3 e com 60 contas (teste conta as consultas).
- K4. Uso por conta: grupos, disparos dos últimos 30 dias, WhatsApp conectado ou não, vindos de **uma** consulta agregada (a função do item K1).
- K5. Alertas no topo (calculados sobre todas as contas, não sobre o filtro): vencendo em 7 dias, bônus vencido que não voltou (H9), contas bloqueadas por vencimento, bônus terminando em 3 dias (3 dentro, 4 fora).
- K6. Ficha: `PUT /admin/contas/:id/ficha` e leitura em `GET /admin/contas/:id`, que também traz o histórico (licenças usadas, trocas de plano, suspensões, bônus, reembolsos, ajustes de vencimento, ficha editada) lido do `admin_log` **só daquela conta**, mais recentes primeiro, limite 200. A ficha **nunca** vai para o cliente: nenhuma rota do cliente a lê (teste varre as respostas de `/assinatura` e das rotas da conta).
- K7. **Segurança:** toda rota nova atrás do middleware do administrador; usuário comum recebe 403 em todas (tabela de rotas); por PostgREST, usuário comum não lê `customer_profiles`, `license_keys` nem `admin_log` (teste SQL).
- K8. As ações que existem (pausar/reativar, excluir com confirmação, vencimento, plano) seguem iguais; só acrescenta o que falta.

(L) Textos enganosos
- L1. Subtítulo de Planos: "Garantia de 7 dias: se não gostar, devolvemos o valor pago." Teste de texto no core varre `apps/web/src` e `docs/` e falha com "teste grátis", "trial" visível ao cliente, "cancele quando quiser" (lista de exceções explícita e justificada). O plano interno `trial` **não é removido**: o cadastro por licença não o usa, mas `PLANO_RESTRITO`, `trocarPlano`, `PLANOS_ATRIBUIVEIS` e contas antigas dependem dele.

(M) Termos, Privacidade e Contato `2026-11-19`
- M1. `VERSAO_TERMOS = '2026-11-19'`; migration 0034 recria `handle_new_user` com o corpo da 0029 e a lista com as cinco datas (nenhuma sai); roda duas vezes; `legal.test.ts` lê a 0034 como a mais nova e compara com a 0029; impressão digital dos três textos atualizada.
- M2. Texto: cláusula do bônus (temporário, só até a data informada, volta ao plano pago, não prorroga o vencimento, um por conta); reembolso: 7 dias corridos a partir da **compra**, "passados os 7 dias, não há reembolso por arrependimento, sem prejuízo dos direitos previstos em lei em caso de defeito ou falha do serviço" (CDC, arts. 18 e 20), reembolso é a **devolução do valor pago**, **não existe teste grátis**; Privacidade: data da venda e ficha (nome, WhatsApp, e-mail de contato, origem, observações) são dados pessoais, finalidade (controle de acesso, suporte, reembolso), exclusão só a pedido do titular pelo WhatsApp já publicado. **Sem duplicar** o que existe; trechos que ficaram falsos são trocados, não acrescidos.
- M3. Testes de texto exigem: cláusula do bônus, "7 dias corridos", "compra", a ressalva legal, "arts. 18 e 20", "não existe teste grátis", e proíbem "a partir do resgate".

**Mutações exigidas (bug de propósito, o teste tem de falhar):** `<`→`<=` e `>`→`>=` no último dia do bônus (job e plano efetivo); `≤ 7`→`< 7` no reembolso e no aviso reforçado; `≤ 3` no alerta; um bônus por conta (tirar `bonus_used_at`); regra E comparando com `plan_id`; bônus em renovação gastando a chave; job sem a guarda; job sem o limite do dia; troca de plano sem limpar `paid_plan_id`; reembolso sem a trava de `refunded_at is null`, sem suspender, sem a confirmação fora do prazo; ficha com `select` aberto no SQL; consulta por linha na lista.

**Não dá para provar aqui (declarado antes):** as 5 migrations no Supabase real (Postgres 17; o teste local é em 16; não vejo a tabela `plans` de produção); PostgREST de verdade com os `update … eq …` guardados (o banco em memória e o SQL equivalente provam a lógica, não o HTTP); o job rodando de hora em hora no pg-boss de produção (o teste chama o `tick` direto); os textos legais publicados e a revisão jurídica; WhatsApp/Telegram/Evolution; o painel publicado.

### Item 4c — o que foi feito (16/11/2026; código e testes; nada conferido no Supabase real nem na VPS)

- [x] **(G)** Migration `0030_licenca_data_da_venda.sql`: `license_keys.sold_on`, sem data futura. `prazoReembolso` no core (dia 7 dentro, dia 8 fora; licença antiga usa o dia de geração em Brasília). A lista de licenças mostra a venda e "Reembolso até DD/MM".
- [x] **(H)** Migration `0031_bonus_por_chave.sql`: bônus na licença (`bonus_plan_id`, `bonus_days`) e na conta (`paid_plan_id`, `bonus_ends_on`, `bonus_used_at`), com checks de coerência no banco. Core `bonus.ts` (plano efetivo, regra E contra o plano pago, renovação com bônus, concessão manual). Worker: cadastro e renovação com bônus, troca de plano que encerra o bônus, vencimento que não corta o bônus, concessão manual, job `encerrarBonusVencidos` no `tick` (uma vez por hora), alerta de bônus que não voltou.
- [x] **(I)** `bonusTextos.ts` no core: confirmação ("Plano Básico ativado, com Premium grátis até DD/MM…"), faixa fixa, aviso reforçado nos últimos 7 dias com a lista do que a conta perde **calculada** (recursos e limites). `/assinatura` devolve tudo pronto; o painel mostra a faixa, o aviso, e a confirmação no cadastro e ao colar a chave.
- [x] **(J)** Migration `0032_reembolso_licenca.sql` (`refunded_at`). `POST /admin/licencas/:id/reembolsar`: prazo, suspensão com motivo "reembolso", log com data, motivo e valor, palavra `REEMBOLSAR` fora do prazo, gravação condicional, desfaz a marca se a suspensão falhar. Botão e janela na tela de licenças.
- [x] **(K)** Migration `0033_clientes_ficha_uso.sql` (`customer_profiles`, `admin_uso_por_conta`). Core `clientes.ts` (ficha, busca, filtros, ordem, alertas, histórico). Worker: `GET /admin/contas` com busca/filtros/ordem/alertas/uso/ficha, `GET /admin/contas/:id` (ficha completa e histórico), `POST /admin/contas/:id/ficha`. Painel: alertas clicáveis, busca, filtros, ordenação, coluna de uso, janela da ficha com histórico.
- [x] **(L)** Planos: "Garantia de 7 dias: se não gostar, devolvemos o valor pago." `PLANO_RESTRITO` deixa de se chamar "Teste Gratuito". Teste varre painel, ajuda, textos legais e docs de operação. O plano interno `trial` **não foi removido**.
- [x] **(M)** `VERSAO_TERMOS = '2026-11-19'` + migration `0034_termos_versao_2026_11_19.sql` (corpo da 0029, lista com as cinco datas). Termos (bônus, reembolso com a ressalva legal, "não existe teste grátis"), Contato (idem) e Privacidade (data da venda e ficha como dados pessoais). Impressão digital e testes de texto atualizados.

**Provado.**
- Core **818** testes (eram 712) e worker **1071** (eram 984; 1 pulado, o do pg-boss); `pnpm -r typecheck` dos quatro pacotes e `pnpm build:painel` passam.
- SQL em Postgres 16 local com **34 migrations**: `02_testes_rls.sql` termina em `RLS OK` (inclui o aceite da versão `2026-11-19` com a hora do servidor e as quatro anteriores intactas); o novo `04_testes_item4c.sql` termina em `4c OK` (checks da licença e da conta, navegador sem escrita nas colunas novas, `refunded_at`, ficha com RLS sem política e permissão negada para `anon` e `authenticated`, `admin_uso_por_conta` com contagens certas, 30 dias de fronteira e sem `execute` para o navegador). As migrations 0030 a 0034 rodam duas vezes sem erro.
- **Mutações (bug de propósito, o teste tem de falhar): cerca de 125, todas acusadas ou explicadas.** Limites: último dia do bônus (inclusive) no plano efetivo, no job e na regra E; dia 7 dentro e dia 8 fora no reembolso e no aviso reforçado; 7 dentro e 8 fora em "vencendo"; 3 dentro e 4 fora em "bônus terminando"; 01:59 sem alerta e 02:00 com alerta do job; 29 e 31 dias no uso. Regras: um bônus por conta (core, renovação, concessão e corrida entre leitura e gravação), regra E contra `plan_id`, recusa sem gastar a chave (conta o número de `update` em `license_keys`), troca de plano sem limpar `paid_plan_id`, job sem guarda e sem controle de hora, reembolso sem trava, sem suspender, sem a confirmação digitada, sem desfazer, ficha com leitura aberta, log com dado pessoal, lista com consulta por linha, `customer_profiles` citada fora do código de administração, textos legais (cada frase exigida), versão e migration. Mutações no SQL: 6 no bônus/reembolso e 9 na ficha/uso.
- **Mutantes que sobrevivem e são equivalentes (explicados):** no job, as guardas `paid_plan_id` e `plan_id` do `update` (cada uma sozinha ou as duas juntas, enquanto a de `bonus_ends_on` fica) e `lte` no lugar de `lt` na leitura, porque `bonus_ends_on < hoje` no `update` já impede a gravação errada e o banco amarra as três colunas por check; na renovação, as guardas `paid_plan_id` e `bonus_ends_on` (cada uma, pelo mesmo motivo; as duas juntas **são** acusadas); `!== 'ativo'` em `situacaoBonus` (o `diasRestantesDoBonus` já devolve nulo); no SQL, dar `insert` ao navegador em `customer_profiles` não abre nada porque a RLS sem política ainda recusa (defesa em camadas).
- Chromium (390 e 1366 px, Supabase simulado, worker real com banco em memória), `scripts/conferir-telas-4c.cjs`: faixa e aviso reforçado do bônus (com a lista do que se perde e sem aviso com 30 dias para o fim), cadastro com chave de bônus lendo a confirmação com a data, alertas, busca por WhatsApp formatado, filtro "bloqueadas", ficha com histórico, geração de licença com bônus e data de venda, reembolso fora do prazo (botão desligado até digitar a palavra), sem rolagem lateral e sem erro de JavaScript. O roteiro da 4a (`conferir-telas-licencas.cjs`) continua passando inteiro. `/termos`, `/privacidade` e `/contato` abertos no Chromium: sem marcação crua, sem rolagem lateral, com as frases novas.

**NÃO provado (nada disto rodou ao vivo).**
- **As migrations 0030 a 0034 no Supabase real** (Postgres 17; o teste foi em 16). Não vi a tabela `plans` de produção: as FKs de `bonus_plan_id` e `paid_plan_id` apontam para ela.
- **O que o PostgREST faz** com os `update … eq/is/lt … select('id')` guardados (renovação, concessão, job, reembolso) e com `rpc('admin_uso_por_conta')` (devolve `bigint`; o worker converte com `Number`). A lógica foi provada no banco em memória, com ganchos que mudam a linha entre a leitura e a gravação, e as condições equivalentes em SQL; o HTTP real não.
- **O job no relógio do pg-boss de produção.** O teste chama o `tick` e o job direto. Também não rodei dois processos do worker ao mesmo tempo (duas rodadas concorrentes foram `Promise.all` no mesmo processo).
- **O painel publicado** (Netlify) e o Supabase Auth de verdade (o `ultimo_login` da lista e o `signInWithPassword` depois do cadastro foram simulados).
- **Que a troca de recursos do menu pelo plano efetivo funciona no navegador** quando o job não rodou: o código está no `AuthProvider` e o cenário não foi aberto no Chromium (só o aviso e a faixa).
- **Os textos legais estão juridicamente certos:** sem advogado. Ver o ponto sobre o art. 18 abaixo.
- WhatsApp, Telegram e Evolution: nada deste item os toca.

**Ordem do deploy (importa):** `0030` → `0031` → `0032` → `0033` → `0034` → worker → painel. **Todas as cinco antes do worker novo:** sem a 0031 toda rota autenticada falha (a leitura de `accounts` pede as colunas novas); sem a 0030 ou a 0032, gerar e listar licenças falha; sem a 0033 a lista do /admin continua, sem ficha nem uso (e avisa), mas salvar ficha falha; sem a 0034 o painel novo manda `2026-11-19` e o cadastro fica **sem aceite gravado, em silêncio**. Rodar `02_testes_rls.sql` no fim (tem de terminar em `RLS OK`). **`04_testes_item4c.sql` e `03_licenca_concorrencia.sh` são só para banco local** (inserem em `auth.users` e em `license_keys`): não rode no Supabase real.

**Contestações que não estavam no pedido (para o dono decidir):**
- **Os artigos citados na ressalva legal.** O pedido manda citar os arts. 18 e 20 do CDC. O art. 18 trata de **vício do produto**; para **serviço** os artigos são o 14 (fato do serviço) e o 20 (vício do serviço). O texto está como pedido; confira com um advogado se o 18 deve ficar.
- **"Fim do período de teste" saiu da Privacidade**, embora o pedido dissesse "altere só isto": deixar a frase ao lado de "não existe teste grátis" seria contrato contraditório (a mesma lição do item 4b). A coluna `trial_ends_at` continua existindo.
- **Licença com bônus colada numa conta que já usou bônus é recusada inteira** (como pedido): o cliente pagou e não consegue usar até receber outra chave, sem bônus. A saída alternativa (aceitar e ignorar só o bônus, avisando) **não foi adotada**.
- **Reembolso bloqueia a conta inteira**, não só a compra reembolsada; a janela avisa quantas outras licenças a conta usou.
- **O botão "Assinar (em breve)"** da tela Planos continua (promessa de cobrança que não existe; o pedido L cita só o subtítulo). Fica a seu critério.
- **`docs/ADMINISTRACAO.md` e a seção 16 de `docs/DEPLOY-VPS.md` não descrevem as rotas novas, o job do bônus nem o reembolso**: o pedido foi para não mexer em mais nada, então só troquei a frase que falava em "teste gratuito". Vale uma passada.
- **O dia do reembolso** foi lido como venda + 7 inclusive (dia 7 dentro). Se o dono contar a venda como dia 1, o prazo real é um dia menor.

## Fase 7A.7 — Mercado Livre: catálogo no automático, com o preço conferido na API oficial (17/11/2026; código e testes; nada chamado ao vivo contra a API)

### Descoberta (parte 1) e por que o caminho mudou

- **Ler a página do produto está morto.** O spike `apps/worker/scripts/ml-pagina-spike.ts` rodou na VPS: as 5 leituras com a sessão do worker terminaram em `/captcha/wall/web-risk-verification/logged`; o anônimo também. Não há como ler o preço da página de forma confiável. O spike só classificava pelo status HTTP (200) e contou as 15 leituras como "ok": corrigido para classificar pela URL final (`/captcha/`).
- **Os ids são diferentes.** `external_id` guardado = id do **anúncio** (`MLB4592957308`); a coluna `url` traz o id do **produto de catálogo** (`/p/MLB22480475`). A API de catálogo quer o do produto.
- **API oficial, testada pelo dono na VPS:** `POST https://api.mercadolibre.com/oauth/token` (`client_credentials`, `expires_in` 21600) → token de aplicação. `GET /items/{id}` com esse token dá **403** (não usar). `GET /products/{id}` dá 200 com `buy_box_winner: null`. **`GET /products/{id}/items`** dá `paging.total` e `results[]` (`item_id`, `price`, `original_price`, `currency_id`, `condition`…); para MLB22480475, 31,24 e 35,50, iguais ao banco.

### Regra de preço (decisão do dono, opção A)

Antes de postar item de **catálogo do hub**, confere-se o preço do anúncio (`results[]` com `item_id == external_id`) contra o do hub (`price_cents`, preço de qualquer forma de pagamento): até **2%** de diferença → posta com o **preço da API** (e desconto recalculado a partir dos dois preços da API; os filtros do grupo valem de novo); **mais de 2%**, API sem resposta, sem o anúncio, sem preço, moeda ≠ BRL → **descarta** com motivo visível (`ml_catalogo_conferencia` em "Descartados"). **Erro de rede, 429 ou credencial** → **adia** (o item volta para a fila com o motivo; nunca sai). Nunca se posta o preço do hub sem conferência. A diferença é medida em inteiros (centavos × 100 contra hub × 2): 102,00 passa e 102,01 não, sem erro de ponto flutuante.

### O que foi feito

- **core `catalogoMl.ts` (puro, testado):** `avaliarConferenciaCatalogo`, `idProdutoCatalogoDaUrl`, `ehCatalogoMl`, `precoLidoNaPaginaDoCatalogo`, `conferivelNaApi`.
- **worker `marketplaces/apiMl.ts`:** token em memória (renova aos 5 h; chamadas simultâneas esperam o mesmo pedido; 401 na consulta renova e repete **uma** vez), cache de 60 s por produto, id validado (`MLB<dígitos>`) antes de ir para a URL, 429/rede/5xx → `ErroMarketplace`. Nunca loga token nem secret.
- **Credencial do SISTEMA, sem tabela e sem migration:** `MELI_API_CLIENT_ID` e `MELI_API_CLIENT_SECRET` no `.env` do worker (as duas ou nenhuma; só uma = o worker não sobe). **Sem elas, o catálogo não sai** (fica adiado com o motivo); anúncio único não depende delas. `deploy/vps/.env.example` atualizado.
- **As duas travas, juntas:** `rodada.ts` deixou de descartar catálogo (`descartarCatalogoMl` e o motivo `ml_catalogo` saíram) e `soSaiAprovado` (core) deixou de exigir aprovação para catálogo com `ml_require_approval=false`; `reservarItens` deixou de excluir catálogo. A garantia do preço está no **envio** (`conferirItemVelho` → `conferirCatalogoMl`), **sempre**, na rodada automática e em "Enviar agora". `soSaiAprovado` não depende do resultado da conferência.
- **Escolha: `rebuscar` do ML NÃO foi implementado no adaptador (`mercadolivre.ts`).** A conferência entrou como dependência própria do envio (`precoCatalogoMl`). Motivos: (1) o `Rebuscar` recebe só `(conta, loja, externalId)` e o id do produto está na `url`; (2) `lojaPronta` só entrega adaptador com a **sessão da conta** conectada, e a API é do sistema: sessão expirada não pode transformar "conferir" em "sem_suporte → enviar sem conferir" (esse é o caminho perigoso do `conferirItemVelho`). O id do produto sai **da url** (`/p/MLB…`), sem coluna nova (a `url` já é gravada limpa, sem query); `/up/MLBU…` e outras formas não são conferíveis e o item é descartado.
- **Validade de 24 h:** `IDADE_MAX_ML_MS` e `mlExpirado` **ficam**, mas **não valem mais para catálogo do hub** (ele é conferido a cada envio). Valem para **anúncio único** (a API com token de aplicação não lê anúncio de terceiro: `GET /items` dá 403; não há como reconferir) e para catálogo vindo da **extensão**. `expirarMlVelhos` e `filaMlDoGrupo` usam a mesma regra do core.
- **Extensão:** item de catálogo da extensão tem `external_id` = id do **produto** e preço lido da página que o dono viu: não há anúncio na API para conferir. Fica de fora da conferência (só `source='extensao'` **e** `external_id` igual ao id da url; hub nunca é isento) e segue com a validade de 24 h.
- **`limitarMl`, `priorizarUmMl`, `cotaMlDaRodada`:** conferidos, sem mudança. Elas só ordenam e racionam; com o catálogo reservável o estoque de ML cresce, e o rateio continua dividindo até a próxima coleta. Teste novo: 210 catálogos pendentes → a rodada consulta a API só para os reservados (no máximo `meta × 2 + 4`), não para os 210.
- **Tela, Rodar agora:** a nota já existia desde a 7A.4 ("não coletei nesta rodada…"); virou "Mercado Livre: coleta espaçada, próxima às HH:MM." (no mesmo dia só a hora; em outro dia, "próxima em DD/MM HH:MM"). `notasMl` deixou de ter o ramo "catálogo só sai aprovado".

### Provado

- core **848** testes (eram 845) e worker **1096** (eram 1074; 1 pulado), `pnpm --filter` typecheck de core, worker e web passam.
- Mutações (bug de propósito, o teste tem de falhar), **12 de 12 acusadas**: tolerância 3%; `>` virando `>=` na fronteira dos 2%; aceitar qualquer anúncio (não só o do item); aceitar sem preço; aceitar API vazia; usar o preço do hub no lugar do da API; `soSaiAprovado` voltando a exigir aprovação do catálogo; pular a conferência; API com erro enviando; reserva excluindo catálogo; token que nunca renova; id sem validação.
- Casos pedidos: preço igual → usa o da API; até 2% → usa o da API; mais de 2% → descarta; API sem resposta ou sem preço → descarta e nunca posta; anúncio único (`mlCatalog=false`) segue o caminho de hoje (não consulta a API).

### NÃO provado (nada disto rodou ao vivo)

- **A API de verdade.** O sandbox não alcança o Mercado Livre. O corpo do `POST /oauth/token` em `application/x-www-form-urlencoded` **foi confirmado pelo dono na VPS** (http=200, `access_token`, `expires_in` 21600); JSON não é necessário. O formato de `results[]` segue o que o dono descreveu.
- **Paginação.** `paging.total` pode ser maior que os `results` devolvidos. Não pedimos as outras páginas (não há como confirmar o parâmetro sem inventar): anúncio que não está na 1ª página é tratado como "não conferido" e descartado (seguro, mas descarta oferta boa em produto com muitos vendedores).
- **LIMITE QUE A API NÃO RESOLVE — A CONFERÊNCIA NÃO GARANTE O PREÇO QUE O COMPRADOR VÊ AO ABRIR O CATÁLOGO (registrado em 17/11/2026).** A API não diz qual anúncio é o vencedor da compra. A conferência valida o anúncio que o hub trouxe (`external_id`), não o vencedor. **Medido pelo dono em 17/11/2026, 10 itens de catálogo da conta dele:** `buy_box_winner` veio `null` em **10 de 10** (com token de aplicação a API nunca diz o vencedor); a diferença entre o anúncio mais barato e o mais caro do mesmo produto foi de **33% a 93% em 8 de 10** (os outros 2 têm vendedor único); em **6 de 10** o hub trouxe justamente o **mais barato**, o pior caso (qualquer outro vencedor aparece mais caro). Dos quatro modos de errar o preço, a conferência pega três (preço mudou desde a coleta, anúncio saiu do ar, erro do hub) e **não pega o quarto** (outro vendedor ganhar a disputa). O caso medido de 17/11 (hub R$ 33,14, página R$ 36,14) é exatamente esse quarto modo: o item seria aprovado.
  - **Decisão do dono (17/11/2026): mantém assim e mescla.** Antes deste PR o preço do hub saía sem conferência nenhuma, então o risco do quarto modo já existia; o PR não o aumenta, só elimina os outros três. **Não há trava de vendedor único nem nada parecido, de propósito.**
  - **Caminho que resolveria de vez (NÃO implementado, é outra fase):** ler a página do catálogo pela **extensão do Chrome**, no navegador do dono, onde não há CAPTCHA (o worker na VPS cai em `/captcha/wall/`, inclusive anônimo). Lá o preço lido é o que o comprador vê, e a extensão já lê preço de página de catálogo (7A.6).
- Migration: **nenhuma** nesta fase. Nenhuma tabela nova.

### Deploy

1. Criar a aplicação em developers.mercadolivre.com.br e pôr `MELI_API_CLIENT_ID` e `MELI_API_CLIENT_SECRET` no `.env` da VPS (as duas). 2. Atualizar o worker. 3. Sem as variáveis o catálogo fica adiado com o motivo "a API oficial não está configurada" (nada sai errado).

## Fase 7A.8 — Mercado Livre: categorias por nome, duas por coleta e filtros recomendados (19/11/2026; código e testes; nada chamado ao vivo)

Pedido do dono (19/11): escolher categoria por NOME (não por código MLB), ter um modo "Recomendado" e um "Personalizado", misturar assuntos na fila, **sem aumentar as chamadas ao ML** e com desconto sempre obrigatório.

- **Coleta do ML:** em vez de 2 páginas da MESMA categoria, a coleta visita 2 categorias do rodízio com 1 página (offset 0) de cada. O teto continua 2 chamadas ao hub por coleta (`MAX_PAGINAS_ML`); o rodízio anda 2 alvos por coleta. Com 1 alvo só (ou 1 categoria), segue como antes (até 2 páginas). Efeito colateral aceito: se a 1ª categoria já enche a meta, a 2ª não é chamada e o rodízio pula por ela.
- **Catálogo por nome** (`packages/core/src/categoriasMl.ts`): os 10 códigos do rodízio automático, conferidos ao vivo em 02/11/2026. Subcategorias (fones, televisores…) ficam **vazias de propósito** até serem conferidas: `apps/worker/scripts/ml-categorias-spike.ts` (só leitura, sem credencial) lista os filhos pela árvore pública e cada código escolhido tem de ser confirmado em Marketplaces → Testar busca antes de entrar no catálogo (código errado não dá erro no hub).
- **Teto de categorias por grupo:** 3 → 10 (`MAX_CATEGORIAS_ML`). Não aumenta chamadas: o teto da coleta é próprio e independe do tamanho da lista.
- **Tela Grupos:** categorias do ML com caixinhas por nome; chave Recomendado (grupo sem categorias = rodízio das 10) / Personalizado (o cliente marca); código MLB só em "Avançado". Botão "Usar filtros recomendados" (`FILTROS_RECOMENDADOS`: desconto 10–80%, nota 4, 50 avaliações, `accept_without_discount` desligado = desconto obrigatório). O filtro de desconto é em %, não em reais.
- **Testes:** core 852, worker 1102 passando; typecheck dos 4 pacotes e build do painel ok. Teste novo: 2 categorias por coleta = exatamente 2 chamadas, offset 0 em cada, filtros diferentes.
- **NÃO provado:** nada rodou ao vivo; o painel (web) não tem teste automatizado, só typecheck e build. **Mais produtos por chamada:** o hub devolve 18 por página fixo (`ITENS_POR_PAGINA_HUB`); não há parâmetro de tamanho confirmado e não vamos inventar um. Descoberta: o dono abre o hub no Chrome (DevTools → Rede) e vê se a requisição de busca carrega algum campo de quantidade.
- Migration: nenhuma.

### 7A.8 (continuação, 19/11/2026) — temas por nome em todas as lojas que dão para fazer sem inventar

- **Shopee e AliExpress** buscam por PALAVRA (sem id de categoria confirmado: regra 2). Novo bloco "Temas" com nomes (fones, televisões, celulares, smartwatch…); cada tema marcado entra nas "Keywords obrigatórias" do grupo (até 5, teto `MAX_PALAVRAS` do worker), preservando palavras digitadas. Nada marcado = grupo geral, como antes. Sem migration, sem mudança no worker.
- **Mercado Livre** destacado na tela (borda e selo) e com a explicação de que usa categorias oficiais e limite próprio de chamadas.
- **Amazon:** sem mudança (o seletor de categoria já existe; o adaptador de busca da Amazon ainda não existe).
- Aviso na tela quando o grupo não tem nenhuma loja marcada.
- NÃO provado: a qualidade da busca por palavras como "tv" e "organizador" nessas lojas; o painel (web) não tem teste automatizado.

## Fase 9B.2 — Envio de imagem na Página Ponte (19/11/2026; código e testes; falta aplicar a migration e ver ao vivo)

Pedido do dono (19/11): o cliente **não pode ter que hospedar a imagem** da Ponte (antes só havia o campo de link `https`). Agora o painel envia o arquivo.

- **Caminho:** navegador → `POST /imagens-ponte` (corpo = bytes) → worker confere → Supabase Storage (bucket público `bridge-images`) → devolve a URL pública, que preenche `image_url`. O navegador **nunca** escreve no Storage: não há policy de insert/update/delete em `storage.objects` (migration 0037); só o worker (service_role) escreve. Mesmo padrão do resto da Ponte (regra 8).
- **Conferência no worker** (`packages/core/src/imagemPonte.ts`, puro e testado): tipo pelos **bytes** (PNG, JPEG, WebP; o Content-Type e a extensão mandados não valem), até 1 MB, SVG/GIF/HTML recusados (SVG pode ter script). O bucket repete os limites (1 MB, 3 tipos) como segunda trava.
- **Caminho no bucket:** `<conta>/<uuid>.<ext>`, nome único, cache de 1 ano.
- **Cota:** 30 imagens por conta (`MAX_IMAGENS_POR_CONTA`). Ao chegar no limite, o worker apaga as mais antigas que **nenhuma página usa** (enviadas e abandonadas); se todas estiverem em uso, responde 409.
- **Limpeza:** trocar/remover a imagem ou excluir a página apaga o arquivo antigo, **só se** for do nosso Storage, estiver na pasta **da própria conta** (`caminhoDaUrlDaConta`) e nenhuma outra página da conta o usar. Link de fora nunca é tocado; colar a URL da imagem de outra conta não deixa apagá-la. Falha ao apagar não derruba a edição.
- **Plano:** `/imagens-ponte` é do recurso `paginas_ponte` (`recursoDaRota`), como `/paginas-ponte`.
- **Limite de corpo:** o worker aceita 64 KB em tudo, exceto nesta rota (1 MB + folga).
- **Painel:** botão "Enviar imagem / Trocar / Remover"; foto maior que 1 MB é reduzida no navegador (até 1600 px, JPEG, qualidade decrescente) antes do envio. O campo de link continua, escondido em "Prefere usar um link de imagem?".
- **Testes:** core 864 e worker 1116 passando (14 novos no worker, 9 no core); typecheck dos 4 pacotes ok.
- **NÃO provado:** nada rodou ao vivo (Storage real, CORS do envio binário, redução de imagem no navegador). O painel (web) não tem teste automatizado: a redução com canvas só foi checada por typecheck e build.
- **Deploy:** 1. aplicar `0037_bucket_imagens_ponte.sql`; 2. atualizar o worker (a rota só existe depois); 3. subir o ZIP do painel.

## Trava do /admin com autenticador — `ADMIN_EXIGE_AAL2` (27/11/2026; código e testes; nada conferido no Supabase real)

- [x] Worker: `apps/worker/src/sessao.ts` (`criarValidarToken`): `getUser(jwt)` e, só se aceito, o `aal` do **mesmo token**. `exigirConta` guarda `aal` no contexto; `rotasAdmin` recusa (403 `mfa_necessario`) quando a flag está ligada e `aal !== 'aal2'`, depois de provar que é administrador. Flag `ADMIN_EXIGE_AAL2` em `config.ts` (padrão desligada; valor desconhecido liga e avisa).
- [x] Painel: cadastro do autenticador em Configurações (só administrador), código pedido só no `/admin` e em Configurações, nunca no login; sem autenticador e com a trava ligada o `/admin` redireciona a Configurações. MFA nativo do Supabase, sem migration.
- [x] Testes (`apps/worker/test/aal.test.ts`): JWT com payload `aal2` e assinatura inválida → 401 antes de qualquer consulta ao banco; `userId` vem do getUser, não do payload; aal1 → 403; aal2 → 200; não-administrador sem pista do MFA; todas as rotas `/admin`; flag desligada não muda nada. Conferido por mutação (ler a claim sem o getUser derruba 4 testes).
- [ ] Sem runner de teste no `apps/web`: a parte do painel foi verificada só por typecheck e build; roteiro manual no PR.
- [ ] **Pendente (Guilherme):** deploy com a flag desligada → cadastrar o autenticador → testar o `/admin` com o código → ligar a flag e recriar o worker. Rollback: flag vazia + recriar o worker.
- **Decisão nossa:** valor não reconhecido na flag conta como LIGADO (falha para o lado seguro: só tranca o `/admin`, não derruba o worker).

---

## Otimização do egress PostgREST — Cortes A, B e C (30/11/2026)

Detalhes e números em `docs/EGRESS-2026-11.md` (seções 5, 6 e 7).

### Corte A — CORTE_AVISOS_DIFERENCA (30/11/2026)
- [x] `alertasAbertos`: leitura única dos alertas abertos por conta, com conjunto fixo dos 7 códigos de `CODIGOS_AVISO`.
- [x] `aplicarComDiferenca`: só chama `abrirAlerta`/`resolverAlerta` quando há divergência.
- [x] Env var `CORTE_AVISOS_DIFERENCA` (padrão desligado; valor inválido = desligado + aviso; logado na subida).
- [x] Testes: 9 novos em `corteA-avisos-diferenca.test.ts` + 4 novos em `config.test.ts` (flag de otimização).
- [x] Códigos externos (`automacao_pausada:*`, `ml_sessao_expirada`) não são tocados.
- [x] `wa_desconectado` do monitorarWhatsapp opera independente, testado com o corte ligado.
- [ ] **Pendente (Guilherme):** deploy com a flag desligada → medir egress 2–3 dias → ligar e medir de novo.

