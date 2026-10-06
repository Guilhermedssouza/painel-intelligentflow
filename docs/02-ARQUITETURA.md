# Arquitetura — Painel IntelligentFlow

## Visão geral

```
[Painel React (Netlify)] ──Supabase JS──> [Supabase: Auth + Postgres + RLS + Edge Functions]
                                                   │  ▲
                                   pg-boss (fila)  │  │ service role
                                                   ▼  │
                                  [Worker Node na VPS Hostinger (Docker)]
                                   ├─ adaptadores de marketplace (busca + link afiliado)
                                   ├─ motor de filtros e template (packages/core)
                                   ├─ render do card (Playwright)
                                   ├─ agendador (ciclos de automação, convite, transmissão)
                                   ├─ envio: Evolution API (WA) e Bot API (TG)
                                   └─ HTTP: webhooks (Evolution, Telegram), redirecionador de links, páginas ponte
                                  [Evolution API na VPS] ── WhatsApp
```

Por que worker próprio e não n8n: cada grupo tem regras diferentes configuradas pelo painel (lojas, categorias, filtros, template, destinos, limites, janelas). No n8n isso vira um fluxo cheio de IFs lendo planilha, difícil de testar. O n8n atual (`01-promocoes-afiliados/n8n`) vira **referência de lógica**: assinatura AliExpress, filtros e card já resolvidos lá devem ser portados para TypeScript, não reescritos do zero.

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
- Painel → Edge Function `whatsapp-*` → worker → Evolution API (a chave da Evolution nunca vai para o navegador).
- Endpoints usados: criar instância, conectar (QR), código de pareamento, estado da conexão, buscar grupos, informações do convite / entrar por convite, enviar texto, enviar mídia (imagem + legenda), código de convite do grupo (para Convite Automático), logout, apagar instância. Conferir nomes exatos na versão da Evolution instalada.
- Webhooks para o worker: `CONNECTION_UPDATE`, `QRCODE_UPDATED`, `GROUP_PARTICIPANTS_UPDATE` (monitoramento).
- Anti-ban: só grupos; intervalo aleatório entre envios; teto por hora por instância; pausa automática após 3 falhas seguidas.

## Telegram

- Token criptografado. Webhook `POST /tg/{account_id}/{secret}` no worker.
- `my_chat_member` → grava/atualiza o chat em `channels_telegram` quando o bot é adicionado/removido como admin.
- Envio: `sendPhoto` (legenda HTML) ou `sendMessage`.

## Segurança

- RLS em todas as tabelas por `account_id` via `account_members`.
- Credenciais: Edge Function `save-credential` recebe o segredo, chama o worker `POST /credentials/test`, e só grava (cifrado AES-256-GCM, `iv` + `tag` + `ciphertext`) se o teste passar. O painel só lê `configured`, `last_test_at`, `last_test_ok`, `last_error`.
- Worker exposto só via HTTPS (Caddy/Traefik), rotas internas exigem `WORKER_TOKEN`.
- Cookies de ML/Amazon são dados sensíveis do usuário: mesma criptografia, nunca em log.

## Ambiente

Variáveis (worker): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` (pg-boss), `CREDENTIALS_KEY` (32 bytes base64), `WORKER_TOKEN`, `EVOLUTION_URL`, `EVOLUTION_API_KEY`, `PUBLIC_BASE_URL` (ex.: `https://go.intelligentflow.app.br`), `TZ=America/Sao_Paulo`.
Painel: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
