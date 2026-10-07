# Arquitetura — Painel IntelligentFlow

## Visão geral

```
[Painel React (Netlify)] ──Supabase JS (leitura, RLS)──> [Supabase: Auth + Postgres + RLS + Storage]
        │                                                        │  ▲
        │ HTTPS + access_token do Supabase        pg-boss (fila) │  │ service_role
        ▼                                                        ▼  │
[Nginx Proxy Manager na VPS] ──rede npm_default──> [Worker Node "if-worker" (Docker), api.intelligentflow.app.br]
                                   ├─ rotas do painel (JWT → conta): Telegram, credenciais, envio manual…
                                   ├─ adaptadores de marketplace (busca + link afiliado)
                                   ├─ motor de filtros e template (packages/core)
                                   ├─ render do card (Playwright)
                                   ├─ agendador (ciclos de automação, convite, transmissão)
                                   ├─ envio: Evolution API (WA) e Bot API (TG)
                                   └─ HTTP: webhooks (Evolution, Telegram), redirecionador de links, páginas ponte
                                  [Evolution API na VPS] ── WhatsApp
```
Por que worker próprio e não n8n: cada grupo tem regras diferentes configuradas pelo painel (lojas, categorias, filtros, template, destinos, limites, janelas). No n8n isso vira um fluxo cheio de IFs lendo planilha, difícil de testar. O n8n atual (`01-promocoes-afiliados/n8n`) vira **referência de lógica**: assinatura AliExpress, filtros e card já resolvidos lá devem ser portados para TypeScript, não reescritos do zero.

## Painel → worker (decisão de 06/10/2026, Fase 2)

Substitui o desenho antigo "Painel → Edge Function → worker".

- O painel chama o worker **direto** em `https://api.intelligentflow.app.br` (`VITE_WORKER_URL`), mandando o `access_token` do Supabase em `Authorization: Bearer …` (`apps/web/src/lib/worker.ts`).
- O worker valida o JWT no próprio Supabase Auth (`auth.getUser`: assinatura, validade e sessão não revogada), acha a conta em `account_members` e só então age. Middleware único: `exigirConta` em `apps/worker/src/conta.ts`.
- **Motivo**: Edge Function exige deploy manual pelo Supabase CLI a cada mudança e não traz segurança extra aqui (o worker teria que validar a chamada do mesmo jeito).
- **Regra de ouro**: o worker usa `service_role`, que **ignora o RLS**. Toda rota autenticada pega a conta de `contaDaRequisicao(c)` (vinda do JWT), **nunca do corpo nem da query**, e toda função de `apps/worker/src/db.ts` recebe `contaId` e filtra por `account_id`. Testes em `apps/worker/test/conta.test.ts` e `db.test.ts` (banco em memória **sem** RLS, como o worker de verdade) provam que a conta A não lê nem altera nada da conta B.
- Única rota pública com conta na URL: o webhook do Telegram `POST /tg/:accountId`, autenticado pelo segredo daquela conta (ver Telegram).
- Com mais de uma conta por usuário (ainda não existe), vale a de menor `account_id` — no worker e no painel.
- CORS só para `https://painel-intelligentflow.netlify.app` e `http://localhost:5173` (`CORS_ORIGINS` sobrescreve). A CSP do Netlify libera o worker em `connect-src`.
- Leituras simples continuam direto no Supabase pelo painel (RLS). O worker é para ações com segredo ou com serviço externo.
- Worker: Hono + `@hono/node-server`, Node 22 (mínimo 20), tudo empacotado pelo tsup num arquivo só.

## Fluxo de uma oferta

1. **Agendador** (a cada minuto) verifica quais automações têm ciclo vencido dentro da janela de horário.
2. **Busca**: para a loja sorteada (Mix) ou para cada loja com busca automática, chama o adaptador com os filtros do(s) grupo(s) → lista normalizada de `Offer`.
3. **Filtro** (`packages/core/filters`): desconto mín./máx., preço, vendas, nota, avaliações, keywords (palavra inteira, sem acento), deduplicação (mesmo produto não volta ao grupo em X dias, padrão 7). Oferta sem preço antigo só passa se o grupo tiver "Aceitar ofertas sem preço antigo" ligado (`accept_without_original_price`).
4. **Link de afiliado**: o adaptador gera o link curto (meli.la, amzn.to, s.shopee, s.click.aliexpress).
5. **Fila**: `queue_items` com status `pendente`, vinculada ao grupo de disparo.
6. **Envio**: no ciclo de disparo, pega o próximo pendente de cada grupo que ainda não bateu o máx./dia → renderiza template (variante sorteada) → imagem (foto ou card) → envia a cada destino com intervalo aleatório de 8–20 s entre destinos (anti-ban) → grava `dispatches` (um por destino) → marca item `enviado` ou `falhou`.
7. **Avisos**: falhas geram linhas em `alerts`.

## Modelo normalizado de oferta (`packages/core/types.ts`)

```ts
type Marketplace = 'amazon'|'mercadolivre'|'shopee'|'aliexpress'|'kabum'|'nike'|'adidas'|'temu'|'shein';
interface Offer {
  marketplace: Marketplace;
  externalId: string;          // id do produto na loja (chave de dedupe)
  title: string;
  url: string;                 // url original
  affiliateUrl?: string;       // preenchido na etapa 4
  imageUrl: string;
  price: number;               // centavos
  originalPrice?: number;      // centavos
  discountPct?: number;        // calculado, não confiado da loja
  coupon?: string;
  installments?: { count: number; value: number; interestFree: boolean };
  unitPrice?: { value: number; unit: string };  // "R$ 7,99 / L"
  rating?: number;             // 0–5 (AliExpress converte % de aprovação)
  reviews?: number;
  sales?: number;
  category?: string;
  raw?: unknown;
}
```

## Adaptadores de marketplace

Interface única:
```ts
interface MarketplaceAdapter {
  id: Marketplace;
  status: 'estavel'|'fragil'|'experimental';
  testCredentials(c): Promise<{ok: boolean; message: string}>;
  search(c, filtros, limite): Promise<Offer[]>;
  fromUrl?(c, url): Promise<Offer>;            // disparo manual
  affiliateLink(c, offer): Promise<string>;
}
```

| Loja | Fonte | Status | O que já se sabe |
|---|---|---|---|
| AliExpress | Open Platform, `https://api-sg.aliexpress.com/sync`, `aliexpress.affiliate.product.query`, assinatura HMAC-SHA256 hex maiúsculo, `sign_method=sha256`, timestamp em ms | estável | Já implementado em `01-promocoes-afiliados/n8n/gerar-assinatura-aliexpress.code.js` — portar. Cupom em `promo_code_info.promo_code`. Nota = `evaluate_rate` (%) → escala 0–5. Vendas = `lastest_volume` |
| Shopee | API GraphQL de afiliados (AppID + Secret, assinatura SHA256 no header) | estável | Confirmar endpoint e formato da assinatura na documentação oficial do painel de afiliados antes de codar. Shopee quase nunca devolve preço original nem cupom |
| KaBuM, Nike, Adidas | Data feed de produtos da Awin (Publisher ID + chave) | estável (a confirmar) | Baixar feed (CSV/XML), indexar em tabela local, buscar ofertas com desconto. Confirmar formato do feed com uma conta real |
| Amazon | Scraping das Ofertas do Dia por categoria (node id) + link com `?tag=`; link curto via SiteStripe usando cookies do usuário | frágil | Sem API de Associados. Pode quebrar quando a página mudar ou houver captcha. Rodar com Playwright, poucos acessos, cache |
| Mercado Livre | Scraping da página de ofertas (tipo: relâmpago / do dia, por categoria) + geração do link meli.la usando o cookie de sessão do painel de afiliados | frágil | O concorrente admite bloqueio por WAF no disparo manual. Descobrir a chamada que o painel de afiliados usa para gerar o link (DevTools, conta real do Guilherme) antes de codar. Cookie expira → aviso crítico |
| Temu, Shein | link de afiliado com Share ID / `url_from` | experimental | O próprio concorrente marca "em manutenção". Última fase |

Regra: o adaptador nunca derruba o ciclo. Erro → registra, gera aviso, segue para a próxima loja.

## Motor de template (`packages/core/template`)

- Entrada: texto do template, `Offer`, texto extra da loja, canal (`whatsapp`|`telegram`).
- Separa variantes por linha contendo só `---`; sorteia uma (aleatório com semente por item, para o preview e o envio baterem).
- Variáveis: `{titulo} {preco} {preco_antigo} {desconto} {preco_completo} {link} {marketplace} {preco_por_unidade} {cupom} {texto_extra} {nota} {avaliacoes} {cta}` + `{headline}`, `{bloco_cupom}` e `{preco_de_por}` (acrescentadas na Fase 1 para o Padrão IntelligentFlow). `{desconto}` sai como `46%`; `{cupom}` em caixa alta.
- Linha formada só por variáveis que ficaram vazias some inteira (vale para `{texto_extra}`, `{cupom}` etc.), não só as `_line`.
- Variáveis de linha (`{cupom_line}`, `{parcelamento_line}`, `{preco_por_unidade_line}`): viram `\n🏷️ Cupom: X`, `\n💳 Em 5x de R$ 29,98 sem juros`, `\n📏 R$ 7,99 / L` quando há dado, ou string vazia (e a linha some, sem deixar linha em branco dupla).
- `{preco_completo}`: com preço antigo confiável → `De ~R$ 279,90~ por *R$ 149,90* (46% OFF)`; sem → `Por *R$ 149,90*`.
- Formatação de preço: `Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'})`. **A variável já inclui "R$"** (o concorrente duplica "R$ R$" no preview — teste obrigatório contra isso).
- Saída WhatsApp: `*negrito*`, `_itálico_`, `~riscado~`, `` `código` `` (cupom). Saída Telegram: converte para HTML (`<b>`, `<i>`, `<s>`, `<code>` no cupom), escapando `< > &` do título. Marcação que vier dentro do dado da loja nunca é interpretada (ver registro da Fase 1 em `03-FASES.md`).
- Telegram com foto: limite 1024 caracteres na legenda, contados como texto visível em UTF-16 → se passar (`excedeLegenda`), envia foto e depois o texto.

## Card de imagem

Portar `01-promocoes-afiliados/n8n/montar-html-do-card.code.js` para um template HTML no worker, renderizado com Playwright em 1080×1350, salvo no Supabase Storage (bucket `cards`, URL pública assinada). Respeitar `docs/PADRAO-MARCA.md` (ler a seção do card antes de mexer; tem um bug histórico documentado no CONTEXTO.md).

## WhatsApp (Evolution API)

- Uma instância por conta: nome `if-<8 hex do account_id>`.
- Painel → worker (JWT, ver "Painel → worker") → Evolution API (a chave da Evolution nunca vai para o navegador).
- Endpoints usados: criar instância, conectar (QR), código de pareamento, estado da conexão, buscar grupos, informações do convite / entrar por convite, enviar texto, enviar mídia (imagem + legenda), código de convite do grupo (para Convite Automático), logout, apagar instância. Conferir nomes exatos na versão da Evolution instalada.
- Webhooks para o worker: `CONNECTION_UPDATE`, `QRCODE_UPDATED`, `GROUP_PARTICIPANTS_UPDATE` (monitoramento).
- Anti-ban: só grupos; intervalo aleatório entre envios; teto por hora por instância; pausa automática após 3 falhas seguidas.

## Telegram (implementado na Fase 2, parte A)

- **Conectar** (`POST /telegram/conectar`): token do @BotFather → `getMe` → `setWebhook` em `https://api.intelligentflow.app.br/tg/{account_id}` com `secret_token` aleatório por conta, `allowed_updates: ["my_chat_member"]` e `drop_pending_updates` → grava o token cifrado (AES-256-GCM) e o `bot_username` em `channel_telegram`. O banco guarda só o **SHA-256** do segredo do webhook (`webhook_secret`). O mesmo bot não pode estar em duas contas (o webhook de uma roubaria as atualizações da outra) → 409. Trocar de bot tira o webhook do antigo.
- **Webhook** (`POST /tg/{account_id}`): recusa (401) sem o header `X-Telegram-Bot-Api-Secret-Token` ou com segredo errado; mesma resposta para conta inexistente. `my_chat_member` (`apps/worker/src/telegram/chatMember.ts`):
  - bot virou admin (no canal, com permissão de publicar) → upsert em `destinations` (`channel = 'telegram'`, `external_id` = chat_id, `active`, `is_admin`);
  - saiu / removido / proibido de enviar → `active = false` (a linha fica, por histórico);
  - em grupo, deixou de ser admin mas continua → `is_admin = false`;
  - adicionado só como membro comum → não cria destino (use "Adicionar por @").
- **Limitação real**: `my_chat_member` só chega quando o status do bot **muda**. Grupo/canal em que o bot já era admin antes de conectar não aparece sozinho. Por isso existe **Adicionar por @canal ou chat_id** (`POST /telegram/destinos`): `getChat` + `getChatMember(bot)`; só grava se o bot pode postar (canal: admin com `can_post_messages`; grupo: admin, ou membro se o grupo deixa membros enviarem). A tela explica: "Se o bot já era admin antes de conectar, remova e adicione de novo, ou adicione pelo @ do canal".
- **Envio** (`apps/worker/src/telegram/envio.ts`): `sendPhoto` com legenda HTML; se `excedeLegenda`, foto e depois `sendMessage`; sem foto, `sendMessage`. Erro 400 com `migrate_to_chat_id` (grupo virou supergrupo) → troca o `external_id` do destino e reenvia uma vez (se o supergrupo já existia como outro destino, desativa o antigo e cria aviso). Erro 403 → destino inativo + aviso crítico em `alerts` (código `tg_bot_removido:<destino>`, sem duplicar aviso aberto).
- **Mensagem de teste** (`POST /telegram/destinos/{id}/teste`): oferta fictícia no template "Padrão IntelligentFlow" do `packages/core`, só texto (não depende de imagem de terceiros), no máximo 1 a cada 10 s por conta (memória do processo; o worker é um só).
- **Desconectar** (`POST /telegram/desconectar`): `deleteWebhook` (mesmo que falhe) + apaga token, segredo e @. Os destinos ficam.
- O bot @OfertasPromocoesBR_bot é usado hoje pelo n8n só para **enviar** (sem webhook nem `getUpdates`), então o `setWebhook` não quebra o n8n. Se algum fluxo do n8n passar a usar `getUpdates`, ele para de funcionar quando o bot estiver conectado aqui.

## Segurança

- RLS em todas as tabelas por `account_id` via `account_members`.
- Credenciais: o painel manda o segredo ao worker (JWT), que testa e só grava (cifrado AES-256-GCM, `iv` + `tag` + `ciphertext`) se o teste passar. O painel só lê `configured`, `last_test_at`, `last_test_ok`, `last_error`.
- Cifragem (`apps/worker/src/cripto.ts`): IV de 12 bytes novo a cada gravação; o contexto (ex.: `channel_telegram.token:<account_id>`) entra como AAD, então um segredo copiado para a linha de outra conta não decifra. Trocar ou perder a `CREDENTIALS_KEY` invalida todos os segredos salvos (reconectar).
- Worker exposto só via HTTPS pelo **Nginx Proxy Manager** da VPS (contêiner `npm`, rede `npm_default`); o contêiner `if-worker` não publica porta no host. Rotas do painel exigem o JWT do Supabase; `WORKER_TOKEN` deixou de existir.
- Funções `handle_new_user()` e `rls_auto_enable()` sem `execute` para `anon`/`authenticated`; `is_member` sem `execute` para `anon` (migration 0004).
- Cookies de ML/Amazon são dados sensíveis do usuário: mesma criptografia, nunca em log.

## Ambiente

Variáveis (worker, `deploy/vps/.env.example`): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CREDENTIALS_KEY` (32 bytes base64), `PUBLIC_API_URL` (`https://api.intelligentflow.app.br`), `CORS_ORIGINS` (opcional). Entram depois: `DATABASE_URL` (pg-boss, Fase 4), `EVOLUTION_URL`, `EVOLUTION_API_KEY` (Fase 2 parte B), `PUBLIC_BASE_URL` (links, ex.: `https://go.intelligentflow.app.br`). `TZ=America/Sao_Paulo` fica no docker-compose.
Painel: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (chave `sb_publishable_...`; se vazia, o painel usa `VITE_SUPABASE_ANON_KEY`, que é onde ela está hoje no Netlify — decisão de 07/10/2026), `VITE_WORKER_URL`.
Deploy na VPS: `docs/DEPLOY-VPS.md`.
