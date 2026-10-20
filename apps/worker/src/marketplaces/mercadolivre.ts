// Adaptador Mercado Livre — EXPERIMENTAL (regra 2 do CLAUDE.md): nada aqui foi chamado ao vivo pelo sandbox.
//
// São DUAS credenciais independentes, que expiram de formas diferentes:
//
// 1) App de desenvolvedor (client_id + client_secret) → BUSCA de ofertas pela API oficial (api.mercadolibre.com).
//    Confirmado em 16/10/2026: a busca SEM token devolve 403. Com token usamos `grant_type=client_credentials`
//    (token do próprio app, ~6 h, pedido de novo quando vence: nada para guardar no banco). NÃO confirmado: se o app
//    aceita esse fluxo e se a busca autenticada devolve `original_price`. Se não aceitar, o caminho é
//    authorization_code + refresh_token (o refresh do ML é de uso único e exigiria regravar a credencial).
//
// 2) Sessão do navegador (cookie + X-Csrf-Token) → LINK de afiliado. Não existe API de afiliados do ML. Endereços vistos
//    ao vivo no DevTools em 20/10/2026 (não documentados, podem mudar sem aviso):
//      GET  /affiliate-program/api/v2/stripe/user/tags    → { tags: [{ tag, in_use, generated_date }] } (teste de sessão e fonte da tag)
//      POST /affiliate-program/api/v2/affiliates/createLink  corpo { urls: [url], tag } → { urls: [{ short_url, ... }], total_error, ... }
//    Autenticam com Cookie + X-Csrf-Token (sem Authorization). O token é emitido à parte: não é o cookie `_csrf`.
//    NÃO usar: `.../affiliates/coupons` (404 em 20/10) nem `POST .../stripe/user/links` (400 com o corpo do site).
//    O link a publicar é o `short_url` (meli.la) EXATAMENTE como veio: os termos do programa proíbem editar o link. Cada
//    link gerado cria um item na wishlist da conta: só geramos para o que já passou pelo filtro (pipeline → `linksCurtos`).
//
// NÃO CONFIRMADO (por isso `experimental`): se o `createLink` aceita o `permalink` da API de busca (outro subdomínio,
// `produto.mercadolivre.com.br`; só viram aceitas URLs de www.mercadolivre.com.br); se `tags` e `createLink` respondem
// quando chamados da VPS (WAF); o tamanho máximo do lote de `urls` (por isso mandamos uma URL por chamada).

import { createHash } from 'node:crypto';
import { type Offer } from '@intelligentflow/core';
import { log } from '../log';
import { chamarJson } from './http';
import { ErroMarketplace, type Busca, type Campos, type FetchFn, type MarketplaceAdapter, type ResultadoTeste } from './tipos';
import { centavosDeDecimal, numero, texto, urlHttps } from './valores';

export const HOST_ML = 'https://www.mercadolivre.com.br';
export const URL_TAGS = `${HOST_ML}/affiliate-program/api/v2/stripe/user/tags`;
export const URL_GERAR_LINK = `${HOST_ML}/affiliate-program/api/v2/affiliates/createLink`;
export const URL_TOKEN_ML = 'https://api.mercadolibre.com/oauth/token';
export const URL_BUSCA_ML = 'https://api.mercadolibre.com/sites/MLB/search';
/** Quanto tempo a tag da conta fica em memória (ela quase não muda; evita uma chamada extra por link). */
export const VALIDADE_TAG_MS = 60 * 60 * 1000;

/** Pausa entre dois links seguidos (API interna sem documentação de limite) e prazo do lote (< 35 s da rodada). */
export const PAUSA_ENTRE_LINKS_MS = 400;
export const PRAZO_LOTE_LINKS_MS = 28_000;
export const LIMITE_MAX_ML = 50;

const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

export interface CredencialMl {
  cookie: string;
  csrf_token: string;
  /** Opcionais: sem o app não há busca, mas dá para validar só o link de afiliado. */
  client_id?: string;
  client_secret?: string;
}

export const MSG_RENOVAR_SESSAO =
  'Entre no gerador de afiliados do Mercado Livre, gere um link, abra o DevTools (F12) → aba Network, clique na chamada "createLink", copie de novo o "Cookie" e o "X-Csrf-Token" e cole em Marketplaces → Mercado Livre.';

/** Começo fixo da mensagem: é o que distingue "sessão expirada" de outro erro gravado em last_error. */
export const PREFIXO_SESSAO_EXPIRADA = 'A sessão do Mercado Livre expirou';

export function erroSessaoExpirada(detalhe: string): ErroMarketplace {
  return new ErroMarketplace(`${PREFIXO_SESSAO_EXPIRADA} (${detalhe}). ${MSG_RENOVAR_SESSAO}`, 'credencial', 'sessao_expirada');
}

export const ehSessaoExpirada = (e: unknown): boolean => e instanceof ErroMarketplace && e.codigo === 'sessao_expirada';

type Json = Record<string, any>;

/**
 * Resposta dos endereços internos → JSON, ou erro. Sessão vencida aparece de três jeitos: 401/403, redirecionamento
 * para o login (redirect: 'manual') ou HTML de login com status 200 (o corpo não é JSON).
 */
export function jsonDaSessao(status: number, json: unknown): Json {
  if (status === 401) throw erroSessaoExpirada('HTTP 401');
  // 403 não prova sessão vencida: pode ser o site bloqueando o servidor. Quem conta repetições decide quando marcar erro.
  if (status === 403) {
    throw new ErroMarketplace(
      'O Mercado Livre respondeu 403: a sessão pode ter expirado OU o site pode estar bloqueando as chamadas do servidor. Se persistir, cole o cookie e o X-Csrf-Token de novo.',
      'temporario',
      CODIGO_BLOQUEIO_403,
    );
  }
  if (status >= 300 && status < 400) throw erroSessaoExpirada('o site mandou para a página de login');
  if (status === 404) throw new ErroMarketplace('O Mercado Livre respondeu 404: o endereço de teste do Mercado Livre pode ter mudado. Avise o desenvolvedor.', 'temporario', 'http_404');
  if (status === 429) throw new ErroMarketplace('O Mercado Livre bloqueou por excesso de chamadas. Espere alguns minutos.', 'temporario', 'limite');
  if (json === null || typeof json !== 'object') throw erroSessaoExpirada('a resposta veio como página de login, não como dados');
  if (status >= 400) throw new ErroMarketplace(`O Mercado Livre recusou a chamada (HTTP ${status}).`, 'temporario', `http_${status}`);
  return json as Json;
}

export const CODIGO_BLOQUEIO_403 = 'bloqueio_403';

/** Só `esquema + host + caminho`: sem `?query` e sem `#fragmento` (a URL longa de catálogo deu 400 no site). */
export function limparUrlProduto(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new ErroMarketplace('A URL do produto do Mercado Livre é inválida.', 'temporario', 'url_invalida');
  }
  return `${u.protocol}//${u.host}${u.pathname}`;
}

/** Tag do afiliado a partir da resposta de `tags`: a `in_use`, senão a primeira. */
export function tagDaResposta(j: Json): string {
  if (!Array.isArray(j.tags)) throw new ErroMarketplace('O Mercado Livre respondeu num formato inesperado ao buscar a tag de afiliado.', 'temporario', 'formato');
  const lista = (j.tags as Json[]).filter((t) => t && typeof t === 'object' && texto(t.tag));
  const escolhida = lista.find((t) => t.in_use === true) ?? lista[0];
  if (!escolhida) throw new ErroMarketplace('A conta não tem tag de afiliado no Mercado Livre. Crie a tag no programa de afiliados e tente de novo.', 'credencial', 'sem_tag');
  return texto(escolhida.tag)!;
}

/** Fim da busca de ofertas: o app não conseguiu falar com a API oficial. */
function erroApp(status: number, json: unknown, o: string): ErroMarketplace {
  const j = (json ?? {}) as Json;
  const det = [status ? `HTTP ${status}` : '', texto(j.error), texto(j.message)].filter(Boolean).join(': ');
  if (status === 429) return new ErroMarketplace('A API do Mercado Livre bloqueou por limite de chamadas. Espere alguns minutos.', 'temporario', 'limite');
  if (j.error === 'unsupported_grant_type') {
    return new ErroMarketplace(`O app do Mercado Livre não aceita o login de aplicativo (client_credentials) (${det}). Precisa do fluxo com autorização do dono: avise o desenvolvedor.`, 'credencial', 'grant');
  }
  return new ErroMarketplace(`O Mercado Livre recusou ${o} (${det}). Confira o Client ID e o Client Secret do app e se o app tem permissão para buscar.`, 'credencial', `app_${status}`);
}

// ===== Normalização =====

/** Item da busca → Offer. Sem id, título, preço em BRL ou link do anúncio → null. Sem imagem vem com imageUrl vazio. */
export function normalizarItemMl(n: Json): Offer | null {
  const id = texto(n.id);
  const titulo = texto(n.title);
  const preco = centavosDeDecimal(n.price);
  const link = urlHttps(n.permalink);
  if (!id || !titulo || preco === undefined || !link) return null;
  if (n.currency_id !== undefined && n.currency_id !== 'BRL') return null;
  if (n.condition !== undefined && n.condition !== 'new') return null;
  const antigo = centavosDeDecimal(n.original_price);
  const miniatura = texto(n.thumbnail)?.replace(/^http:\/\//, 'https://');
  const vendas = numero(n.sold_quantity);
  return {
    marketplace: 'mercadolivre',
    externalId: id,
    title: titulo,
    url: link,
    // O link de afiliado só nasce depois do filtro (linksCurtos): aqui é a URL do produto, sem tag.
    affiliateUrl: undefined,
    imageUrl: urlHttps(n.secure_thumbnail) ?? urlHttps(miniatura) ?? '',
    price: preco,
    // Só vale como "De R$ X" se for maior que o preço atual; o desconto é CALCULADO por quem filtra.
    originalPrice: antigo !== undefined && antigo > preco ? antigo : undefined,
    // A busca do ML não traz nota nem avaliações: ficam vazias (o filtro só barra "quando a loja informa").
    rating: undefined,
    sales: vendas !== undefined && vendas >= 0 ? Math.floor(vendas) : undefined,
    raw: { condition: n.condition, available_quantity: n.available_quantity, free_shipping: n.shipping?.free_shipping },
  };
}

export function separarProdutosMl(resposta: unknown): Offer[] {
  const r = (resposta ?? {}) as Json;
  if (!Array.isArray(r.results)) throw new ErroMarketplace('O Mercado Livre respondeu a busca num formato inesperado.', 'temporario', 'formato');
  return (r.results as Json[]).map(normalizarItemMl).filter((o): o is Offer => o !== null);
}

// ===== Adaptador =====

export function criarAdaptadorMercadoLivre(
  o: { fetchFn?: FetchFn; agora?: () => number; pausa?: (ms: number) => Promise<void> } = {},
): MarketplaceAdapter<CredencialMl> {
  const agora = o.agora ?? Date.now;
  const pausa = o.pausa ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const tokens = new Map<string, { token: string; venceEm: number }>();

  const tags = new Map<string, { tag: string; venceEm: number }>();

  const http = (montar: () => { url: string; init?: RequestInit }, tentativas?: number) => chamarJson(montar, { fetchFn: o.fetchFn, loja: 'Mercado Livre', tentativas });

  const cabecalhosSessao = (c: CredencialMl, post: boolean): Record<string, string> => ({
    cookie: c.cookie,
    'x-csrf-token': c.csrf_token,
    accept: 'application/json',
    'user-agent': USER_AGENT,
    origin: HOST_ML,
    referer: `${HOST_ML}/afiliados`,
    ...(post ? { 'content-type': 'application/json' } : {}),
  });

  /** Chave em memória da sessão (a conta não chega ao adaptador): hash do cookie, que muda ao colar de novo. */
  const chaveDaSessao = (c: CredencialMl) => createHash('sha256').update(c.cookie).digest('hex');

  /** GET tags (sempre ao vivo): prova a sessão e devolve a tag; atualiza o cache. */
  async function buscarTag(c: CredencialMl): Promise<string> {
    const r = await http(() => ({ url: URL_TAGS, init: { method: 'GET', headers: cabecalhosSessao(c, false), redirect: 'manual' } }));
    const j = jsonDaSessao(r.status, r.json);
    const tag = tagDaResposta(j);
    tags.set(chaveDaSessao(c), { tag, venceEm: agora() + VALIDADE_TAG_MS });
    return tag;
  }

  async function tagDaConta(c: CredencialMl): Promise<string> {
    const guardada = tags.get(chaveDaSessao(c));
    return guardada && guardada.venceEm > agora() ? guardada.tag : buscarTag(c);
  }

  async function testarSessao(c: CredencialMl): Promise<void> {
    const r = await http(() => ({ url: URL_TAGS, init: { method: 'GET', headers: cabecalhosSessao(c, false), redirect: 'manual' } }));
    const j = jsonDaSessao(r.status, r.json);
    // JSON sem `tags` (array) não prova sessão válida (pode ser outra página/erro): não afirmamos nada.
    if (!Array.isArray(j.tags)) throw new ErroMarketplace('O Mercado Livre respondeu num formato inesperado ao testar a sessão.', 'temporario', 'formato');
    if (j.tags.length) tags.set(chaveDaSessao(c), { tag: tagDaResposta(j), venceEm: agora() + VALIDADE_TAG_MS });
  }

  /** Link curto (`short_url`) de UM produto, uma tentativa só. Erro de sessão sobe como 'sessao_expirada'. */
  async function gerarLink(c: CredencialMl, urlProduto: string): Promise<string> {
    const tag = await tagDaConta(c);
    const corpo = JSON.stringify({ urls: [limparUrlProduto(urlProduto)], tag });
    // POST: sem repetir em erro de rede/5xx, porque um timeout ambíguo pode ter criado o link (e o item na wishlist).
    const r = await http(() => ({ url: URL_GERAR_LINK, init: { method: 'POST', headers: cabecalhosSessao(c, true), body: corpo, redirect: 'manual' } }), 1);
    const j = jsonDaSessao(r.status, r.json);
    const primeiro = Array.isArray(j.urls) ? (j.urls[0] as Json | undefined) : undefined;
    const curto = (numero(j.total_error) ?? 0) > 0 ? undefined : urlHttps(primeiro?.short_url);
    if (!curto) throw new ErroMarketplace('O Mercado Livre não devolveu o link curto (short_url) deste produto.', 'temporario', 'sem_short_url');
    return curto;
  }

  async function tokenDoApp(c: CredencialMl, renovar = false): Promise<string> {
    if (!c.client_id || !c.client_secret) {
      throw new ErroMarketplace('Para buscar ofertas no Mercado Livre, preencha o Client ID e o Client Secret do app em Marketplaces.', 'credencial', 'sem_app');
    }
    const guardado = tokens.get(c.client_id);
    if (!renovar && guardado && guardado.venceEm > agora()) return guardado.token;
    const corpo = new URLSearchParams({ grant_type: 'client_credentials', client_id: c.client_id, client_secret: c.client_secret }).toString();
    const r = await http(() => ({
      url: URL_TOKEN_ML,
      init: { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' }, body: corpo },
    }));
    const j = (r.json ?? {}) as Json;
    const token = texto(j.access_token);
    if (r.status !== 200 || !token) throw erroApp(r.status, r.json, 'o login do app');
    // Pede de novo 5 min antes de vencer (expires_in em segundos; padrão do ML: 6 h).
    const segundos = numero(j.expires_in) ?? 3600;
    tokens.set(c.client_id, { token, venceEm: agora() + Math.max(60, segundos - 300) * 1000 });
    return token;
  }

  async function buscarApi(c: CredencialMl, url: string): Promise<unknown> {
    for (let tentativa = 1; ; tentativa++) {
      const token = await tokenDoApp(c, tentativa > 1);
      const r = await http(() => ({ url, init: { method: 'GET', headers: { accept: 'application/json', authorization: `Bearer ${token}` } } }));
      // 401 = token vencido antes da hora: pede outro e repete uma vez.
      if (r.status === 401 && tentativa === 1) continue;
      if (r.status !== 200) throw erroApp(r.status, r.json, 'a busca');
      return r.json;
    }
  }

  const urlBusca = (palavra: string, limite: number, pagina: number) =>
    `${URL_BUSCA_ML}?${new URLSearchParams({ q: palavra, limit: String(limite), offset: String((pagina - 1) * limite), condition: 'new' }).toString()}`;

  return {
    id: 'mercadolivre',
    status: 'experimental',

    validar(campos: Campos) {
      // O cookie colado do DevTools às vezes traz o rótulo "Cookie:" e quebras de linha.
      const colado = (campos.cookie ?? '').replace(/^cookie:\s*/i, '').replace(/\s*[\r\n]+\s*/g, ' ').trim();
      // Descarta só os pares nome=valor com caractere fora de 0x20–0x7E (ex.: LAST_SEARCH com acento): o `fetch` do Node
      // recusa cabeçalho com caractere acima de 255. Os outros pares seguem intactos.
      const cookie = colado.split(';').map((p) => p.trim()).filter((p) => p && /^[\x20-\x7E]+$/.test(p)).join('; ');
      const csrf_token = (campos.csrf_token ?? '').trim();
      const client_id = (campos.client_id ?? '').trim();
      const client_secret = (campos.client_secret ?? '').trim();
      if (cookie.length < 20) {
        return { ok: false, erro: 'Cookie inválido: cole o valor inteiro do cabeçalho "Cookie" (texto longo) copiado do DevTools.' };
      }
      if (!/^[\x21-\x7E]{8,512}$/.test(csrf_token)) {
        return { ok: false, erro: 'X-Csrf-Token inválido: copie o valor do cabeçalho "X-Csrf-Token" (não é o cookie _csrf).' };
      }
      if (!!client_id !== !!client_secret) return { ok: false, erro: 'Preencha o Client ID e o Client Secret do app juntos (ou deixe os dois em branco).' };
      if (client_id && !/^\d{6,20}$/.test(client_id)) return { ok: false, erro: 'Client ID inválido: são só números (Minhas aplicações no site de desenvolvedores do Mercado Livre).' };
      if (client_secret && !/^[\x21-\x7E]{16,128}$/.test(client_secret)) return { ok: false, erro: 'Client Secret inválido: copie de novo do app no site de desenvolvedores.' };
      return { ok: true, credencial: { cookie, csrf_token, ...(client_id ? { client_id, client_secret } : {}) } };
    },

    async testCredentials(c): Promise<ResultadoTeste> {
      try {
        await testarSessao(c);
        if (!c.client_id) return { ok: true, mensagem: 'Sessão do Mercado Livre confirmada (link de afiliado). Falta o app para buscar ofertas.' };
        await buscarApi(c, urlBusca('fone', 1, 1));
        return { ok: true, mensagem: 'Sessão e app do Mercado Livre confirmados (link de afiliado e busca).' };
      } catch (e) {
        if (e instanceof ErroMarketplace) return { ok: false, tipo: e.tipo, mensagem: e.mensagem, ...(e.codigo ? { codigo: e.codigo } : {}) };
        return { ok: false, tipo: 'temporario', mensagem: 'Erro inesperado ao falar com o Mercado Livre. Tente de novo.' };
      }
    },

    async search(c, busca: Busca) {
      if (!busca.keyword.trim()) throw new ErroMarketplace('O Mercado Livre busca por palavra-chave: preencha "Keywords obrigatórias" no grupo.', 'temporario', 'sem_palavra');
      const limite = Math.min(LIMITE_MAX_ML, Math.max(1, Math.floor(busca.limite)));
      return separarProdutosMl(await buscarApi(c, urlBusca(busca.keyword.trim(), limite, Math.max(1, busca.pagina ?? 1))));
    },

    async linksCurtos(c, ofertas) {
      const links = new Map<string, string>();
      let erro: string | undefined;
      const inicio = agora();
      const registrar = () => log.info(`[mercadolivre] links gerados: ${links.size} de ${ofertas.length}`);
      for (const [i, oferta] of ofertas.entries()) {
        if (i > 0) await pausa(PAUSA_ENTRE_LINKS_MS);
        if (agora() - inicio > PRAZO_LOTE_LINKS_MS) {
          erro ??= 'O lote de links demorou demais; o resto fica para a próxima rodada.';
          break;
        }
        try {
          links.set(oferta.externalId, await gerarLink(c, oferta.url));
        } catch (e) {
          if (!(e instanceof ErroMarketplace)) throw e;
          if (ehSessaoExpirada(e)) {
            registrar();
            return { links, erro: e.mensagem, sessaoExpirada: true };
          }
          if (e.codigo === CODIGO_BLOQUEIO_403) {
            registrar();
            return { links, erro: e.mensagem, bloqueio403: true };
          }
          log.aviso(`[mercadolivre] link não gerado: codigo=${e.codigo ?? '-'}`);
          erro ??= e.mensagem;
        }
      }
      registrar();
      return { links, ...(erro ? { erro } : {}) };
    },

    async affiliateLink(c, oferta) {
      return gerarLink(c, oferta.url);
    },
  };
}
