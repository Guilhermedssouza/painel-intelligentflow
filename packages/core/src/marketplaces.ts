import type { Marketplace } from './types';

/** Campo do modal "Configurar marketplace" (docs/01-ESPECIFICACAO-TELAS.md §2). */
export interface CampoCredencial {
  /** Nome do campo no corpo de POST /credentials/:marketplace. */
  chave: string;
  rotulo: string;
  /** Segredo: vai cifrado (AES-256-GCM), nunca volta para o navegador. Não segredo vai em public_fields. */
  segredo: boolean;
  obrigatorio: boolean;
  tipo?: 'texto' | 'textarea';
  placeholder?: string;
  ajuda?: string;
  /** Título do bloco do modal em que o campo aparece (lojas com mais de um tipo de credencial). Ausente = bloco único. */
  bloco?: string;
}

/** Bloco do modal com texto próprio (Mercado Livre: OAuth do app e sessão do navegador expiram de formas diferentes). */
export interface BlocoCredencial {
  titulo: string;
  descricao: string;
}

export interface MarketplaceInfo {
  id: Marketplace;
  nome: string;
  /** Nome curto usado em {marketplace} nas mensagens. */
  nomeCurto: string;
  /** Texto de chamada usado em {cta} (PADRAO-MARCA.md §3). */
  cta: string;
  /** Descrição da credencial mostrada no card (docs/01-ESPECIFICACAO-TELAS.md §2). */
  credencial: string;
  /** Campos do modal de configuração, na ordem da especificação. */
  campos: CampoCredencial[];
  /** Explicação de cada bloco (chave = `CampoCredencial.bloco`), na ordem em que aparecem. */
  blocos?: BlocoCredencial[];
  experimental: boolean;
  /** Fase em que "Testar e Salvar" fica ativo (docs/03-FASES.md). */
  fase: number;
  /** Painel de afiliado da loja ("Abrir plataforma"). */
  urlPlataforma: string;
  /** Texto curto no card da loja (Mercado Livre: de onde saem os valores e que expiram). */
  avisoCartao?: string;
  /** Observação fixa do modal (texto da especificação). */
  observacao?: string;
  /** "Onde encontrar…": passo a passo em texto. */
  ondeEncontrar: { titulo: string; passos: string[] };
}

const BLOCO_ML_APP = '1. App de desenvolvedor (busca de ofertas)';
const BLOCO_ML_SESSAO = '2. Sessão do navegador (link de afiliado)';

const CAMPOS_AWIN: CampoCredencial[] = [
  { chave: 'publisher_id', rotulo: 'Publisher ID', segredo: false, obrigatorio: true, placeholder: 'ex: 1234567' },
  { chave: 'feed_key', rotulo: 'Chave do Data Feed', segredo: true, obrigatorio: true },
];

const PASSOS_AWIN = {
  titulo: 'Onde encontrar o Publisher ID e a chave do Data Feed',
  passos: [
    'Entre no painel da Awin como publisher.',
    'O Publisher ID aparece no canto superior, ao lado do nome da sua conta.',
    'A chave fica em Toolbox → Create-a-Feed (ou Product Feeds) → "API Key" / "Download key".',
    'O anunciante precisa ter aprovado sua conta no programa dele.',
  ],
};

export const MARKETPLACES: readonly MarketplaceInfo[] = [
  {
    id: 'amazon',
    nomeCurto: 'Amazon',
    cta: 'COMPRAR NA AMAZON',
    nome: 'Amazon BR',
    credencial: 'Tag de afiliado e, opcionalmente, cookies do SiteStripe.',
    campos: [
      { chave: 'tag', rotulo: 'Tag de afiliado', segredo: false, obrigatorio: true, placeholder: 'ex: meunome-20' },
      {
        chave: 'cookies',
        rotulo: 'Cookies do SiteStripe (opcional)',
        segredo: true,
        obrigatorio: false,
        tipo: 'textarea',
        ajuda: 'Como exportar os cookies: entre na Amazon com a conta de Associado, abra as ferramentas do navegador (F12) → Aplicativo → Cookies e copie os de amazon.com.br.',
      },
    ],
    experimental: false,
    fase: 7,
    urlPlataforma: 'https://associados.amazon.com.br',
    observacao: 'Sem cookies: links usam tag simples. Com cookies: links encurtados via SiteStripe.',
    ondeEncontrar: {
      titulo: 'Onde encontrar a tag de afiliado',
      passos: [
        'Entre em associados.amazon.com.br.',
        'A tag aparece no canto superior direito (termina em -20).',
        'Para mais de uma tag: Conta → Gerenciar IDs de rastreamento.',
      ],
    },
  },
  {
    id: 'mercadolivre',
    nomeCurto: 'Mercado Livre',
    cta: 'COMPRAR NO MERCADO LIVRE',
    nome: 'Mercado Livre',
    credencial: 'App de desenvolvedor (busca de ofertas) e sessão do navegador (link de afiliado).',
    blocos: [
      {
        titulo: BLOCO_ML_APP,
        descricao:
          'Serve para BUSCAR ofertas pela API oficial do Mercado Livre. Vem do seu app em developers.mercadolivre.com.br. Não expira por si só: o worker pede um token novo sozinho. Opcional para testar só o link de afiliado, mas sem ele a loja não busca nada.',
      },
      {
        titulo: BLOCO_ML_SESSAO,
        descricao:
          'Serve para GERAR o link de afiliado (meli.la). O Mercado Livre não tem API de afiliados, então usamos a sessão do seu navegador logado. Diferente das outras lojas, isto EXPIRA (dias ou semanas) e você precisa colar de novo quando o painel avisar "sessão expirada".',
      },
    ],
    campos: [
      { chave: 'client_id', rotulo: 'Client ID do app', segredo: false, obrigatorio: false, placeholder: 'ex: 1234567890123456', bloco: BLOCO_ML_APP },
      { chave: 'client_secret', rotulo: 'Client Secret do app', segredo: true, obrigatorio: false, bloco: BLOCO_ML_APP },
      {
        chave: 'cookie',
        rotulo: 'Cookie da sessão',
        segredo: true,
        obrigatorio: true,
        tipo: 'textarea',
        bloco: BLOCO_ML_SESSAO,
        ajuda: 'Texto longo (mais de 3 mil caracteres). No gerador de afiliados, gere um link com o DevTools (F12) aberto na aba Network, clique na chamada "createLink" → Request Headers → copie o valor inteiro de "Cookie". Se tiver acento em algum cookie (ex.: LAST_SEARCH), o painel descarta só esse.',
      },
      {
        chave: 'csrf_token',
        rotulo: 'X-Csrf-Token',
        segredo: true,
        obrigatorio: true,
        bloco: BLOCO_ML_SESSAO,
        ajuda: 'Na mesma chamada "createLink", em Request Headers, copie o valor de "X-Csrf-Token". Não é o cookie "_csrf": é um valor diferente.',
      },
    ],
    avisoCartao:
      'O cookie e o X-Csrf-Token saem do DevTools do navegador logado (F12 → aba Network) e EXPIRAM: diferente das outras lojas, que usam chave permanente. O painel testa todo dia e avisa quando precisar colar de novo.',
    experimental: true,
    fase: 7,
    urlPlataforma: 'https://www.mercadolivre.com.br/afiliados',
    observacao:
      'Experimental: o gerador de link usa endereços internos do Mercado Livre (não documentados) e a busca ainda não foi confirmada com a sua conta. Cada link gerado cria um item na lista de favoritos da conta.',
    ondeEncontrar: {
      titulo: 'Onde encontrar o cookie e o X-Csrf-Token (DevTools)',
      passos: [
        'No navegador, entre no gerador de afiliados do Mercado Livre (mercadolivre.com.br/afiliados) com a conta de afiliado.',
        'Abra as ferramentas do navegador (F12) e vá na aba Network (Rede).',
        'No gerador, cole o endereço de um produto e gere o link. Na aba Network, clique na chamada "createLink" (filtre por "createLink").',
        'Em Headers → Request Headers, copie o valor inteiro de "Cookie" e o valor de "X-Csrf-Token" e cole nos dois campos. A tag de afiliado o painel descobre sozinho.',
        'Quando o painel avisar "sessão expirada", repita estes passos. Client ID e Secret do app (bloco de cima): developers.mercadolivre.com.br → Minhas aplicações → seu app.',
      ],
    },
  },
  {
    id: 'shopee',
    nomeCurto: 'Shopee',
    cta: 'COMPRAR NA SHOPEE',
    nome: 'Shopee',
    credencial: 'AppID e Secret da API de afiliados.',
    campos: [
      { chave: 'app_id', rotulo: 'AppID', segredo: true, obrigatorio: true, placeholder: 'ex: 18300000000' },
      { chave: 'secret', rotulo: 'Secret', segredo: true, obrigatorio: true },
    ],
    experimental: false,
    fase: 3,
    urlPlataforma: 'https://affiliate.shopee.com.br/open_api',
    ondeEncontrar: {
      titulo: 'Onde encontrar meu AppID e Secret',
      passos: [
        'Entre em affiliate.shopee.com.br com a conta de afiliado.',
        'Menu Open API (se não aparecer, peça acesso à Open API no próprio painel; a Shopee aprova a conta).',
        'Na página da Open API aparecem o AppID e o Secret. Copie os dois.',
        'Se você gerar um Secret novo lá, o antigo para de funcionar: salve o novo aqui.',
      ],
    },
  },
  {
    id: 'aliexpress',
    nomeCurto: 'AliExpress',
    cta: 'COMPRAR NO ALIEXPRESS',
    nome: 'AliExpress',
    credencial: 'App Key, App Secret e Tracking ID.',
    campos: [
      { chave: 'app_key', rotulo: 'App Key', segredo: true, obrigatorio: true, placeholder: 'ex: 512345' },
      { chave: 'app_secret', rotulo: 'App Secret', segredo: true, obrigatorio: true },
      { chave: 'tracking_id', rotulo: 'Tracking ID', segredo: false, obrigatorio: true, placeholder: 'default' },
    ],
    experimental: false,
    fase: 3,
    urlPlataforma: 'https://openservice.aliexpress.com',
    ondeEncontrar: {
      titulo: 'Onde encontrar App Key, App Secret e Tracking ID',
      passos: [
        'App Key e App Secret: entre em openservice.aliexpress.com → App Console → seu app (tipo Affiliate) → App Overview.',
        'O app precisa da permissão "Standard API for Publishers" ativa.',
        'Se o app estiver em status "Test", o limite de chamadas é baixo: peça "apply app online" no App Console.',
        'Tracking ID: entre em portals.aliexpress.com → Account → Tracking ID. Se nunca criou outro, use "default".',
      ],
    },
  },
  {
    id: 'kabum',
    nomeCurto: 'KaBuM!',
    cta: 'COMPRAR NA KABUM!',
    nome: 'KaBuM! (Awin)',
    credencial: 'Publisher ID e chave do Data Feed da Awin.',
    campos: CAMPOS_AWIN,
    experimental: false,
    fase: 6,
    urlPlataforma: 'https://ui.awin.com',
    ondeEncontrar: PASSOS_AWIN,
  },
  {
    id: 'nike',
    nomeCurto: 'Nike',
    cta: 'COMPRAR NA NIKE',
    nome: 'Nike (Awin)',
    credencial: 'Publisher ID e chave do Data Feed da Awin.',
    campos: CAMPOS_AWIN,
    experimental: false,
    fase: 6,
    urlPlataforma: 'https://ui.awin.com',
    ondeEncontrar: PASSOS_AWIN,
  },
  {
    id: 'adidas',
    nomeCurto: 'Adidas',
    cta: 'COMPRAR NA ADIDAS',
    nome: 'Adidas (Awin)',
    credencial: 'Publisher ID e chave do Data Feed da Awin.',
    campos: CAMPOS_AWIN,
    experimental: false,
    fase: 6,
    urlPlataforma: 'https://ui.awin.com',
    ondeEncontrar: PASSOS_AWIN,
  },
  {
    id: 'temu',
    nomeCurto: 'Temu',
    cta: 'COMPRAR NA TEMU',
    nome: 'Temu',
    credencial: 'Share ID de afiliado.',
    campos: [{ chave: 'share_id', rotulo: 'Share ID', segredo: false, obrigatorio: true }],
    experimental: true,
    fase: 11,
    urlPlataforma: 'https://www.temu.com',
    ondeEncontrar: {
      titulo: 'Onde encontrar o Share ID',
      passos: ['No app ou site da Temu, entre no programa de afiliados.', 'O Share ID aparece nos links de compartilhamento gerados por você.'],
    },
  },
  {
    id: 'shein',
    nomeCurto: 'Shein',
    cta: 'COMPRAR NA SHEIN',
    nome: 'Shein',
    credencial: 'ID de afiliado direto (url_from=affiliate_koc_...).',
    campos: [{ chave: 'affiliate_id', rotulo: 'ID de afiliado direto', segredo: false, obrigatorio: true, placeholder: 'affiliate_koc_...' }],
    experimental: true,
    fase: 11,
    urlPlataforma: 'https://www.shein.com.br',
    ondeEncontrar: {
      titulo: 'Onde encontrar o ID de afiliado',
      passos: ['Gere um link de afiliado no programa da Shein.', 'O ID é o valor de url_from no link (começa com affiliate_koc_).'],
    },
  },
];

export function marketplaceInfo(id: Marketplace): MarketplaceInfo {
  const info = MARKETPLACES.find((m) => m.id === id);
  if (!info) throw new Error(`Marketplace desconhecido: ${id}`);
  return info;
}

/** Fase atual do projeto: lojas com fase <= esta têm "Testar e Salvar" ativo. */
export const FASE_MARKETPLACES_ATIVA = 3;

/** Lojas fora da regra de fase acima que já têm adaptador (Fase 7A: só o Mercado Livre; a Amazon é a 7B). */
export const MARKETPLACES_ATIVOS_ALEM_DA_FASE: readonly string[] = ['mercadolivre'];

/** "Testar e Salvar" ativo: a fase da loja já chegou ou ela tem adaptador adiantado. */
export function marketplaceAtivo(m: Pick<MarketplaceInfo, 'id' | 'fase'>): boolean {
  return m.fase <= FASE_MARKETPLACES_ATIVA || MARKETPLACES_ATIVOS_ALEM_DA_FASE.includes(m.id);
}
