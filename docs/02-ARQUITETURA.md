# Arquitetura — Painel IntelligentFlow

## Visão geral

```
[Painel React (Netlify)] ──Supabase JS (leitura, RLS)──> [Supabase: Auth + Postgres + RLS + Storage]
        │                                                        │  ▲
        │ HTTPS + access_token do Supabase        pg-boss (fila) │  │ service_role
        ▼                                                        ▼  │
[Nginx Proxy Manager na VPS] ──rede npm_default──> [Worker Node "if-worker" (Docker), api.intelligentflow.app.br]
                                   │  rede if_internal (sem porta no host, sem domínio)
                                   └──> [if-evolution :8080] ── [if-evolution-postgres] [if-evolution-redis]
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
- Rotas públicas com conta na URL: os webhooks `POST /tg/:accountId` (Telegram) e `POST /wa/webhook/:accountId` (Evolution), cada um autenticado pelo segredo daquela conta (ver Telegram e WhatsApp).
- Com mais de uma conta por usuário (ainda não existe), vale a de menor `account_id` — no worker e no painel.
- CORS só para `https://painel-intelligentflow.netlify.app` e `http://localhost:5173` (`CORS_ORIGINS` sobrescreve). A CSP do Netlify libera o worker em `connect-src`.
- Leituras simples continuam direto no Supabase pelo painel (RLS). O worker é para ações com segredo ou com serviço externo.
- Worker: Hono + `@hono/node-server`, Node 22 (mínimo 20), tudo empacotado pelo tsup num arquivo só.

## Decisões do dono para a Fase 4 (07/10/2026)

- **O n8n é desligado no deploy da Fase 4A.** O painel passa a ser a ÚNICA fonte de posts no "Ofertas e Promoções BR" (dois robôs no mesmo canal = post duplicado e teto estourado).
- **Formato de envio = RODADAS.** Cada automação tem: intervalo entre rodadas (15, 20, 30, 45 min, 1h, 2h, 3h, 4h, 5h; **mínimo 15 min**), janela BRT (início/fim), itens por rodada **por canal** (Telegram e WhatsApp separados) e intervalo aleatório entre posts (Telegram 60–180 s, WhatsApp 120–300 s).
- **Padrões**: intervalo 3h, janela 08:00–22:00, Telegram 10 por rodada, WhatsApp 3 por rodada (número novo; o dono sobe para 5 depois de uma semana), "Enviar no WhatsApp" **desligado** até o número ser conectado.
- **Várias automações ao mesmo tempo** (ex.: "Tecnologia" a cada 30 min e "Achados do dia" a cada 3h, no mesmo canal): por isso **tetos e dedupe são POR DESTINO**, não por grupo.
- Tetos por destino (somam todas as automações e o envio manual): Telegram 15/h e 60/dia, WhatsApp 6/h e 25/dia (decisão: 30 a 60 posts/dia no Telegram para não cansar quem segue); instância do WhatsApp 20 mensagens/h somando os grupos.

## Fluxo de uma oferta

1. **Agendador** (a cada minuto) verifica quais automações têm rodada vencida dentro da janela de horário (detalhes em "Automações por rodadas").
2. **Busca**: para a loja sorteada (Mix) ou para cada loja com busca automática, chama o adaptador com os filtros do(s) grupo(s) → lista normalizada de `Offer`.
3. **Filtro** (`packages/core/filters`): desconto mín./máx., preço, vendas, nota, avaliações, keywords (palavra inteira, sem acento), deduplicação (mesmo produto não volta ao **mesmo grupo** em X dias, padrão 7: vale a fila e os `dispatches` enviados). Desconto: calculado pelos preços; sem preço antigo, vale o % **informado pela loja** (Shopee), registrado como origem `informado_loja`; sem desconto nenhum a oferta só passa se o grupo tiver "Aceitar ofertas sem desconto informado" ligado (`accept_without_discount`).
4. **Link de afiliado**: **só para quem vai entrar na fila** (em lote), o adaptador gera o link curto (meli.la, amzn.to, s.shopee, s.click.aliexpress.com/e/_...). Link com mais de 100 caracteres (`MAX_CHARS_LINK`) = a oferta não entra ("link longo").
5. **Fila**: `queue_items` com status `pendente`, vinculada ao grupo de disparo.
6. **Envio**: no ciclo de disparo (Fase 4; na Fase 3B é o "Enviar agora" manual), renderiza template (variante sorteada pelo id do item) → imagem (foto ou card) → envia a cada destino com intervalo aleatório de 8–20 s entre destinos de WhatsApp (anti-ban) → grava `dispatches` (um por destino) → marca item `enviado` (ao menos um destino recebeu) ou `falhou`.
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
| AliExpress | Open Platform, `https://api-sg.aliexpress.com/sync`, `aliexpress.affiliate.product.query`, assinatura HMAC-SHA256 hex maiúsculo, `sign_method=sha256`, timestamp em ms | estável | **Implementado na Fase 3A** (`apps/worker/src/marketplaces/aliexpress.ts`). Detalhes abaixo |
| Shopee | API GraphQL de afiliados (AppID + Secret, assinatura SHA256 no header) | estável | **Implementado na Fase 3A** (`apps/worker/src/marketplaces/shopee.ts`). Detalhes abaixo |
| KaBuM, Nike, Adidas | Data feed de produtos da Awin (Publisher ID + **URL completa do feed** gerada em Toolbox → Create-a-Feed, com produto, preço atual, preço antigo, imagem e categoria; corrigido em 20/10 a partir do concorrente) | estável (a confirmar) | Baixar feed (CSV/XML), indexar em tabela local, buscar ofertas com desconto. Confirmar formato do feed com uma conta real. `awinmid` KaBuM 17729, Nike BR 17652 |
| Amazon | Scraping das Ofertas do Dia por categoria (node id) + link com `?tag=`; link curto via SiteStripe usando cookies do usuário | frágil | Sem API de Associados. Pode quebrar quando a página mudar ou houver captcha. Rodar com Playwright, poucos acessos, cache. [20/10] O concorrente diz que a Amazon é "abastecida automaticamente para proteger a conta contra bloqueios": a busca **não usa os cookies do usuário** (cookies só para o SiteStripe). Seguir o mesmo: busca sem conta, conta só para o link. Antes da 7B, procurar no painel de Associados uma vitrine interna como a do hub do ML |
| Mercado Livre | **Busca:** endpoint interno do programa de afiliados `POST /affiliate-program/api/hub/search` (palavra-chave, categoria, mais vendidos, ganhos extras; preço atual, preço antigo, comissão) com o cookie de sessão; plano C: página `/ofertas` (JSON embutido; relâmpago/do dia por categoria). **Link:** `POST /affiliate-program/api/v2/affiliates/createLink` → `meli.la`. Detalhes em `01-ESPECIFICACAO-TELAS.md` §2.1 | frágil | **Corrigido em 20/10/2026.** A 7A (PR #10) foi pela API oficial `api.mercadolibre.com/sites/MLB/search`, que dá **403** mesmo com token de app (não documentada para palavra-chave): não usar. O hub foi visto e testado no navegador do dono; **chamada pela VPS ainda não testada** (Fase 7A.3). Cookie expira → aviso crítico |
| Temu, Shein | link de afiliado com Share ID / `url_from` | experimental | O próprio concorrente marca "em manutenção". Última fase. Temu: Share ID = parâmetro `refer_share_id`, o link é montado sem cookie. Shein: id numérico do fim de `url_from=affiliate_koc_...` |

Regra: o adaptador nunca derruba o ciclo. Erro → registra, gera aviso, segue para a próxima loja.

Interface real (`apps/worker/src/marketplaces/tipos.ts`): `validar(campos)` (formato, sem rede) → `testCredentials(c)` devolve `{ok}` ou `{ok:false, tipo:'credencial'|'temporario', mensagem}` → `search(c, {keyword, limite, pagina})` devolve `Offer[]` **já com `affiliateUrl`** (oferta sem link de afiliado, sem imagem ou sem preço em BRL é descartada) → `affiliateLink(c, offer)`. `credencial` = a loja recusou (card vira ERRO no retest); `temporario` = rede, timeout, 5xx, limite (não marca ERRO).
HTTP comum (`http.ts`): timeout de 15 s por chamada, 1 nova tentativa só em erro de rede/timeout/5xx (4xx não repete). Erro esperado vira `ErroMarketplace` com mensagem em português; erro inesperado vira 500 na rota, nunca derruba o processo.

### Credenciais de marketplace (decisão de 07/10/2026, Fase 3 parte A)

Substitui a Edge Function `save-credential` do plano antigo. Mesmo padrão da Fase 2A: painel → worker direto com o JWT, conta do middleware `exigirConta`, nunca do corpo.

| Rota (JWT) | O que faz |
|---|---|
| `POST /credentials/:marketplace` `{ campos }` | junta com o salvo (campo em branco = mantém o valor salvo) → `validar` → limite → `testCredentials` → **só se ok**: cifra os campos secretos (um JSON só, AES-256-GCM, AAD `marketplace_credentials.secret:<loja>:<conta>`) e faz upsert em `marketplace_credentials` com `public_fields` (só o que não é segredo, ex.: `tracking_id`), `status='conectado'`, `last_test_at`, `last_test_ok=true`, `last_error=null`. **Falhou**: não grava o segredo novo, não apaga o anterior, devolve a mensagem exata; se já havia credencial, grava `last_error` e `last_test_ok=false` (status fica como estava). 400 = credencial recusada, 502 = falha temporária, 429 = limite |
| `POST /credentials/:marketplace/retest` | testa a salva. Recusada → `status='erro'`; temporária → só `last_error`/`last_test_ok=false`; segredo que não decifra (CREDENTIALS_KEY trocada) → `erro` "configure de novo" |
| `DELETE /credentials/:marketplace` | desconectar: apaga a linha (a view passa a não mostrar a loja = NÃO CONFIGURADO) |
| `POST /marketplaces/:marketplace/preview` `{ keyword, limit }` | "Testar busca": `search` com a credencial salva, até 10 ofertas, **sem filtro de grupo e sem gravar nada**, sem `raw` |

- Lojas sem adaptador nesta fase → 400 "X fica disponível na Fase N". Loja inexistente → 404.
- Limite: 1 teste a cada 10 s por conta e loja (Testar e Salvar + Testar de novo); "Testar busca" tem o seu, também 10 s por conta e loja. Em memória do worker (um processo), como o teste do Telegram. Erro de formato não gasta o limite.
- Quais campos são segredo vem do catálogo do core (`MARKETPLACES[].campos[].segredo`, `packages/core/src/marketplaces.ts`). AliExpress: `app_key` e `app_secret` cifrados, `tracking_id` público. Shopee: `app_id` e `secret` cifrados, nada público. (O App Key/AppID não são senhas, mas vão cifrados por cautela; o painel não precisa deles.)
- `updated_at` = quando o segredo foi salvo (registrar um teste não mexe nele): é a data do "•••• salvo em {data}" do modal.
- O segredo nunca volta na resposta e nunca vai para log: `apps/worker/src/log.ts` redige campos e trechos `chave=valor` com secret, app_secret, cookie, token, sign, signature, authorization, app_key, app_id; o `onError` do app também passa por ele. Testes: `test/rotasMarketplaces.test.ts` (resposta e console sem segredo; conferido por mutação) e `test/log.test.ts`.
- Isolamento: conta B não testa, não lê (nem herda campo em branco), não apaga e não busca com a credencial da A; segredo copiado para a linha da B não decifra (AAD). `test/rotasMarketplaces.test.ts`.
- Nenhuma migration nova: `marketplace_credentials` e a view `marketplace_status` já existiam (0001 + 0004).
- Limite do plano (`plans.max_marketplaces`) **ainda não é aplicado** ao salvar (Fase 10); o Dashboard mostra "x / limite" (owner = ∞).

### AliExpress (implementado na Fase 3A)

Regras confirmadas em 08/09/2026 com o API Explorer (não pesquisar de novo): gateway `https://api-sg.aliexpress.com/sync` (GET com a URL pronta), `sign_method=sha256`, `sign` = HMAC-SHA256(chave = app_secret, mensagem = `chaveValor…` com as chaves em ordem ASCII) em hex maiúsculo, `timestamp` = `Date.now()` em ms, **sem `v` e sem `format`**, **sem `session` e sem `access_token`** (o IllegalAccessToken de 07/10/2026 no API Explorer veio só porque o formulário obriga mandar session). `montarUrlAliExpress` lança erro se alguém tentar pôr session/access_token; teste garante que a URL chamada não tem.
- Parâmetros da busca: `keywords`, `page_no`, `page_size` (1–50), `sort=LAST_VOLUME_DESC` (válidos: `SALE_PRICE_ASC/DESC`, `LAST_VOLUME_ASC/DESC`), `target_currency=BRL`, `target_language=PT`, `ship_to_country=BR`, `tracking_id`, `fields` só com o que o Offer usa. Nomes conferidos contra a lista de parâmetros do método reproduzida no SDK público `ae_sdk` (npm) e no comentário do n8n; a página oficial ([API Document do product.query](https://openservice.aliexpress.com/doc/api.htm#/api?cid=21407&path=aliexpress.affiliate.product.query&methodType=GET/POST)) estava bloqueada pelo proxy da sessão de 07/10/2026 e **precisa ser conferida pelo Guilherme** (ver PR).
- Mapeamento: preço em centavos de `target_sale_price` / `target_original_price` (BRL); moeda alvo diferente de BRL ou sem `target_sale_price` → descarta (nunca o campo em USD). `discountPct` **calculado** dos dois preços (o campo `discount` da loja fica em `raw`). Nota = `evaluate_rate` (% de aprovação) → 0–5. Vendas = `lastest_volume`. Cupom = `promo_code_info.promo_code`. Imagem = `product_main_image_url` (ausente = oferta vem com `imageUrl` vazio e o pipeline descarta como "sem imagem"). `affiliateUrl` da busca = `promotion_link`, que vem **longo** (`s.click.aliexpress.com/s/...`, ~750 caracteres).
- **Preço sem imposto (07/10/2026)**: a API devolve o preço **sem** o imposto de importação (produto de R$ 5,31 custava R$ 6,45 no carrinho). Os 7 templates prontos têm `{imposto_line}` logo abaixo da linha de preço: `🧾 + impostos de importação no checkout` quando a loja é `aliexpress`, vazio nas outras. **Não estimamos valor de imposto.**
- **Link curto (3B)**: a busca **não** gera links. `linksCurtos(cred, ofertas)` chama `aliexpress.affiliate.link.generate` em lotes de 20 URLs (`source_values` = `product_detail_url`, `promotion_link_type` = `TIPO_LINK_ALIEXPRESS` = `'0'`, `tracking_id`), **só para as ofertas aprovadas que vão entrar na fila** (e para as 10 do "Testar busca"). O link é casado pela URL enviada (`source_value`), nunca por posição. Sem link ≤ 100 caracteres, a oferta não entra ("link longo"). **Sem confirmar (proxy bloqueia a AliExpress):** os SDKs públicos só dizem que o tipo 0 é "normal link, standard commission" e o 2 é "hot link, hot product commission" (`ae_sdk` 0.6.0, `Affiliate_Generate_Affiliate_Links_Params`); nenhum diz qual devolve o formato curto `/e/_xxxx`. Conferir no "Testar busca" (mostra o tamanho do link); se vier longo, trocar a constante para `'2'`.
- **Ordenação**: `sort=LAST_VOLUME_DESC` (volume de vendas, o valor do tipo `AE_Sort_Filter` do `ae_sdk`/`aliexpress-api`) **já era a ordem da 3A**. "Fone" trazendo organizador de cabo primeiro é a própria ordem por vendas (itens populares casam com a palavra pela descrição); o remédio é o filtro por título: a keyword obrigatória do grupo tem que aparecer no título ("Título sem a palavra-chave" nos descartes). Medir antes/depois com a fixture sintética não prova nada sobre a ordem real: **conferir no "Testar busca" e no resumo de descartes**.
- `testCredentials` = product.query com `page_size=1` e `keywords=fone`. Erros mapeados (código/mensagem do gateway): assinatura (`IncompleteSignature`…) → "confira o App Secret"; `isv.appkey-not-exists` → "App Key não existe"; limite (`ApiCallLimit`, `AppCallLimited`…) e permissão (`InsufficientISVPermissions`…) → "App em modo Test na AliExpress: peça 'apply app online' no App Console"; tracking, timestamp e sessão têm mensagem própria. **Os textos exatos que aparecerem com a conta real devem ser acrescentados em `traduzirErroAliExpress`.**
- **hotproduct.query** (Advanced API, pedido em 07/10/2026, ainda não aprovado): quando aprovar, trocar `METODO_BUSCA_ALIEXPRESS` em `aliexpress.ts` para `'aliexpress.affiliate.hotproduct.query'`. Parâmetros e campos são os mesmos; o envelope da resposta (`…_hotproduct_query_response`) já é aberto pelo nome do método em `envelopeDe`. Rodar o teste de busca na tela depois de trocar.

### Shopee (implementado na Fase 3A)

Confirmado no n8n em 05/09/2026 e igual ao que fazem os SDKs públicos (npm `n8n-nodes-shopee-affiliate`, cuja documentação aponta para a oficial [affiliate.shopee.com.br/open_api/document](https://affiliate.shopee.com.br/open_api/document), que exige login e estava bloqueada pelo proxy da sessão): `POST https://open-api.affiliate.shopee.com.br/graphql`, corpo `{ "query": "..." }`, header `Authorization: SHA256 Credential={AppId}, Timestamp={Timestamp}, Signature={Signature}`, `Signature` = SHA-256 hex de `AppId + Timestamp + Payload + Secret`, Timestamp em **segundos**, Payload = **a mesma string** que vai no body (o adaptador assina e envia a mesma variável; reassina a cada tentativa).
- Query (3A, ainda usada no teste de credencial e como reserva): `productOfferV2(listType: 0, sortType: 5, page, limit, keyword)` com `itemId productName imageUrl priceMin priceMax priceDiscountRate ratingStar sales commissionRate offerLink shopName periodStartTime periodEndTime` e `pageInfo { hasNextPage }`. `listType:1 + sortType:2` voltou vazio no n8n; `listType:0 + sortType:5` trouxe produtos. `limit` máx. 500. Palavra-chave entra como literal GraphQL escapado (`JSON.stringify`). Constantes em `shopee.ts`.
- **Busca por palavra-chave (3B)**: `productOfferV2(sortType: 2, page, limit, keyword)` — **sem `listType`**, ordenada por **mais vendidos**. Motivo (produção, 07/10/2026): `listType 0 + sortType 5` (herdado do n8n) trouxe produtos com 0 a 2 vendas. No SDK público `n8n-nodes-shopee-affiliate` 0.0.6, `listType 0` é "Recommendation product list, **not available to sort**" (a ordem por comissão era ignorada) e a operação "Search Products" não manda `listType`; `sortType` = 1 Relevance, **2 Items Sold**, 3 Price Desc, 4 Price Asc, 5 Commission Desc. **Sem confirmar** (a documentação oficial exige login e o proxy bloqueia a Shopee): se a 1ª página voltar vazia, o adaptador tenta uma vez a consulta da 3A. O pipeline pagina até 3 páginas por palavra, parando quando já há aprovadas suficientes.
- **Sem preço original e sem cupom**: `originalPrice` e `coupon` ficam `undefined`; o post sai "Por R$ X" e **nunca mostra "De R$"**. `priceDiscountRate` é o número **da loja** (a Shopee o informa só em parte dos produtos; na maioria vem vazio): vai em `raw` e em `discountPct` normalizado (`normalizarDescontoLoja`: valor entre 0 e 1 é fração, 0,48 → 48). O filtro do core usa esse número **quando não há preço original** (`descontoDaOferta`), registra a origem `informado_loja` no item da fila e mostra "(informado pela loja)" na tela; sem desconto nenhum, a oferta é descartada ("sem desconto informado") a menos que o grupo ligue "Aceitar ofertas sem desconto informado".
- Preço: `priceMin` tratado como decimal com ponto, em texto ou número (`"149.9"` → 14990, `"0.99"` → 99, `"1234.5"` → 123450), convertido sem float (`centavosDeDecimal`). Se a resposta real vier em outro formato (ex.: centavos inteiros), o teste de busca na tela mostra preço 100× errado: corrigir aqui.
- Link de afiliado = `offerLink`. Sem imagem ou sem `offerLink` → descartada.
- Erros GraphQL: `extensions.code` 10020 (assinatura/credencial) → "confira o AppID e o Secret"; 10030 ou HTTP 429 → limite (temporário); 10031/10035/403 → "sua conta ainda não tem acesso à Open API". Códigos tirados de SDKs públicos: conferir com a conta real.
- **Categorias**: `productOfferV2` aceita `productCatId` (e `listType` 3/4 com `matchId` = id de categoria) segundo o SDK público, mas **não há como confirmar a origem dos ids** sem chamada real. Decisão: busca **só por palavra-chave**; nenhuma tabela de ids inventada. A tela de Grupos (3B) **não** oferece "Categoria da Shopee" (select oculto, com texto explicando); `shopee_category` é sempre `all`.

## Motor de template (`packages/core/template`)

- Entrada: texto do template, `Offer`, texto extra da loja, canal (`whatsapp`|`telegram`).
- Separa variantes por linha contendo só `---`; sorteia uma (aleatório com semente por item, para o preview e o envio baterem).
- **Templates prontos sem `{imposto_line}`** (decisão do dono, 07/10/2026): saiu dos 7 prontos e do template de grupo novo; a variável continua existindo para quem quiser escrever. Grupos já salvos com ela continuam com ela até alguém editar o template.
- **Keyword aceita plural simples** (07/10/2026): "fone" casa "fones" e vice-versa, por palavra (inclusive bloqueadas); continua palavra inteira, sem acento e sem caixa.
- Variáveis: `{titulo} {preco} {preco_antigo} {desconto} {preco_completo} {link} {marketplace} {preco_por_unidade} {cupom} {texto_extra} {nota} {avaliacoes} {cta}` + `{headline}`, `{bloco_cupom}` e `{preco_de_por}` (acrescentadas na Fase 1 para o Padrão IntelligentFlow) + `{imposto_line}` (3B: `🧾 + impostos de importação no checkout` só na AliExpress; vazia nas outras lojas e a linha some). `{desconto}` sai como `46%`; `{cupom}` em caixa alta.
- Linha formada só por variáveis que ficaram vazias some inteira (vale para `{texto_extra}`, `{cupom}` etc.), não só as `_line`.
- Variáveis de linha (`{cupom_line}`, `{parcelamento_line}`, `{preco_por_unidade_line}`): viram `\n🏷️ Cupom: X`, `\n💳 Em 5x de R$ 29,98 sem juros`, `\n📏 R$ 7,99 / L` quando há dado, ou string vazia (e a linha some, sem deixar linha em branco dupla).
- `{preco_completo}`: com preço antigo confiável → `De ~R$ 279,90~ por *R$ 149,90* (46% OFF)`; sem → `Por *R$ 149,90*`.
- Formatação de preço: `Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'})`. **A variável já inclui "R$"** (o concorrente duplica "R$ R$" no preview — teste obrigatório contra isso).
- Saída WhatsApp: `*negrito*`, `_itálico_`, `~riscado~`, `` `código` `` (cupom). Saída Telegram: converte para HTML (`<b>`, `<i>`, `<s>`, `<code>` no cupom), escapando `< > &` do título. Marcação que vier dentro do dado da loja nunca é interpretada (ver registro da Fase 1 em `03-FASES.md`).
- Telegram com foto: limite 1024 caracteres na legenda, contados como texto visível em UTF-16 → se passar (`excedeLegenda`), envia foto e depois o texto.

## Card de imagem

Portar `01-promocoes-afiliados/n8n/montar-html-do-card.code.js` para um template HTML no worker, renderizado com Playwright em 1080×1350, salvo no Supabase Storage (bucket `cards`, URL pública assinada). Respeitar `docs/PADRAO-MARCA.md` (ler a seção do card antes de mexer; tem um bug histórico documentado no CONTEXTO.md).

## WhatsApp (Evolution API) — implementado na Fase 2, parte B (07/10/2026)

**Versão fixa: Evolution API v2.3.7** (última estável em 07/10/2026, publicada em 05/12/2025; 2.4.0-rc1/rc2 ignoradas). Imagem `evoapicloud/evolution-api:v2.3.7@sha256:1bd8afc4…` no `deploy/vps/docker-compose.yml`. Nunca `latest`: em 07/10/2026 a tag `latest` apontava para uma build da linha 2.4.0-rc. Trocar de versão = reler o `env.example` e as rotas da tag nova e registrar aqui.

**Infra** (`deploy/vps/docker-compose.yml`): `evolution` + `evolution-postgres` (banco só dela) + `evolution-redis` (cache), todos **só** na rede `if_internal` (bridge criada pela stack), sem porta no host, sem domínio, Manager e docs desligados (`SERVER_DISABLE_MANAGER`, `SERVER_DISABLE_DOCS`). O `if-worker` fica em `npm_default` (Proxy Manager) **e** `if_internal`, e chama `http://evolution:8080` (porta padrão `SERVER_PORT` da tag) com o header `apikey` = `EVOLUTION_API_KEY` (= `AUTHENTICATION_API_KEY` da Evolution).
- Banco da Evolution grava só a instância e a sessão (`DATABASE_SAVE_DATA_INSTANCE=true`); mensagens, updates, contatos, chats, histórico, etiquetas e "is on WhatsApp" desligados. Motivo: o número fica em muitos grupos e o Postgres encheria com mensagens que não usamos.
- Sessão no Postgres, não no Redis (`CACHE_REDIS_SAVE_INSTANCES=false`): no Redis ela teria TTL. Redis só como cache, sem persistência em disco, `maxmemory 96mb`.
- Webhook global, RabbitMQ, SQS, NATS, Kafka, Pusher, Websocket, S3, Chatwoot, Typebot e bots desligados. Telemetria desligada.
- `CORS_ORIGIN=*` é **obrigatório**: a 2.3.7 recusa ("Not allowed by CORS") toda requisição sem header `Origin` quando a variável é uma lista, e o worker chama servidor→servidor. Descoberto subindo a imagem real em 07/10/2026. A proteção é a rede interna + a chave.
- Sem `EVOLUTION_API_KEY` o worker sobe igual: as rotas `/wa` respondem 503 e o Telegram segue normal.

**Instância por conta**: nome `if-<8 hex do account_id>`, gravado pelo cadastro em `accounts.whatsapp_instance`. **Correção de 07/10/2026**: o gatilho `handle_new_user` **não** cria a linha em `channel_whatsapp`; a migration `0005_whatsapp.sql` cria para as contas existentes e o worker cria sob demanda (`canalWhatsapp` em `src/db.ts`). A instância **não** existe na Evolution até o primeiro "Conectar": `instance/create` com `integration: WHATSAPP-BAILEYS`, `qrcode: true`, `syncFullHistory/readMessages/readStatus/alwaysOnline: false`. Resposta 403 "already in use" = já existe = sucesso (reconfigura o webhook e conecta).
- `groupsIgnore` fica **false**: com true o Baileys também ignora os pedidos de reenvio vindos dos grupos e membro pode ficar com "Aguardando mensagem" nos posts.
- Webhook da instância: `http://if-worker:3000/wa/webhook/{account_id}` (porta do worker: `PORT=3000`), `byEvents: false`, `base64: false`, eventos **só** `CONNECTION_UPDATE` e `QRCODE_UPDATED` (nada de `MESSAGES_UPSERT`).
- **Autenticação do webhook por header**: a 2.3.7 manda os `webhook.headers` configurados em todo evento (confirmado com a imagem real). Header `x-if-webhook-secret` com segredo aleatório (32 bytes hex) por conta, guardado **cifrado** (AES-256-GCM, contexto `channel_whatsapp.webhook_secret:<conta>` como AAD) em `channel_whatsapp.webhook_secret_*`; o navegador não lê essas colunas (0005). Cifrado e não só hash (diferente do Telegram) porque o worker precisa reenviar o mesmo segredo à Evolution quando a instância já existe. Comparação dos SHA-256 em tempo constante. Recusa: 401 sem header / segredo errado / conta inexistente (mesma resposta); 403 se o `instance` do evento não é o nome da instância da conta da URL. A Evolution não reenvia 401/403 (`WEBHOOK_RETRY_NON_RETRYABLE_STATUS_CODES`). "Recriar" gera segredo novo.
- Status (`src/whatsapp/eventos.ts`): `open` → `conectado`, `connecting` → `conectando`, `close`/`refused` (limite de QR) → `desconectado`. Ao conectar grava número (do `wuid`), nome e foto (`https` só). Sem acesso ao WhatsApp a 2.3.7 reconecta em loop e manda dezenas de `connecting` por segundo: o webhook só grava quando o status muda.
- QR/código de pareamento ficam **em memória** no worker por 60 s (`src/whatsapp/qr.ts`), vindos do webhook e das respostas de create/connect; o painel lê por `POST /wa/estado` a cada 3 s. Só aceita QR em `data:image/png;base64,`.
- **Isolamento**: toda rota `/wa` usa a conta do JWT (`exigirConta`) e a instância da linha `channel_whatsapp` dessa conta; nada do corpo escolhe instância (`test/isolamentoWa.test.ts`).

**Rotas do worker** (todas `POST`, JWT): `/wa/estado`, `/wa/conectar` (`{modo: 'qr'}` ou `{modo: 'codigo', numero}` com DDI 55), `/wa/desconectar` (logout, mantém a instância), `/wa/recriar` (logout + delete + create, tenta de novo enquanto a Evolution ainda responde "em uso" após o delete — corrida confirmada na imagem real), `/wa/grupos/atualizar`, `/wa/convite/consultar`, `/wa/convite/entrar` (1 a cada 60 s por conta), `/wa/destinos/:id/teste` (limite de 10 s **compartilhado** com o teste do Telegram).
- Código por número com a instância já em `connecting` (gerando QR): a Evolution só pede o código ao iniciar a sessão, então o worker apaga e recria a instância com `number`.
- Atualizar grupos: `fetchAllGroups?getParticipants=false`; grava nome, JID e tamanho em `destinations` (`channel = 'whatsapp'`); grupo que sumiu → `active = false` (não apaga); comunidade "mãe" (`isCommunity`) fica de fora. **Atenção**: mesmo sem participantes na resposta, a Evolution busca todos os grupos com participantes e uma foto por grupo; com muitos grupos demora (timeout de 3 min).
- Convite: código de 22 caracteres (regra da própria Evolution); consulta (`inviteInfo`) → painel confirma → `acceptInviteCode`.

**Endpoints da Evolution usados** (conferidos no código-fonte da tag 2.3.7; a doc v2 confere):

| Uso | Rota | Doc | Código (tag 2.3.7) |
|---|---|---|---|
| Criar instância | `POST /instance/create` | [doc](https://doc.evolution-api.com/v2/api-reference/instance-controller/create-instance-basic) | [instance.router.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/routes/instance.router.ts) |
| QR / código | `GET /instance/connect/{instance}?number=` | [doc](https://doc.evolution-api.com/v2/api-reference/instance-controller/instance-connect) | idem |
| Estado | `GET /instance/connectionState/{instance}` | [doc](https://doc.evolution-api.com/v2/api-reference/instance-controller/connection-state) | idem |
| Desconectar | `DELETE /instance/logout/{instance}` | [doc](https://doc.evolution-api.com/v2/api-reference/instance-controller/logout-instance) | idem |
| Apagar | `DELETE /instance/delete/{instance}` | [doc](https://doc.evolution-api.com/v2/api-reference/instance-controller/delete-instance) | idem |
| Webhook | `POST /webhook/set/{instance}` | [doc](https://doc.evolution-api.com/v2/api-reference/webhook/set) | [webhook.router.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/event/webhook/webhook.router.ts) |
| Grupos | `GET /group/fetchAllGroups/{instance}?getParticipants=false` | [doc](https://doc.evolution-api.com/v2/api-reference/group-controller/fetch-all-groups) | [group.router.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/routes/group.router.ts) |
| Info do convite | `GET /group/inviteInfo/{instance}?inviteCode=` | [doc](https://doc.evolution-api.com/v2/api-reference/group-controller/find-group-by-invite-code) | idem |
| Entrar por convite | `GET /group/acceptInviteCode/{instance}?inviteCode=` | [doc](https://doc.evolution-api.com/v2/api-reference/group-controller/accept-invite-code) | idem |
| Enviar texto | `POST /message/sendText/{instance}` | [doc](https://doc.evolution-api.com/v2/api-reference/message-controller/send-text) | [sendMessage.router.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/routes/sendMessage.router.ts) |
| Enviar imagem com legenda (3B) | `POST /message/sendMedia/{instance}` | [doc](https://doc.evolution-api.com/v2/api-reference/message-controller/send-media) | [sendMessage.router.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/routes/sendMessage.router.ts) (rota `sendMedia`), [sendMessage.dto.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/dto/sendMessage.dto.ts) (`SendMediaDto`) e [message.schema.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/validate/message.schema.ts) (`required: number, mediatype`) |

Formato dos eventos: [webhook.controller.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/event/webhook/webhook.controller.ts) e `connectionUpdate` em [whatsapp.baileys.service.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts).

**Divergência doc × código (vale o código)**: a doc de variáveis e a issue [#2437](https://github.com/EvolutionAPI/evolution-api/issues/2437) ainda citam `CONFIG_SESSION_PHONE_VERSION`, mas a 2.3.7 **não lê** essa variável (removida segundo o CHANGELOG): a versão do WhatsApp Web é buscada a cada conexão em `web.whatsapp.com/sw.js`, com a do Baileys como reserva (`src/utils/fetchLatestWaWebVersion.ts`). Correções de QR em `docs/DEPLOY-VPS.md`.

**Fica para depois**: código de convite do grupo (Convite Automático, Fase 5) e `GROUP_PARTICIPANTS_UPDATE` (Monitoramento, Fase 8). O anti-ban do envio automático e o aviso de WhatsApp desconectado entraram na Fase 4A (seção "Automações por rodadas").

## Telegram (implementado na Fase 2, parte A)

- **Conectar** (`POST /telegram/conectar`): token do @BotFather → `getMe` → `setWebhook` em `https://api.intelligentflow.app.br/tg/{account_id}` com `secret_token` aleatório por conta, `allowed_updates: ["my_chat_member"]` e `drop_pending_updates` → grava o token cifrado (AES-256-GCM) e o `bot_username` em `channel_telegram`. O banco guarda só o **SHA-256** do segredo do webhook (`webhook_secret`). O mesmo bot não pode estar em duas contas (o webhook de uma roubaria as atualizações da outra) → 409. Trocar de bot tira o webhook do antigo.
- **Webhook** (`POST /tg/{account_id}`): recusa (401) sem o header `X-Telegram-Bot-Api-Secret-Token` ou com segredo errado; mesma resposta para conta inexistente. `my_chat_member` (`apps/worker/src/telegram/chatMember.ts`):
  - bot virou admin (no canal, com permissão de publicar) → upsert em `destinations` (`channel = 'telegram'`, `external_id` = chat_id, `active`, `is_admin`);
  - saiu / removido / proibido de enviar → `active = false` (a linha fica, por histórico);
  - em grupo, deixou de ser admin mas continua → `is_admin = false`;
  - adicionado só como membro comum → não cria destino (use "Adicionar por @").
- **Limitação real**: `my_chat_member` só chega quando o status do bot **muda**. Grupo/canal em que o bot já era admin antes de conectar não aparece sozinho. Por isso existe **Adicionar por @canal ou chat_id** (`POST /telegram/destinos`): `getChat` + `getChatMember(bot)`; só grava se o bot pode postar (canal: admin com `can_post_messages`; grupo: admin, ou membro se o grupo deixa membros enviarem). A tela explica: "Se o bot já era admin antes de conectar, remova e adicione de novo, ou adicione pelo @ do canal".
- **Envio** (`apps/worker/src/telegram/envio.ts`): `sendPhoto` com legenda HTML; se `excedeLegenda`, foto e depois `sendMessage`; sem foto, `sendMessage`. Erro 400 com `migrate_to_chat_id` (grupo virou supergrupo) → troca o `external_id` do destino e reenvia uma vez (se o supergrupo já existia como outro destino, desativa o antigo e cria aviso). Erro 403 → destino inativo + aviso crítico em `alerts` (código `tg_bot_removido:<destino>`, sem duplicar aviso aberto).
- **Foto recusada (3B)**: se o Telegram recusa a URL da imagem (400 "wrong file identifier/HTTP URL specified", "failed to get HTTP URL content", "wrong type of the web page content", `IMAGE_PROCESS_FAILED`, `PHOTO_*`: lista em `erroDeImagem`), o worker **baixa a imagem** (`src/envio/imagem.ts`: só https, só nome de domínio com ponto, sem IP/localhost/nome interno do Docker, sem redirecionar, até 10 MB, só `image/*`) e manda por **upload multipart** (`sendPhoto` com arquivo). Só se isso também falhar manda só o texto, e o motivo fica em `dispatches.error` (o destino conta como enviado). Erros que não são da imagem (403, `migrate_to_chat_id`, 429, chat não encontrado) seguem o tratamento da 2A e não disparam o download. As descrições da Bot API acima são as conhecidas; não foram conferidas contra o Telegram real nesta sessão.
- **Mensagem de teste** (`POST /telegram/destinos/{id}/teste`): oferta fictícia no template "Padrão IntelligentFlow" do `packages/core`, só texto (não depende de imagem de terceiros), no máximo 1 a cada 10 s por conta (memória do processo; o worker é um só).
- **Desconectar** (`POST /telegram/desconectar`): `deleteWebhook` (mesmo que falhe) + apaga token, segredo e @. Os destinos ficam.
- O bot @OfertasPromocoesBR_bot é usado hoje pelo n8n só para **enviar** (sem webhook nem `getUpdates`), então o `setWebhook` não quebra o n8n. Se algum fluxo do n8n passar a usar `getUpdates`, ele para de funcionar quando o bot estiver conectado aqui.

## Grupos, busca, fila, envio e Histórico (Fase 3, parte B — 07/10/2026)

Mesmo padrão da 2A: o painel **lê** direto do Supabase (RLS) e **grava** pelo worker (JWT → conta pelo middleware `exigirConta`, nunca pelo corpo). A migration `0006` fecha a escrita do navegador em `dispatch_groups`, `dispatch_group_destinations` e `queue_items` (antes o RLS deixava o navegador gravar direto; sem isso a validação do servidor seria contornável).

| Rota (JWT) | O que faz |
|---|---|
| `POST /groups` · `POST /groups/:id` | criar / salvar. `validarGrupo` (packages/core, o mesmo do formulário): nome, ≥ 1 loja **conectada**, ≥ 1 destino **ativo da própria conta**, template não vazio, limites numéricos, whitelist de colunas (`account_id`/`id` do corpo são ignorados). Vendas mínimas viram `null` sem Shopee/AliExpress; `shopee_category` é sempre `all`; `image_mode: card` e `ai_copy: true` são recusados (Fases 5 e 8) |
| `POST /groups/:id/duplicate` · `/active` · `DELETE /groups/:id` | duplicar (cópia pausada, mesmos destinos) · pausar/ativar · excluir (leva a fila junto; `dispatches` ficam, com `group_id` nulo) |
| `POST /search` `{ group_id, marketplace, quantidade: 10\|20\|50, filtro_rapido }` | busca manual (abaixo). 1 por conta a cada 10 s |
| `POST /queue/:id/send` | **Enviar agora**: valida a conta → `enviando` → **202** → processa em segundo plano no processo do worker (pg-boss fica para a Fase 4) |
| `POST /queue/:id/texto` · `DELETE /queue/:id` · `POST /queue/limpar` `{ escopo: 'enviados'\|'todos' }` | editar `custom_text` · remover · limpar. Item `enviando` nunca é apagado nem editado |
| `POST /history` `{ de, ate, marketplace, group_id, status, pagina, por_pagina }` | `dispatches` da conta, filtros e **paginação no servidor** (25 por página, máx. 100), com nome de grupo e destino |

Id de rota que não é uuid responde 404 (`src/uuid.ts`), não 500 do Postgres.

**Busca manual** (`src/busca/pipeline.ts`): para cada loja do grupo (ou a escolhida) → candidatas por **palavra-chave obrigatória do grupo** (Shopee e AliExpress só buscam por palavra; sem palavra a loja volta com erro explicando), até 3 páginas por palavra e 6 chamadas por loja, parando quando já há aprovadas suficientes (ou quando a página não traz nada novo) → `triarCandidatas` do core: sem imagem (se o grupo usa foto) → dedupe (`anterioresDoGrupo`: fila + `dispatches` enviados do **mesmo grupo** dentro de `dedupe_days`) → filtros do grupo + filtro rápido (só aperta: Até R$50/100, +30/+50% OFF) → ordem por desconto → **link curto em lote só dos que vão entrar**, em até 3 rodadas (quem fica sem link ≤ 100 caracteres sai e a próxima aprovada ocupa o lugar) → `queue_items` (`source = 'busca_manual'`, `status = 'pendente'`, `discount_source`). Em "Todos", a quantidade pedida é dividida entre as lojas (arredonda para cima). Uma loja com erro não derruba as outras (a busca só falha se todas falharem). A resposta traz `resumo` (vieram / entraram / descartados / excedentes), `descartes` por motivo em português (desconto abaixo do mínimo, desconto suspeito, sem desconto informado, preço, poucas vendas, nota, avaliações, palavra bloqueada, título sem a palavra-chave, repetido, sem imagem, sem link, link longo) e o detalhe por loja.

**Enviar agora** (`src/envio/enviarItem.ts`): um envio manual por vez por conta (trava em memória **e** item `enviando` no banco; 409 com mensagem). Aviso (não bloqueio) quando o grupo já passou do máx./dia. Render por `renderizarItemFila` (core): template do grupo ou `custom_text`, variante sorteada com **semente = id do item** (o preview do painel usa a mesma função e a mesma semente), `{texto_extra}` da loja. Telegram primeiro (foto + legenda HTML; > 1024 = foto e depois texto; foto recusada = upload; ver seção do Telegram), WhatsApp depois (`sendMedia` com legenda; legenda > 1024 = imagem e depois texto; intervalo aleatório de 8–20 s **entre** grupos de WhatsApp; erro 400 da mídia = só texto com o motivo registrado). **Um `dispatch` por destino** (`external_id` e link gravados). Destino inativo, bot do Telegram desconectado e WhatsApp desconectado viram dispatch `falhou` com o motivo ("WhatsApp desconectado" sem chamar a Evolution e **sem travar o Telegram**). Item `enviado` se ao menos um destino recebeu (os erros dos outros ficam em `queue_items.error`), `falhou` se nenhum. `migrate_to_chat_id` e 403 do Telegram: tratamento da 2A.

**Item preso em `enviando`** (`src/fila/recuperar.ts`): ao subir o worker, e a cada 5 minutos, item `enviando` há mais de 10 minutos vira `falhou` com "envio interrompido (reinício do worker)" (única função do banco que roda sem conta, documentada no cabeçalho de `src/db.ts`).

**Template**: `{imposto_line}` novo (AliExpress); `packages/core/src/grupo.ts` (colunas, padrões, `validarGrupo`, `filtrosDoGrupo`, `ofertaDePreview`) e `fila.ts` (`renderizarItemFila`, filtros rápidos, motivos de descarte, `triarCandidatas`).

## Automações por rodadas (Fase 4, parte A — 07/10/2026)

**Agendador** (`apps/worker/src/automacoes/`): pg-boss **12.33.5** no Postgres do Supabase, schema próprio **`pgboss`** (criado pela 0007, sem acesso de anon/authenticated; o worker liga RLS em todas as tabelas dele a cada boot). Conexão por `DATABASE_URL` (pooler do Supabase em **modo sessão**, porta 5432; o modo transação não serve). Sem `DATABASE_URL` o worker sobe com um relógio em memória (só desenvolvimento; aviso no log). pg-boss 12 exige **Node ≥ 22.12** (a imagem é `node:22-slim`; tsup com `target: node22`).
- Fila `if-tick`: `schedule('* * * * *', tz America/Sao_Paulo)` gravado no banco (sobrevive a reinício; reiniciar não duplica — testado contra Postgres 16 real).
- Fila `if-rodada`: uma tarefa por rodada vencida (`singletonKey` = automação, **sem nova tentativa**: repetir rodada pela metade duplicaria post), até 4 rodadas simultâneas por processo, expira em 4 h.
- **Trava**: índice único parcial `automation_runs (automation_id) where status = 'rodando'` — uma rodada por automação por vez, mesmo com dois processos.

**Agenda** (`packages/core/src/agenda.ts`, puro e testado): horários **ancorados no início da janela** (08:00, 08:00 + intervalo…). O tick grava a próxima rodada **antes** de rodar, a partir do horário programado: atraso não desloca a agenda e rodadas perdidas (worker parado) não acumulam — roda uma vez e segue. Janela [início, fim) em Brasília (UTC−3 fixo), vira o dia (22:00–02:00) e início = fim = dia todo. Vencida fora da janela → pula e reagenda.
- **Horários do grupo (`peak_hours`)**: marcados, viram os horários das rodadas da automação do grupo (início de cada hora marcada dentro da janela) e o intervalo é ignorado. Nenhuma hora marcada dentro da janela → volta ao intervalo (nunca zero rodadas) e a tela avisa. **No Mix os horários de cada grupo não valem** (o Mix segue o intervalo) — decisão nossa para não haver combinação com zero rodadas.

**Rodada** (`automacoes/rodada.ts`): buscar fresco (pipeline da busca manual, `source = 'automacao'`, origem de cada item) → filtros do grupo → dedupe por grupo **e por destino** → enfileirar → reservar itens (`status = 'enviando'`, `run_id`; frescos primeiro, depois os pendentes mais antigos; grupo com "exigir aprovação" só usa `aprovado`) → **rebusca** dos que têm mais de 2 h → regra de **variedade** → envio **Telegram e WhatsApp em paralelo**, cada canal com seus itens por rodada e seu intervalo aleatório entre posts (o 4º item vai só para o Telegram quando o WhatsApp tem 3) → um `dispatch` por destino (com `automation_id` e `run_id`) → item `enviado` / `falhou`, e o que não saiu volta para `pendente`.
- **Antes de CADA post, no banco**: dedupe por destino de novo (outra automação pode ter mandado o produto), teto por hora e por dia **do destino** (somando todas as automações e o manual), teto por hora **da instância** do WhatsApp, "Pausar todas" e automação ainda ligada. Teto batido → aquele destino não recebe mais nesta rodada ("o resto fica para a próxima"), anotado na rodada.
- **Máx./dia do grupo** vale na automação (itens distintos do grupo no dia, pelos dispatches); o envio manual continua só avisando.
- **Pausa automática**: 3 envios seguidos com falha no mesmo destino (nesta automação) → automação desligada com `paused_reason`, aviso crítico `automacao_pausada:<id>` e a rodada para.
- **WhatsApp desconectado**: a rodada segue só no Telegram, sem dispatch de falha e sem esperar; o monitor do tick abre o aviso crítico `wa_desconectado` (até 1 min; a regra pede 5) para conta com automação ligada e "Enviar no WhatsApp", e resolve quando volta.
- **Parar no ponto**: "Pausar todas" (`automation_settings.paused_all` + sinal em memória que acorda a espera), automação desligada, fim da janela (`fim_da_janela`) e pausa por falhas. "Rodar agora" (`manual`) respeita tetos e "Pausar todas"; a janela não corta.
- **Boot**: rodada `rodando` vira `interrompida` com motivo; item dela que já saiu em algum destino → `enviado`, o resto → `pendente`. A recuperação de `enviando` preso da 3B ignora itens reservados por rodada (`run_id`).
- **Mix**: sorteia uma loja por rodada entre as do Mix (vazio = todas as conectadas com adaptador), sem repetir a anterior quando há mais de uma, e roda nos grupos do Mix que têm essa loja. A tela avisa quando um Mix e uma automação de grupo mandam a mesma loja para o mesmo destino.

**Variedade** (`packages/core/src/rodada.ts`): no máximo 2 itens seguidos da mesma origem (palavra-chave ou categoria que trouxe o item) e lojas intercaladas quando o grupo tem mais de uma. Quando não há como intercalar (nicho de uma palavra só, ou a única categoria da rodada), os itens seguem na ordem: a regra não corta posts.

**Modo geral** (grupo sem keywords obrigatórias; selo "Geral — a loja escolhe os produtos"): Shopee `productOfferV2` **sem keyword**, `sortType: 2` (mais vendidos), até 3 páginas; AliExpress com **lista fixa** de palavras amplas (fone, smartwatch, carregador, cozinha, organização casa, maquiagem, ferramenta, brinquedo, pet, academia), **uma por rodada, em rodízio sem repetir a anterior** (estado em `automations.state`). Não usamos `aliexpress.affiliate.category.get`: o método existe no SDK `ae_sdk` 0.6.0, mas não deu para confirmar com chamada real (proxy). A troca para `hotproduct.query` continua sendo a constante `METODO_BUSCA_ALIEXPRESS`. Filtros de qualidade continuam valendo.

**Dedupe por título** (`packages/core/src/similaridade.ts`): além do `externalId`, título parecido = mesmo produto. Normaliza (sem acento/caixa, plural no singular), tira palavras vazias e de marketing; tokens com dígito ("modelo": i12, 2m, 128gb) que cada lado tem e o outro não → produtos diferentes; senão Jaccard ≥ 0,7 ou o menor (≥ 4 tokens) 85% contido no maior. Vale no dedupe por grupo e no **por destino** (dispatches enviados ao destino dentro de `dedupe_days` do grupo, venham de qual grupo vierem).

**Rebusca de item velho** (`conferirItemVelho`, manual e automação): item há mais de 2 h na fila (desde a entrada ou a última rebusca) é buscado de novo pelo id: AliExpress `aliexpress.affiliate.productdetail.get` (`product_ids`, BRL, `country=BR`), Shopee `productOfferV2(itemId: N)`. **Formatos tirados dos SDKs públicos `ae_sdk` 0.6.0 e `n8n-nodes-shopee-affiliate` 0.0.6, não confirmados com chamada real.** Sumiu → `pulado` "sumiu da loja"; os filtros do grupo valem de novo sobre o produto atual (não passou → `pulado` com o antes/depois do preço quando mudou mais de 5%); passou → atualiza preço/imagem/desconto e envia com o preço novo; erro temporário da loja → não envia com preço velho.

**Shopee: fallback de ordenação**: a reserva da 3B (1ª página vazia em "mais vendidos" → consulta antiga por comissão) continua, agora com log e contada no resumo como "Fallback de ordenação" (não entra no total de descartados).

**Desconto informado pela loja**: teto próprio (`max_informed_discount_pct`, padrão 70%) e **nunca aparece no post** — o motor só mostra % calculado por preços, e a conversão da linha da fila zera preço antigo e % quando a origem é `informado_loja`. Motivo: a Shopee calcula contra o preço original mais alto entre variantes (API −69% × página −63% em 07/10/2026).

**Rotas** (JWT; nada do corpo escolhe conta): `POST /automations/painel` (tudo o que a tela mostra: automações com prévia das próximas rodadas, última rodada, conflitos; uso por destino "x / teto hoje"; cards), `POST /automations`, `POST /automations/:id`, `POST /automations/:id/active`, `DELETE /automations/:id`, `POST /automations/:id/run` (202), `POST /automations/pause-all`, `POST /automations/caps`. Tabelas `automations`, `automation_groups`, `automation_settings` e `automation_runs`: navegador só lê (0007).

## Segurança

- RLS em todas as tabelas por `account_id` via `account_members`. Grupos, ligações grupo × destino, fila e `dispatches` só o worker escreve (migrations 0002 e 0006); o teste `supabase/tests/02_testes_rls.sql` falha se o navegador voltar a escrever neles.
- Credenciais de marketplace: o painel manda o segredo ao worker (JWT, `POST /credentials/:marketplace`, sem Edge Function), que testa e só grava (cifrado AES-256-GCM, `iv` + `tag` + `ciphertext`, AAD com conta e loja) se o teste passar. O painel só lê a view `marketplace_status` (`configured`, `public_fields`, `status`, `last_test_at`, `last_test_ok`, `last_error`, `updated_at`). Segredo nunca na resposta nem no log (`src/log.ts`).
- Cifragem (`apps/worker/src/cripto.ts`): IV de 12 bytes novo a cada gravação; o contexto (ex.: `channel_telegram.token:<account_id>`) entra como AAD, então um segredo copiado para a linha de outra conta não decifra. Trocar ou perder a `CREDENTIALS_KEY` invalida todos os segredos salvos (reconectar).
- Evolution API sem porta no host nem domínio: só o worker a alcança, pela rede `if_internal`. Chave da Evolution e segredo do webhook WA nunca vão para o navegador.
- Worker exposto só via HTTPS pelo **Nginx Proxy Manager** da VPS (contêiner `npm`, rede `npm_default`); o contêiner `if-worker` não publica porta no host. Rotas do painel exigem o JWT do Supabase; `WORKER_TOKEN` deixou de existir.
- Funções `handle_new_user()` e `rls_auto_enable()` sem `execute` para `anon`/`authenticated`; `is_member` sem `execute` para `anon` (0004) e **fora do schema `public`** (0008: vive em `private`, não aparece em `/rest/v1/rpc`). `authenticated` mantém `execute` + `usage` em `private` porque as políticas RLS chamam a função com o papel de quem consulta; revogar isso quebra toda leitura do navegador ("permission denied for function is_member"). **Políticas novas chamam `private.is_member(...)`.** Desde a 0021, `is_member` também recusa conta com `accounts.suspended_at` preenchido: conta suspensa não lê nem escreve pelo navegador (o vínculo em `account_members`, o perfil e `platform_admins` têm policy própria e continuam legíveis).
- Cookies de ML/Amazon são dados sensíveis do usuário: mesma criptografia, nunca em log.

## Ambiente

Variáveis (worker, `deploy/vps/.env.example`): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CREDENTIALS_KEY` (32 bytes base64), `PUBLIC_API_URL` (`https://api.intelligentflow.app.br`), `CORS_ORIGINS` (opcional), `EVOLUTION_API_KEY` e `EVOLUTION_DB_PASSWORD` (Fase 2B, `openssl rand -hex 32` na VPS; a mesma `EVOLUTION_API_KEY` vira a `AUTHENTICATION_API_KEY` da Evolution). `EVOLUTION_URL` (`http://evolution:8080`) e `WA_WEBHOOK_URL` (`http://if-worker:3000`) ficam no docker-compose. `DATABASE_URL` (Fase 4: pg-boss; pooler do Supabase em modo sessão, porta 5432, `?sslmode=no-verify`). Entra depois: `PUBLIC_BASE_URL` (links, ex.: `https://go.intelligentflow.app.br`). `TZ=America/Sao_Paulo` fica no docker-compose.
Painel: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (chave `sb_publishable_...`; se vazia, o painel usa `VITE_SUPABASE_ANON_KEY`, que é onde ela está hoje no Netlify — decisão de 07/10/2026), `VITE_WORKER_URL`.
Deploy na VPS: `docs/DEPLOY-VPS.md`.
