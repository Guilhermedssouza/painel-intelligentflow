/**
 * n8n → Code node → modo "Run Once for All Items"
 * Nome sugerido do node: "Montar Mensagem (Padrão O&P)"
 *
 * ENTRADA: itens vindos do Agent (JSON estruturado, 1 objeto por produto):
 *   { titulo, preco_de, preco_por, cupom, link, imagem_url, plataforma,
 *     nota, avaliacoes, headline, id_produto }
 *
 * SAÍDA: 1 item por produto aprovado, com:
 *   caption (HTML pronta), + campos já formatados para o card de imagem
 *
 * ── CORREÇÃO DE 2026-09-09 — não confiar no Agent pra devolver os campos
 * intocados, mesmo ele sendo instruído a não alterá-los ──────────────────
 * O prompt do Agent (PROMPT-COLAR-NO-N8N.txt, Etapa 6) diz "devolve APENAS
 * o campo headline adicionado ao JSON que já veio... não altera nenhum
 * outro campo" — mas isso é uma instrução de prompt, não uma garantia de
 * código. Nenhum outro ponto do pipeline aceita esse tipo de confiança: a
 * própria headline é validada por código depois (validarHeadline), porque
 * "consertar headline = deixar a marca escorregar". O mesmo raciocínio
 * vale pra cupom, link, preço etc — se o LLM reformatar, arredondar ou
 * comer um campo ao reescrever o JSON (acontece com modelos pequenos tipo
 * gpt-4o-mini/Groq sob carga), o bug é silencioso: não dá erro, só sai
 * cupom sumido ou preço errado no post.
 * Fix: pega o objeto ORIGINAL do produto (de antes do Agent, pelo node
 * "Filtrar Produtos (antes do Agent)", casado por id_produto) e usa ele
 * como fonte de verdade pra tudo. Do item que chega do Agent, usa só
 * "headline" — exatamente o único campo que o Agent tem permissão de
 * escrever. Se por algum motivo o id_produto não bater com nenhum item
 * pré-Agent (não devia acontecer nunca), cai pro item.json original com
 * um aviso no log, em vez de derrubar a execução inteira.
 *
 * Produtos reprovados NÃO saem deste node (são descartados aqui, de propósito:
 * filtro de qualidade é determinístico, não é decisão de IA).
 *
 * Regras aplicadas: ver PADRAO-MARCA.md, seções 2, 3 e 4.
 *
 * ── CORREÇÃO DE 2026-09-08 ("sem output" — todos os itens do AliExpress
 * rejeitados por estourar 1024 caracteres) ──────────────────────────────
 * O link de afiliado do AliExpress (s.click.aliexpress.com/s/HASH-GIGANTE)
 * é muito mais longo que o dos outros 3 marketplaces. Colado inteiro na
 * legenda, a caption passava de 1024 chars (limite do Telegram) e a trava
 * de segurança no fim do loop descartava o produto inteiro, sem erro.
 * Fix: função encurtarLink() abaixo passa SÓ os links longos (>100 chars)
 * por um encurtador (is.gd, gratuito, sem chave) antes de montar a
 * legenda. Link continua na legenda (não virou botão) — só fica curto.
 * Se o encurtador falhar (fora do ar, DNS, etc.), cai pro link original:
 * a mensagem sai maior, mas sai.
 *
 * ── CORREÇÃO DE 2026-09-08 (v3) — causa real confirmada via console.log ──
 * Diagnóstico ao vivo mostrou que a chamada HTTP dentro do Code node
 * FUNCIONA (this.helpers.httpRequest chega até o servidor e volta com
 * resposta) — o problema é o is.gd respondendo "Error, database insert
 * failed" pra TODO link testado. Isso é um erro do lado do is.gd (documentado
 * na FAQ deles: https://is.gd/faq.php), provavelmente o IP da VPS sendo
 * tratado como abuso — não é bug de sintaxe nem bloqueio de rede.
 *
 * ── CORREÇÃO DE 2026-09-08 (v4) — TinyURL removido, risco de sequestro de
 * comissão ────────────────────────────────────────────────────────────────
 * O endpoint clássico do TinyURL (api-create.php) usado na v3 foi
 * descontinuado pela própria TinyURL e agora insere uma página intermediária
 * que passa por redirect.viglink.com antes do destino final. VigLink é um
 * serviço de "monetização de link de saída" cujo modelo é reescrever o link
 * de afiliado original com o ID de afiliado DELES — ou seja, existe risco
 * real da comissão ir pro VigLink/TinyURL em vez de pra conta AliExpress do
 * dono do bot. Removido por completo.
 * Fix: is.gd e v.gd (mesma equipe, infraestrutura separada, sem esse
 * esquema de reescrita) como único par de serviços. Se os dois falharem,
 * usa o link original — a mensagem sai maior, mas sai, e o afiliado
 * continua sendo o real (nunca passa por terceiro que possa trocar o ID).
 */

// ── Fonte de verdade contra o Agent (ver correção 2026-09-09 no topo) ──────

const PRODUTOS_PRE_AGENT = $('Filtrar Produtos (antes do Agent)').all()
  .reduce((mapa, it) => {
    if (it.json && it.json.id_produto != null) mapa[String(it.json.id_produto)] = it.json;
    return mapa;
  }, {});

/** Fonte de verdade = dado de antes do Agent; só "headline" vem do Agent. */
function dadoConfiavel(itemDoAgent) {
  const bruto = itemDoAgent.json || {};
  const original = PRODUTOS_PRE_AGENT[String(bruto.id_produto)];
  if (!original) {
    console.log(
      `[MONTAR MENSAGEM] id_produto "${bruto.id_produto}" do Agent não bateu com ` +
      'nenhum item de "Filtrar Produtos (antes do Agent)" — usando o que o Agent ' +
      'devolveu sem cruzar (não devia acontecer; investigar se acontecer).'
    );
    return bruto;
  }
  return { ...original, headline: bruto.headline };
}

// ───────────────────────── CONFIGURAÇÃO TRAVADA ─────────────────────────

const PLATAFORMAS = {
  mercado_livre: {
    nome: 'MERCADO LIVRE', emoji: '🟡',
    cta: 'COMPRAR NO MERCADO LIVRE',
    cor: '#FFE600', corTexto: '#111111', extra: null,
  },
  amazon: {
    nome: 'AMAZON', emoji: '🟠',
    cta: 'COMPRAR NA AMAZON',
    cor: '#FF9900', corTexto: '#111111', extra: null,
  },
  aliexpress: {
    nome: 'ALIEXPRESS', emoji: '🔴',
    cta: 'COMPRAR NO ALIEXPRESS',
    cor: '#E62E04', corTexto: '#FFFFFF',
    extra: '🪙 Use suas moedas no checkout para baixar mais o preço',
  },
  shopee: {
    nome: 'SHOPEE', emoji: '🛍️',
    cta: 'COMPRAR NA SHOPEE',
    cor: '#EE4D2D', corTexto: '#FFFFFF', extra: null,
  },
};

const LIMITES = {
  CAPTION_MAX: 1024,       // limite duro do Telegram para caption de foto
  TITULO_MAX: 80,
  HEADLINE_MIN: 30,
  HEADLINE_MAX: 60,
  DESCONTO_MIN: 10,        // abaixo disso não é promoção
  DESCONTO_MAX: 80,        // acima disso é preço falso ou erro de API
  NOTA_MIN: 4.0,
  AVALIACOES_MIN: 50,
};

const HEADLINE_FALLBACK = 'ACHADO DO DIA';

const PALAVRAS_PROIBIDAS = [
  'COMPRE', 'CLIQUE', 'CORRE', 'IMPERDIVEL', 'IMPERDÍVEL', 'APROVEITE',
  'NAO PERCA', 'NÃO PERCA', 'MELHOR PRECO', 'MELHOR PREÇO', 'BARATO',
  'DESCONTO', 'PROMOCAO', 'PROMOÇÃO', 'OFERTA',
];

const CUPOM_SEM = 'Aplique os cupons da loja antes de fechar o pedido';

// ── CORREÇÃO DE 2026-09-09 — cupom manual como fallback (Guilherme decidiu
// em 2026-09-09) ──────────────────────────────────────────────────────────
// A Shopee nunca devolve cupom por produto via API (confirmado, Decisão 6),
// e não existe link público de cupom por loja (pesquisado e descartado no
// CONTEXTO.md, item 2 do feedback de 2026-09-09) — a única fonte real é o
// Portal de Afiliados, manual. Em vez de sempre cair no texto genérico
// "Aplique os cupons da loja", esses produtos agora tentam primeiro um
// cupom cadastrado à mão por Guilherme numa aba do Google Sheets ("Cupons
// Manuais"), lida por um node novo chamado "Ler Cupons Manuais" (Google
// Sheets → Read). Se esse node ainda não existir no workflow (Guilherme
// não criou a aba ainda) ou não tiver linha ativa pra plataforma, cai pro
// texto fixo de sempre — nunca quebra o post por causa disso.
//
// AliExpress fica DE FORA de propósito (Guilherme pediu pra deixar pra
// depois em 2026-09-09): a AliExpress já devolve cupom real por produto
// quando existe campanha (promo_code_info.promo_code, ver Decisão 6) — não
// faz sentido um cupom manual genérico substituir um dado real específico
// do produto. Mercado Livre também fica de fora: já tem cupom real vindo
// do próprio scraping (extrair-ofertas-ml.code.js).
//
// Amazon ENTROU na lista em 2026-09-09 (2ª rodada) — não porque exista
// scraping de cupom real por produto (isso continua pendente, ver item 7 do
// CONTEXTO.md, mesmo trade-off de custo da nota/avaliação), só pra deixar a
// porta aberta caso Guilherme cadastre um cupom manual específico algum dia.
// Cupom manual tem prioridade sobre o link fixo (LINK_FIXO_CUPOM, comentário
// mais abaixo), que é o fallback padrão da Amazon hoje.
//
// Pra editar essa lista depois, só mexer aqui.
const PLATAFORMAS_CUPOM_MANUAL = ['shopee', 'amazon'];

// ── CORREÇÃO DE 2026-09-09 (2ª rodada) — link fixo pra página de cupons
// diários da Shopee, com rastreamento de afiliado ──────────────────────────
// Guilherme perguntou se dava pra puxar automaticamente os cupons do dia da
// Shopee. Fui checar a página de verdade (shopee.com.br/m/cupom-de-desconto-v23,
// logado): não existe código em texto ali pra raspar — é um sistema de
// "coletar pra carteira" (botão "Ver minha carteira"), pessoal da conta
// logada. Não tem nada automatizável nesse sentido.
//
// MAS a própria página é sempre atual (cada visitante vê os cupons válidos
// pra ele no momento em que clica) — então um link fixo pra ela, com
// rastreamento de afiliado embutido, é melhor que tanto o texto genérico
// quanto a planilha manual: nunca fica desatualizado, não depende de
// Guilherme lembrar de mexer em nada.
//
// Link gerado por Guilherme em 2026-09-09 no Portal de Afiliados da Shopee
// (Oferta → Link personalizado, com sub_id "cupomtelegram") e CONFIRMADO ao
// vivo (não só a promessa da ferramenta): o redirect real carrega
// utm_source=an_18316141051 (o AppId da conta dele, mesmo appId usado em
// gerar-assinatura-shopee.code.js) e utm_medium=affiliates — é rastreamento
// de verdade, não um link cru sem comissão.
//
// Se esse link algum dia parar de funcionar ou expirar, Guilherme gera outro
// igual (mesma página, Link personalizado) e só troca a constante abaixo —
// não precisa mexer em mais nada.
const LINK_CUPONS_SHOPEE = 'https://s.shopee.com.br/2LYAhDAjrP';

// ── CORREÇÃO DE 2026-09-09 (3ª rodada) — link fixo pra Amazon, mesmo
// princípio da Shopee, mas SEM prometer cupom que pode não existir ────────
// Testei se a Amazon tem o mesmo truque da Shopee (ferramenta que gera link
// rastreado pra uma página fixa). Achado, confirmado ao vivo, não só doc:
//
// - "Ofertas do Dia" (`/deals`) é item FIXO do menu principal da Amazon,
//   presente em toda página, ano todo — não é campanha datada (diferente
//   de `/coupons`, que hoje redireciona pra "Ofertas 9.9" e some quando a
//   campanha acabar). É o equivalente estrutural ao link da Shopee: URL
//   permanente, conteúdo dinâmico. Rastreamento confirmado: mantém
//   `?tag=0104200805-20` (o TRACKING_ID real, o mesmo já hardcoded em
//   extrair-ofertas-amazon.code.js) depois do redirect.
// - DIFERENTE da Shopee: não dá pra garantir que sempre vai ter cupom
//   ativo nessa página. O filtro "Cupons" que aparece lá dentro é um botão
//   de JavaScript (data-testid="filter-bubble-deals-collection-coupons"),
//   confirmado inspecionando o DOM — não é uma URL própria, só filtra a
//   grade sem trocar de endereço, e só aparece nos dias em que há cupons
//   ativos. Não existe link que já chegue filtrado.
// - Por isso o texto NUNCA afirma que existe cupom disponível — só convida
//   a conferir. Decisão do Guilherme em 2026-09-09: pediu pra manter a
//   palavra "cupom" no texto ("Veja os cupons disponíveis"), mas isso
//   quebraria a Decisão 4 (nunca prometer o que pode não existir, mesmo
//   risco do cupom suspeito "LEIANO99" do concorrente, item 6 do
//   CONTEXTO.md) — acordo final: "Confira cupons e ofertas na Amazon", tem
//   a palavra cupom, não afirma que tem um esperando.
//
// Se esse link parar de funcionar, é só trocar a constante abaixo — mesmo
// procedimento da Shopee.
const LINK_OFERTAS_AMAZON = 'https://www.amazon.com.br/deals?tag=0104200805-20';

// Mapa plataforma → link fixo de fallback (usado só quando NÃO há cupom real
// nem manual). Textos por plataforma porque a garantia por trás de cada link
// é diferente (ver comentários acima de cada constante).
const LINK_FIXO_CUPOM = {
  shopee: {
    link: LINK_CUPONS_SHOPEE,
    textoLegenda: 'Cupons ativos na Shopee: ',
    textoCard: 'Cupons disponíveis no app da Shopee',
  },
  amazon: {
    link: LINK_OFERTAS_AMAZON,
    textoLegenda: 'Confira cupons e ofertas na Amazon: ',
    textoCard: 'Confira cupons e ofertas na Amazon',
  },
};

/**
 * Lê a aba "Cupons Manuais" (node "Ler Cupons Manuais", Google Sheets Read)
 * e devolve o cupom ativo pra essa plataforma, ou null se não tiver.
 * Colunas esperadas na planilha: plataforma | codigo | condicao | ativo
 * ("ativo" = "sim"/"nao", em texto, pra Guilherme desativar sem apagar a
 * linha quando o cupom vencer).
 *
 * Não trava a execução se o node não existir ainda (workflow antigo, sem
 * a aba criada) — nesse caso devolve null e o cupom cai no fallback fixo,
 * exatamente como se essa correção não existisse.
 */
function cupomManual(chavePlataforma) {
  if (!PLATAFORMAS_CUPOM_MANUAL.includes(chavePlataforma)) return null;
  let linhas;
  try {
    linhas = $('Ler Cupons Manuais').all();
  } catch (e) {
    return null; // node ainda não existe no workflow — sem quebrar por isso
  }
  const linha = linhas.find((it) => {
    const j = it.json || {};
    const plat = String(j.plataforma ?? '').trim().toLowerCase();
    const ativo = String(j.ativo ?? '').trim().toLowerCase();
    return plat === chavePlataforma && ativo === 'sim' && String(j.codigo ?? '').trim();
  });
  if (!linha) return null;
  return {
    codigo: String(linha.json.codigo).trim(),
    condicao: String(linha.json.condicao ?? '').trim(),
  };
}

// Cenários disponíveis no card.template.html. A IA devolve a categoria;
// qualquer coisa fora desta lista vira 'padrao' — cenário nunca fica quebrado.
// Abaixo disso a nota nao entra no card. O produto ainda e postado
// (o filtro de qualidade ja aprovou), mas sem prova social fraca na imagem.
const AVALIACOES_PARA_MOSTRAR_NOTA = 1000;

const CATEGORIAS = [
  'cozinha', 'casa', 'tech', 'esporte',
  'beleza', 'ferramentas', 'infantil', 'moda',
];

// 'cru'        → mostra a URL inteira (estilo PromoZone; só fica bom com encurtador)
// 'mascarado'  → mostra "COMPRAR NA SHOPEE" como link clicável
const LINK_ESTILO = 'cru';

// ───────────────────────────── HELPERS ─────────────────────────────

/** Escapa apenas os 3 caracteres que quebram parse_mode HTML no Telegram. */
function escaparHtml(txt) {
  return String(txt ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** 1234.5 → "1.234,50" (pt-BR, sem o "R$", que já está no template) */
function dinheiro(valor) {
  return Number(valor).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** 4.9 → "4,9" */
function nota(valor) {
  return Number(valor).toFixed(1).replace('.', ',');
}

/** 45400 → "45,4 mil" | 320 → "320" */
function avaliacoes(qtd) {
  const n = Number(qtd) || 0;
  if (n < 1000) return String(n);
  return (n / 1000).toFixed(1).replace('.', ',') + ' mil';
}

/** 4.7 → 90 (quanto da fileira de estrelas fica dourada, em %).
 *  Arredonda para meia estrela, que é como todo marketplace exibe. */
function notaPercent(valor) {
  const n = Math.min(5, Math.max(0, Number(valor) || 0));
  const meias = Math.round(n * 2) / 2;   // 4.7 → 4.5 | 4.9 → 5
  return (meias / 5) * 100;
}

/** Corta na última palavra inteira, sem cortar no meio de uma palavra. */
function truncar(txt, max) {
  const t = String(txt ?? '').trim().replace(/\s+/g, ' ');
  if (t.length <= max) return t;
  const cortado = t.slice(0, max);
  const ultimoEspaco = cortado.lastIndexOf(' ');
  return (ultimoEspaco > max * 0.6 ? cortado.slice(0, ultimoEspaco) : cortado).trim() + '...';
}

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

/**
 * Valida a headline da IA contra as regras do PADRAO-MARCA.md §4.
 * Não tenta consertar nem pedir de novo: se falhou, usa o fallback fixo.
 * Consertar headline = deixar a marca escorregar.
 */
function validarHeadline(bruta) {
  if (!bruta) return HEADLINE_FALLBACK;
  const h = String(bruta).trim().toUpperCase().replace(/\s+/g, ' ');
  if (h.length < LIMITES.HEADLINE_MIN || h.length > LIMITES.HEADLINE_MAX) return HEADLINE_FALLBACK;
  if (/[0-9%]/.test(h)) return HEADLINE_FALLBACK;                    // sem preço, sem percentual
  if (/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(h)) return HEADLINE_FALLBACK;  // sem emoji
  if (PALAVRAS_PROIBIDAS.some((p) => h.includes(p))) return HEADLINE_FALLBACK;
  return h;
}

/** Aceita só as categorias que têm cenário desenhado. Resto vira 'padrao'. */
function validarCategoria(bruta) {
  const c = String(bruta ?? '')
    .toLowerCase().trim()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return CATEGORIAS.includes(c) ? c : 'padrao';
}

/** Escapa e corta um texto curto para o card. */
function curto(txt, max) {
  return escaparHtml(String(txt ?? '').trim().replace(/\s+/g, ' ').slice(0, max));
}

/** Monta as pastilhas de especificacao. Sem specs, devolve vazio e o card
 *  simplesmente nao mostra a coluna — nunca fica caixa vazia na tela. */
function montarSpecs(lista) {
  if (!Array.isArray(lista)) return '';
  return lista
    .filter((s) => s && s.valor)
    .slice(0, 3)
    .map((s) => (
      '<div class="spec"><div class="caixa"><div class="valor">' +
      curto(s.valor, 8) +
      '</div></div><div class="rotulo">' +
      curto(s.rotulo || '', 22) +
      '</div></div>'
    ))
    .join('');
}

/** Fabricante: a IA devolve; se falhar, usa a primeira palavra do titulo. */
function fabricante(p) {
  const m = String(p.marca ?? '').trim();
  if (m) return curto(m, 16);
  return curto(String(p.titulo ?? '').trim().split(/\s+/)[0] || '', 16);
}

/**
 * Encurta SÓ links longos (o do AliExpress passa de 1000+ chars; os
 * outros 3 marketplaces já são curtos e nem chegam a entrar no if — Shopee,
 * Mercado Livre e Amazon NUNCA passam por essa função, de propósito).
 *
 * ── CORREÇÃO DE 2026-09-08 (v5) — Bitly ────────────────────────────────
 * is.gd e v.gd (mesma equipe) devolviam "Error, database insert failed"
 * pra TODO link de AliExpress testado — não é falha de sintaxe, é rejeição
 * do lado deles. TinyURL foi descartado antes por causa do VigLink
 * (risco de sequestro de comissão — ver correção anterior). A própria
 * AliExpress não tem link curto nativo pra esse formato (confirmado: o
 * canal oficial "AliExpress Brasil" também usa bit.ly nos posts deles).
 * Fix: Bitly como serviço principal (precisa de um Access Token gratuito,
 * colar em BITLY_TOKEN abaixo), com is.gd/v.gd como reserva caso o Bitly
 * falhe. Se todos falharem, devolve o link original.
 */
const BITLY_TOKEN = 'COLE_SEU_ACCESS_TOKEN_DO_BITLY_AQUI';

const encurtarLink = async (url) => {
  if (!url || url.length < 100) return url;

  const servicos = [
    // 1) Bitly — serviço principal
    async () => {
      const resposta = await this.helpers.httpRequest({
        method: 'POST',
        url: 'https://api-ssl.bitly.com/v4/shorten',
        headers: {
          Authorization: `Bearer ${BITLY_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: { long_url: url },
        json: true,
      });
      return resposta && resposta.link;
    },
    // 2) v.gd — reserva
    async () => this.helpers.httpRequest({
      method: 'GET',
      url: 'https://v.gd/create.php',
      qs: { format: 'simple', url },
    }),
    // 3) is.gd — última reserva
    async () => this.helpers.httpRequest({
      method: 'GET',
      url: 'https://is.gd/create.php',
      qs: { format: 'simple', url },
    }),
  ];

  for (let i = 0; i < servicos.length; i++) {
    try {
      const resposta = await servicos[i]();
      const curtoUrl = String(resposta).trim();
      if (curtoUrl.startsWith('http')) return curtoUrl;
      console.log(`[ENCURTAR] serviço ${i + 1} devolveu algo que não é link: "${curtoUrl.slice(0, 80)}"`);
    } catch (e) {
      console.log(`[ENCURTAR] serviço ${i + 1} falhou: ${e && e.message}`);
    }
  }

  console.log(`[ENCURTAR] nenhum serviço funcionou, mantendo link original (tamanho ${url.length})`);
  return url; // os 2 serviços falharam: usa o link original
};

// ─────────────────────────── PROCESSAMENTO ───────────────────────────

const saida = [];

for (const item of $input.all()) {
  const p = dadoConfiavel(item);

  // 1) Plataforma precisa ser uma das 4. Sem "genérico".
  const chave = chavePlataforma(p.plataforma);
  if (!chave) continue;
  const PLAT = PLATAFORMAS[chave];

  // 2) Filtro de reputação (PADRAO-MARCA.md §2.3) — também é filtro anti-golpe
  //
  // EXCEÇÃO AMAZON (2026-09-08): este node tem seu PRÓPRIO filtro de nota,
  // duplicado do que existe em "Filtrar Produtos (antes do Agent)". Eu tinha
  // corrigido só o outro node — esqueci que este aqui repete a mesma checagem.
  // Amazon não tem nota/avaliação (scraping, sem API oficial — ver comentário
  // em "Filtrar Produtos"), então nota chega como null → vira 0 aqui → sempre
  // seria descartado. A exceção é só pra 'amazon'; Shopee/ML/AliExpress
  // continuam com a mesma exigência de sempre, sem nenhuma mudança.
  const notaNum = Number(p.nota) || 0;
  const avalNum = Number(p.avaliacoes) || 0;
  if (chave !== 'amazon') {
    if (notaNum < LIMITES.NOTA_MIN || avalNum < LIMITES.AVALIACOES_MIN) continue;
  }

  // 3) Preços e regra anti-desconto-falso (PADRAO-MARCA.md §2.2)
  const precoPor = Number(p.preco_por);
  const precoDe = Number(p.preco_de);
  if (!precoPor || precoPor <= 0) continue;

  let desconto = 0;
  let temAncora = false;

  if (precoDe && precoDe > precoPor) {
    desconto = Math.round(((precoDe - precoPor) / precoDe) * 100);
    if (desconto > LIMITES.DESCONTO_MAX) continue;        // preço "de" inflado → descarta
    if (desconto >= LIMITES.DESCONTO_MIN) temAncora = true;
    else continue;                                        // desconto irrelevante → descarta
  } else {
    continue;  // sem âncora confiável não há promoção a anunciar
  }

  // 4) Headline validada, nunca "confiada"
  const headline = validarHeadline(p.headline);

  // 5) Bloco do cupom — SEMPRE presente. Ordem de prioridade:
  //    1. Cupom REAL do produto (API/scraping — ML e AliExpress)
  //    2. Cupom manual cadastrado na planilha (se ativo=sim — Shopee/Amazon)
  //    3. Link fixo por plataforma (LINK_FIXO_CUPOM — Shopee e Amazon,
  //       comentários acima de cada constante explicam a diferença de texto)
  //    4. Texto genérico de sempre (última rede de segurança)
  let cupomLimpo = String(p.cupom ?? '').trim();
  let temCupom = cupomLimpo && !/^(null|undefined|sem cupom|n\/a|-)$/i.test(cupomLimpo);

  if (!temCupom) {
    const manual = cupomManual(chave);
    if (manual) {
      cupomLimpo = manual.codigo;
      temCupom = true;
    }
  }

  const linkFixo = !temCupom ? LINK_FIXO_CUPOM[chave] : null;

  const blocoCupom = temCupom
    ? `Cupom: <code>${escaparHtml(cupomLimpo.toUpperCase())}</code>`
    : linkFixo
      ? `${linkFixo.textoLegenda}${escaparHtml(linkFixo.link)}`
      : CUPOM_SEM;

  // 6) Título — escapado e truncado
  let titulo = escaparHtml(truncar(p.titulo, LIMITES.TITULO_MAX));

  // 6.5) Encurta o link ANTES de montar a legenda (só entra em ação se for longo)
  p.link = await encurtarLink(String(p.link || ''));

  // 7) Monta a caption (a função permite re-montar com título menor se estourar 1024)
  const montar = (tit) => {
    const link = LINK_ESTILO === 'cru'
      ? escaparHtml(p.link)
      : `<a href="${escaparHtml(p.link)}">${PLAT.cta}</a>`;

    const linhas = [
      `<b>${escaparHtml(headline)}</b>`,
      '',
      `✅ ${tit}`,
      '',
      `🔥 <b>DE ${dinheiro(precoDe)} | POR ${dinheiro(precoPor)}</b>`,
      '',
      `🎟️ ${blocoCupom}`,
    ];

    if (PLAT.extra) linhas.push(PLAT.extra);
    linhas.push('');
    linhas.push(`🔗 ${link}`);
    linhas.push('');
    linhas.push('📢 Anúncio');

    return linhas.join('\n');
  };

  let caption = montar(titulo);

  // 8) Guarda de limite: encolhe SÓ o título. Nenhuma linha do padrão é sacrificada.
  if (caption.length > LIMITES.CAPTION_MAX) {
    const excesso = caption.length - LIMITES.CAPTION_MAX;
    titulo = escaparHtml(truncar(p.titulo, Math.max(30, LIMITES.TITULO_MAX - excesso - 5)));
    caption = montar(titulo);
  }

  if (caption.length > LIMITES.CAPTION_MAX) continue; // impossivel na pratica; trava de seguranca

  saida.push({
    json: {
      // → Telegram
      caption,
      parse_mode: 'HTML',

      // → template do card (card.template.html)
      card: {
        CATEGORIA: validarCategoria(p.categoria),
        DESCONTO: desconto,
        PRECO_DE: dinheiro(precoDe),
        PRECO_POR: dinheiro(precoPor),

        // ── cabecalho do card
        MARCA: fabricante(p),
        MODELO: curto(p.modelo || p.titulo, 26),
        TIPO: curto(p.tipo || PLAT.nome, 26),
        TAGLINE: escaparHtml(headline === HEADLINE_FALLBACK ? '' : headline.toUpperCase()),

        // ── pastilhas tecnicas (vazio some da tela)
        SPECS_HTML: montarSpecs(p.specs),

        // ── faixa fixa: e marca, nao varia por post
        FAIXA: 'Oferta Imperdível',

        CUPOM_CARD: temCupom
          ? ('Cupom <b>' + escaparHtml(cupomLimpo.toUpperCase()) + '</b> no carrinho')
          : linkFixo
            ? linkFixo.textoCard
            : 'Aplique os cupons da loja antes de fechar',

        MOSTRAR_NOTA: avalNum >= AVALIACOES_PARA_MOSTRAR_NOTA ? 'sim' : 'nao',
        NOTA: nota(notaNum),
        NOTA_PERCENT: notaPercent(notaNum),
        AVALIACOES: avaliacoes(avalNum),
      },

      // → download da imagem (HTTP Request → binário → base64 → data URI)
      imagem_url: p.imagem_url,

      // → deduplicação no Google Sheets
      id_produto: p.id_produto,
      plataforma: chave,
      titulo_original: p.titulo,
      preco_por: precoPor,
      link: p.link,
      data_postagem: new Date().toISOString(),
    },
  });
}

return saida;
