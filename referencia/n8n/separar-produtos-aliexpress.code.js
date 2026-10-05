/**
 * n8n → Code node → modo "Run Once for All Items"
 * Nome do node: "Separar Produtos AliExpress"
 *
 * A API TOP devolve um envelope profundo:
 *   aliexpress_affiliate_product_query_response.resp_result.result.products.product[]
 * ("product" pode vir como objeto único em vez de array quando só tem 1
 * resultado — normalizado abaixo).
 *
 * É "product_query", não "hotproduct_query": o Gerar Assinatura usa
 * aliexpress.affiliate.product.query de propósito, porque hotproduct.query
 * exige o grupo de permissão "Advanced API" (Inactive na conta atual). Se
 * um dia trocar o método lá, troca o nome do envelope aqui também.
 *
 * Duas conversões que não são 1:1 com o resto do pipeline, documentadas
 * pra não virarem "bug misterioso" depois (mesmo espírito da nota sobre o
 * campo "sales" em Gerar Assinatura Shopee):
 *
 * 1. NOTA — a AliExpress não devolve estrelas (0-5). Devolve "evaluate_rate":
 *    um % de avaliação positiva (ex.: "92.1%"). Convertido aqui pra escala
 *    0-5 (92,1% → 4,6) só pra bater com o filtro NOTA_MIN=4.0 que o resto
 *    do pipeline usa nas 4 fontes. Não é a mesma métrica que 4,6 estrelas
 *    de verdade — é a forma de manter o mesmo filtro funcionando igual.
 *
 * 2. AVALIAÇÕES — "lastest_volume" é vendas recentes, não quantidade de
 *    avaliações (mesma aproximação já usada pro "sales" da Shopee).
 *
 * CUPOM — vem em "promo_code_info.promo_code" quando existe campanha ativa
 * pro produto. A maioria não tem — cai em null, e o Montar Mensagem já
 * sabe mostrar a variante "sem cupom" nesse caso.
 *
 * PREÇO — com target_currency=BRL fixado no Gerar Assinatura, a API
 * prioriza os campos "target_*"; quando um produto não tem conversão
 * disponível nesses campos, cai pros campos normais (sale_price/original_price).
 *
 * LINK — "promotion_link" só sai rastreado (com comissão) se o
 * Gerar Assinatura mandou tracking_id no request. Se esse campo vier vazio
 * aqui, o problema está lá, não aqui.
 *
 * ── CORREÇÃO DE 2026-09-08 ("sem âncora confiável", zero produtos) ─────
 * A API não tem um "sort por desconto" de verdade (os únicos valores
 * válidos de `sort` são por preço ou por volume de vendas — ver comentário
 * no Gerar Assinatura AliExpress). Isso significa que a lista que chega
 * aqui pode vir com produtos sem desconto nenhum (preco_de == preco_por)
 * misturados com os que têm desconto de verdade, em qualquer ordem.
 * Pra não depender de sorte de qual item sobrevive ao filtro lá na frente,
 * ordeno aqui pelo desconto REAL calculado (preco_de vs. preco_por),
 * maior desconto primeiro — quem não tem desconto nenhum vai pro final da
 * lista, mas continua incluído (a exclusão de verdade é responsabilidade
 * do "Filtrar Produtos (antes do Agent)", não deste node).
 */

const resposta = $input.first().json;

const envelope =
  resposta.aliexpress_affiliate_product_query_response &&
  resposta.aliexpress_affiliate_product_query_response.resp_result;

if (!envelope) {
  // Erro de auth/parâmetro mal formado costuma vir sem esse envelope
  // (ex.: error_response direto, ou HTML de erro de gateway).
  throw new Error(
    'AliExpress API devolveu formato inesperado (confira app_key/app_secret/assinatura): ' +
    JSON.stringify(resposta).slice(0, 500)
  );
}

if (envelope.resp_code !== 200) {
  throw new Error('AliExpress API devolveu erro: ' + (envelope.resp_msg || JSON.stringify(envelope)));
}

const resultado = envelope.result || {};
const produtosBrutos = (resultado.products && resultado.products.product) || [];
const lista = Array.isArray(produtosBrutos) ? produtosBrutos : [produtosBrutos];

function numero(v) {
  if (v === null || v === undefined || v === '') return 0;
  return Number(String(v).replace(/[^\d.,-]/g, '').replace(',', '.')) || 0;
}

// "92.1%" -> 4.6  (limpa o "%" e qualquer outro caractere não numérico antes)
function percentParaNota(v) {
  const pct = numero(v);
  return Math.round((Math.min(100, pct) / 100) * 5 * 10) / 10;
}

const produtos = lista.filter(Boolean).map((n) => {
  const precoPor = numero(n.target_sale_price ?? n.sale_price ?? n.app_sale_price);
  const precoDe = numero(n.target_original_price ?? n.original_price);

  const cupom = n.promo_code_info && n.promo_code_info.promo_code
    ? String(n.promo_code_info.promo_code)
    : null;

  // Desconto real, não o que a API "diz" que ordenou — 0 quando não há
  // preco_de válido ou quando preco_de <= preco_por (sem desconto de fato).
  const descontoReal = precoDe > precoPor ? (precoDe - precoPor) / precoDe : 0;

  return {
    descontoReal,
    json: {
      plataforma: 'aliexpress',
      id_produto: String(n.product_id),
      titulo: n.product_title,
      imagem_url: n.product_main_image_url,
      preco_por: precoPor,
      preco_de: precoDe,
      nota: percentParaNota(n.evaluate_rate),
      avaliacoes: numero(n.lastest_volume),
      link: n.promotion_link || n.product_detail_url,
      cupom,
    },
  };
});

// Maior desconto real primeiro — ver comentário no topo do arquivo.
produtos.sort((a, b) => b.descontoReal - a.descontoReal);

return produtos.map(({ json }) => ({ json }));
