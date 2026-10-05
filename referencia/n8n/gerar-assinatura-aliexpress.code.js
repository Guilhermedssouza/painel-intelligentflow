/**
 * n8n → Code node → modo "Run Once for All Items"
 * Nome do node: "Gerar Assinatura AliExpress"
 *
 * POSIÇÃO NO FLUXO:
 *   [Set: Credenciais AliExpress] → [Code: Gerar Assinatura AliExpress] → [HTTP: Buscar AliExpress]
 *
 * O node "Credenciais AliExpress" é um Set node que VOCÊ cria direto no n8n,
 * com três campos preenchidos na tela (nunca colados em arquivo, nunca me
 * mandados por aqui):
 *   - appKey     = seu App Key do AliExpress Open Platform (App Console)
 *   - appSecret  = seu App Secret
 *   - trackingId = seu tracking_id de afiliado (Portals; garante que a
 *                  comissão da venda cai na sua conta)
 *
 * API usada: aliexpress.affiliate.product.query — o equivalente do
 * productOfferV2 que a Shopee usa. NÃO é o hotproduct.query: esse outro
 * método fica debaixo do grupo de permissão "Advanced API" da sua conta,
 * que está Inactive (confirmado em 2026-09-08 no App Console — só
 * "Standard API for Publishers" está Active).
 *
 * ── CORREÇÃO DE 2026-09-08 (erro "isv.appkey-not-exists") ──────────────
 * A primeira versão deste código usava o gateway legado do Taobao Open
 * Platform (eco.taobao.com/router/rest) com assinatura MD5 e timestamp em
 * horário de Pequim — é o padrão descrito em quase toda documentação
 * antiga/de terceiros espalhada pela internet. Só que dava
 * "isv.appkey-not-exists" mesmo com AppKey/Secret corretos.
 *
 * Causa real: contas novas do AliExpress Open Platform (criadas via SSO,
 * como a sua) ficam no gateway NOVO, que é outro endereço, outro algoritmo
 * de assinatura e outro formato de timestamp. Descobri o formato exato
 * usando a ferramenta oficial "API Explorer" do próprio App Console
 * (Common Tools → API Explorer → aba "Call Result"), que mostra a
 * requisição real que a AliExpress monta e dispara — e confirmei o
 * algoritmo reproduzindo a assinatura em Node.js até bater byte a byte
 * com a que a ferramenta gerou.
 *
 * O que mudou:
 *   1. Gateway: https://api-sg.aliexpress.com/sync
 *      (não é mais eco.taobao.com/router/rest)
 *   2. Assinatura: HMAC-SHA256(chave = appSecret, mensagem = concatenado),
 *      hex, MAIÚSCULO — não é mais MD5 "sanduíche" (secret+concat+secret).
 *   3. sign_method manda "sha256" (não "md5").
 *   4. timestamp é epoch Unix em MILISSEGUNDOS (Date.now(), um número),
 *      não mais a string "yyyy-MM-dd HH:mm:ss" em horário de Pequim.
 *   5. Os parâmetros "v" e "format" (que existiam no gateway antigo) não
 *      existem mais aqui — tirei os dois.
 *
 * O que NÃO mudou: a lógica de ordenar as chaves em ordem ASCII e
 * concatenar "chaveValorChaveValor..." sem separador continua igual —
 * só trocou o hash (MD5 → HMAC-SHA256) e o que entra na "mensagem"
 * (agora é só o concatenado, sem grudar o secret nas pontas, porque HMAC
 * já usa o secret como chave).
 *
 * access_token / session: NÃO é usado aqui de propósito. O "API Explorer"
 * mostra um campo "Access Token" com asterisco (obrigatório na tela), mas
 * ele NÃO aparece na lista oficial de "Input Parameters" do método
 * aliexpress.affiliate.product.query (conferido na aba "API Document" do
 * mesmo Explorer) — é só um campo genérico do formulário de teste, que
 * serve pra métodos que META, exigem login de vendedor/comprador. Esse
 * método de afiliados é público (funciona só com appKey+secret+assinatura).
 * Se um dia a API passar a exigir token de verdade, o sintoma vai ser um
 * erro diferente de "isv.appkey-not-exists" (algo como sessão ausente/
 * inválida) — se isso acontecer, me avisa que a gente monta o fluxo OAuth.
 *
 * DIFERENÇA DE PROPÓSITO em relação à Shopee: aqui a URL final já sai
 * pronta, com toda a query string (parâmetros + sign) embutida, e o node
 * HTTP faz um GET simples nela — sem "Using JSON" no corpo, sem header de
 * Authorization. Fugi do padrão da Shopee de propósito: foi exatamente o
 * "Using JSON" escrito à mão que travou o card por horas (ver CONTEXTO.md,
 * seção "O bug que travou o card"). GET com URL já pronta não tem como
 * cair nessa armadilha de novo. Se por algum motivo o gateway novo recusar
 * GET (erro tipo "method not allowed"), troca o node HTTP pra POST — a URL
 * já carrega tudo na query string, então não precisa de corpo/JSON.
 *
 * ── CORREÇÃO DE 2026-09-08 #2 ("sem âncora confiável", zero produtos) ──
 * Depois do gateway/assinatura corrigidos, a chamada passou a funcionar
 * (20 produtos voltando), mas o "Montar Mensagem" ficava sem nenhum item
 * pra postar. Causa: o parâmetro `sort` estava como `DISCOUNT_DESC`, que
 * NÃO é um valor válido pra essa API — conferido na aba "API Document" do
 * API Explorer, os únicos valores aceitos são `SALE_PRICE_ASC`,
 * `SALE_PRICE_DESC`, `LAST_VOLUME_ASC`, `LAST_VOLUME_DESC`. Um valor
 * inválido não dá erro (a API só ignora), mas também não ordena por
 * desconto de verdade — resultado: produtos sem desconto real (preco_de
 * igual a preco_por) apareciam misturados na lista, e o resto do pipeline
 * corretamente recusa postar algo sem desconto comprovado.
 * Troquei pra `LAST_VOLUME_DESC` (mais vendidos primeiro — sinal real de
 * produto popular) e subi `page_size` de 20 pra 50 (máximo permitido) pra
 * dar mais candidatos pro "Separar Produtos AliExpress" escolher. A
 * ordenação por desconto de verdade agora é feita lá, calculada a partir
 * de preco_de/preco_por reais — não depende do sort da API.
 */

const crypto = require('crypto');

const cred = $('Credenciais AliExpress').first().json;
const appKey = String(cred.appKey || '').trim();
const appSecret = String(cred.appSecret || '').trim();
const trackingId = String(cred.trackingId || '').trim();

if (!appKey || !appSecret) {
  throw new Error(
    'Credenciais AliExpress vazias. Confere se o Set node "Credenciais AliExpress" ' +
    'está preenchido com appKey e appSecret antes deste node.'
  );
}

// ── Parâmetros da chamada. target_currency/target_language/ship_to_country
// travados em BRL/PT/BR de propósito: é pra achado postado no grupo em
// português com preço em real, não tem cenário em que deveria vir diferente.
const params = {
  method: 'aliexpress.affiliate.product.query',
  app_key: appKey,
  timestamp: String(Date.now()), // epoch Unix em milissegundos, NÃO horário de Pequim
  sign_method: 'sha256',
  page_no: '1',
  page_size: '50', // máximo permitido pela API — mais candidatos pra achar desconto real
  target_currency: 'BRL',
  target_language: 'PT',
  ship_to_country: 'BR',
  sort: 'LAST_VOLUME_DESC', // valor válido (ver comentário acima) — DISCOUNT_DESC não existe nessa API
};

// tracking_id é opcional pra API responder, mas sem ele o "promotion_link"
// que ela devolve não é um link de afiliado rastreado — vira só o link
// normal do produto, e nenhuma venda gera comissão. Não pula essa etapa.
if (trackingId) params.tracking_id = trackingId;

// ── Assinatura: HMAC-SHA256(chave=appSecret, mensagem="chaveValorChaveValor..."
// ordenado em ASCII), hex, maiúsculo. Confirmado batendo byte a byte contra
// uma requisição real do API Explorer oficial da AliExpress em 2026-09-08.
const chavesOrdenadas = Object.keys(params).sort();
const concatenado = chavesOrdenadas.map((k) => k + params[k]).join('');
const sign = crypto.createHmac('sha256', appSecret).update(concatenado, 'utf8').digest('hex').toUpperCase();

// ── Monta a URL final (GET) já com tudo — o node HTTP só chama.
const queryString = chavesOrdenadas
  .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`)
  .join('&');

const url = `https://api-sg.aliexpress.com/sync?${queryString}&sign=${sign}`;

return [{ json: { url } }];
