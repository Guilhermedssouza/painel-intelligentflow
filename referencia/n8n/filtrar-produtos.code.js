/**
 * n8n → Code node → modo "Run Once for All Items"
 * Nome do node: "Filtrar Produtos (antes do Agent)"
 *
 * POSIÇÃO NO FLUXO: depois do Merge das 4 fontes, ANTES do Agent.
 *
 * POR QUE ESTE NODE EXISTE:
 * Filtro determinístico custa zero. Token de LLM custa dinheiro e tem
 * limite de contexto. Mandar 200 produtos crus para o Agent e só depois
 * descartar 190 por nota baixa é pagar para a IA analisar lixo — e ainda
 * piora a saída dela, que fica peneirando em vez de escrever.
 *
 * Este node derruba o volume ANTES da IA entrar. O Agent só recebe o que
 * já passou em tudo e só faz o que o código não faz: escrever a headline.
 *
 * ENTRADA: produtos crus das 4 fontes (campos podem vir com nomes diferentes)
 * SAÍDA: produtos aprovados, campos normalizados, ordenados por desconto
 */

const LIMITES = {
  DESCONTO_MIN: 10,        // abaixo disso não é promoção
  DESCONTO_MAX: 80,        // acima disso é preço "de" inflado ou erro de API
  NOTA_MIN: 4.0,
  AVALIACOES_MIN: 50,
  MAX_POR_EXECUCAO: 10,    // teto duro de custo: nunca mais que isso vai pra IA
};

/** Normaliza "Mercado Livre", "MERCADO_LIVRE", "mercadolivre" → "mercado_livre" */
function chavePlataforma(valor) {
  const s = String(valor ?? '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z]/g, '');
  if (s.includes('mercado')) return 'mercado_livre';
  if (s.includes('amazon')) return 'amazon';
  if (s.includes('ali')) return 'aliexpress';
  if (s.includes('shopee')) return 'shopee';
  return null;
}

/** Cada API devolve o mesmo dado com nome diferente. Pega o primeiro que existir. */
function pegar(obj, ...chaves) {
  for (const k of chaves) {
    const v = k.split('.').reduce((o, parte) => (o == null ? undefined : o[parte]), obj);
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return null;
}

function numero(v) {
  if (v === null || v === undefined) return 0;
  // aceita "R$ 1.234,56" e 1234.56
  if (typeof v === 'string') {
    const limpo = v.replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.');
    return Number(limpo) || 0;
  }
  return Number(v) || 0;
}

const aprovados = [];

for (const item of $input.all()) {
  const p = item.json;

  // ── Normalização (nomes de campo variam entre Shopee / ML / Amazon / AliExpress)
  const plataforma = chavePlataforma(
    pegar(p, 'plataforma', 'platform', 'fonte', 'source', 'loja')
  );
  if (!plataforma) continue;

  const titulo = pegar(p, 'titulo', 'title', 'productName', 'name', 'item_name');
  const link = pegar(p, 'link', 'link_afiliado', 'offerLink', 'affiliateLink', 'url', 'permalink');
  const imagem = pegar(p, 'imagem_url', 'imageUrl', 'image', 'thumbnail', 'image_url', 'pictureUrl');
  const idProduto = pegar(p, 'id_produto', 'itemId', 'item_id', 'id', 'asin', 'productId');

  if (!titulo || !link || !imagem || !idProduto) continue;   // sem isso não há post

  const precoPor = numero(pegar(p, 'preco_por', 'price', 'salePrice', 'priceMin', 'current_price'));
  const precoDe = numero(pegar(p, 'preco_de', 'originalPrice', 'listPrice', 'priceBefore', 'old_price'));

  const nota = numero(pegar(p, 'nota', 'rating', 'ratingStar', 'item_rating', 'stars'));
  const avaliacoes = numero(pegar(p, 'avaliacoes', 'reviews', 'reviewCount', 'ratingCount', 'sales'));

  // ── Filtro 1: reputação (também é filtro anti-golpe)
  if (nota < LIMITES.NOTA_MIN) continue;
  if (avaliacoes < LIMITES.AVALIACOES_MIN) continue;

  // ── Filtro 2: preço válido
  if (!precoPor || precoPor <= 0) continue;
  if (!precoDe || precoDe <= precoPor) continue;      // sem âncora confiável, não anuncia

  // ── Filtro 3: desconto real (anti preço "de" inflado)
  const desconto = Math.round(((precoDe - precoPor) / precoDe) * 100);
  if (desconto < LIMITES.DESCONTO_MIN) continue;
  if (desconto > LIMITES.DESCONTO_MAX) continue;

  aprovados.push({
    json: {
      id_produto: String(idProduto),
      plataforma,
      titulo: String(titulo).trim().replace(/\s+/g, ' '),
      preco_de: precoDe,
      preco_por: precoPor,
      desconto,
      cupom: pegar(p, 'cupom', 'coupon', 'couponCode', 'voucher_code') || null,
      link: String(link),
      imagem_url: String(imagem),
      nota,
      avaliacoes,
    },
  });
}

// ── Ordena pelo melhor desconto e corta no teto.
// O corte é a trava de custo: mesmo que as 4 fontes devolvam 500 produtos,
// a IA nunca recebe mais que MAX_POR_EXECUCAO.
aprovados.sort((a, b) => b.json.desconto - a.json.desconto);

return aprovados.slice(0, LIMITES.MAX_POR_EXECUCAO);
