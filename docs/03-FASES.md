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

### Parte B — Grupos, Produtos, fila e envio (próxima sessão)
- Tela Grupos completa (painel lateral inteiro, Guia de Regras, preview WA/TG).
- Tela Produtos (busca manual + fila) e Histórico.
- Envio manual da fila ("Enviar agora").

Aceite:
- [ ] Credencial salva aparece como "Conectado"; credencial errada mostra o erro exato e não salva. — **código e testes simulados prontos em 07/10/2026** (`test/rotasMarketplaces.test.ts`, lojas falsas que conferem a assinatura); falta conferir com as credenciais reais.
- [ ] Busca manual traz produtos reais filtrados pelo grupo. — parte B.
- [ ] Um produto real sai no grupo do Telegram e do WhatsApp com link de afiliado que funciona (clicar e conferir a tag). — parte B (WhatsApp ainda depende do número da Fase 2).

O que foi verificado de verdade em 07/10/2026 (parte A, **sem chamada real às lojas**: o proxy desta sessão bloqueia `api-sg.aliexpress.com`, `openservice.aliexpress.com` e `open-api.affiliate.shopee.com.br`):
- 237 testes no worker (80 novos) e 120 no core. Assinatura AliExpress: o teste **roda o Code node do n8n** (`referencia/n8n/gerar-assinatura-aliexpress.code.js`) com as mesmas entradas e compara a URL byte a byte; mais um vetor HMAC calculado com `openssl`. Assinatura Shopee: vetor calculado com `openssl`. URL AliExpress sem `session`/`access_token` (montada e realmente chamada). Parsers com fixtures **sintéticas** (`apps/worker/test/fixtures/*.sintetica.json`): centavos certos (`"149.9"`, `"0.99"`, `"1234.5"`), USD nunca usado, desconto calculado no AliExpress (46%, não os 50% da loja), Shopee sem preço antigo → "Por *R$ 149,90*", sem "R$ R$" no Padrão, oferta sem imagem e sem link descartadas, link.generate e descarte quando ele falha, retry em rede/5xx e não em 4xx, timeout. Rotas: teste falhando não grava (e não apaga o anterior), teste ok grava cifrado, resposta e console sem segredo, isolamento A × B (testar, ler, herdar campo em branco, apagar, buscar, segredo copiado), limite de 10 s, lojas de outras fases. Conferido por mutação: tirar o filtro de conta da leitura ou do delete, gravar com teste falho, usar o preço em USD, logar os campos crus derrubam pelo menos um teste.
- Tela Marketplaces no Chromium (Playwright, 1366 px e 390 px, Supabase e worker simulados): erro exato no modal, sucesso, placeholder "•••• salvo em 07/10/2026" com o campo vazio, contador atualiza, Amazon/Temu com botão desabilitado e fase, Testar de novo, Testar busca com "(informado pela loja)" e link, Desconectar; sem erro de JS e sem rolagem horizontal.

### Registro da Fase 3 (decisões)
- **Credencial painel → worker direto** (sem Edge Function), rotas acima. Lojas sem adaptador respondem "disponível na Fase N".
- **Campo secreto em branco mantém o salvo**: dá para trocar só o Tracking ID sem redigitar o App Secret. O teste roda com a combinação final.
- **Falha no Testar e Salvar com credencial já salva não muda o status** (a salva continua sendo a que está lá); grava só `last_error`/`last_test_ok=false`. No **Testar de novo**, recusa da loja vira ERRO; falha temporária (rede, limite) não.
- **Desconectar apaga a linha** (não deixa segredo para trás).
- **App Key (AliExpress) e AppID (Shopee) vão cifrados** junto com o secret; `public_fields` só tem `tracking_id`.
- **"Testar busca" tem limite próprio** (10 s por conta e loja), separado do teste de credencial, para dar para buscar logo depois de salvar.
- **Shopee: desconto da loja só para filtro**, e hoje o core ignora `discountPct` (ver `02-ARQUITETURA.md`, Shopee). Decidir na parte B.
- **Shopee: sem categorias** até confirmar a origem dos ids com chamada real; a parte B não oferece "Categoria da Shopee".
- **AliExpress: product.query** até o hotproduct.query (Advanced API) ser aprovado; troca numa constante.
- **Fixtures sintéticas** (marcadas no nome e no campo `_sintetica`). Gravar respostas reais (com app key/secret/tracking trocados) quando houver acesso.
- **Limite do plano não é aplicado ao salvar** credencial (Fase 10).

## Fase 4 — Automações e agendador
- pg-boss; ciclos por automação (Mix com sorteio de loja e por loja); intervalo; janela BRT; horários do grupo; máx./dia; anti-ban (intervalo aleatório entre destinos, teto por hora, pausa após 3 falhas).
- Tela Automações completa; cards Frescos / Buscados hoje / Último disparo.
- Dashboard com números reais e gráfico de 7 dias.
- Avisos (todas as regras de alerta).

Aceite:
- [ ] Rodou 48 h seguidas sem intervenção, respeitando janela e máx./dia.
- [ ] Nenhum produto repetido no mesmo grupo dentro de `dedupe_days`.
- [ ] Desligar o WhatsApp gera aviso crítico em até 5 min.

## Fase 5 — Produção, Disparar, Convite automático, card de imagem
- Produção (fila renderizada por grupo, aprovar/pular/editar/reordenar, "exigir aprovação").
- Disparar por URL (AliExpress, Shopee primeiro; depois as outras conforme adaptadores).
- Convite automático completo.
- Card IntelligentFlow (Playwright) como opção de imagem no grupo.

Aceite:
- [ ] Item editado na Produção sai exatamente como no preview.
- [ ] Convite sai nos horários marcados, com o link certo de cada grupo.

## Fase 6 — Lojas via Awin (KaBuM, Nike, Adidas)
- Ingestão do feed, índice local, busca por desconto/categoria/keyword, link de afiliado Awin.

Aceite:
- [ ] Oferta real de KaBuM postada com link rastreado (conferir no painel Awin).

## Fase 7 — Lojas frágeis: Amazon e Mercado Livre
- Antes de codar: sessão de descoberta com a conta real (DevTools) e registro em `docs/` de como a página de ofertas e o gerador de link funcionam hoje.
- Amazon: Ofertas do Dia por categoria + SiteStripe.
- ML: ofertas relâmpago / do dia por categoria e subcategoria (até 3×5, alternando) + link meli.la via cookie.
- Teste diário das credenciais; aviso de cookie expirado.
- Extensão do Chrome (Amazon e ML) + página Extensão.

Aceite:
- [ ] 7 dias rodando com ML e Amazon; taxa de falha registrada no Histórico.
- [ ] Cookie expirado detectado e avisado no mesmo dia.

## Fase 8 — Recursos "Profissional": Transmissão, Monitoramento, IA
- Transmissão (agora / agendada, todos ou selecionados).
- Monitoramento (webhook de participantes, estatística diária, evasão, retenção D7/D30, gráfico).
- IA de títulos/copies (Claude API) com fallback para o template e contador mensal.

## Fase 9 — Recursos "Premium": Links, Páginas Ponte, Meta Ads, Campanhas, Visão Business
- Redirecionador no worker (`go.intelligentflow.app.br/{slug}`), rotação "enche e passa", UTM, cliques.
- Páginas ponte com editor simples e pixel.
- Meta Ads (OAuth, importação diária de gasto).
- Campanhas e Visão Business (custo por entrada = gasto ÷ entradas monitoradas no período). Deixar claro na tela que a atribuição é aproximada.

## Fase 10 — Venda: planos, limites e cobrança
- Limites por plano aplicados no banco (trigger/função) e na interface (cadeados, "x / y").
- Tela Planos (mensal/anual), teste de 7 dias, cobrança (Mercado Pago ou Stripe — decidir aqui), webhooks de pagamento, bloqueio ao vencer.
- Termos de uso e política de privacidade (LGPD).

## Fase 11 — Experimentais: Temu e Shein
Só se houver demanda. O concorrente mantém as duas "em manutenção".
