// Adaptador Mercado Livre — EXPERIMENTAL (regra 2 do CLAUDE.md): nada aqui foi chamado ao vivo pelo sandbox.
//
// Uma credencial só: a SESSÃO do navegador (cookie + X-Csrf-Token). Ela serve para BUSCAR ofertas (hub de afiliados) e para
// gerar o LINK (createLink). A busca pela API oficial (api.mercadolibre.com) deu 403 mesmo com token de app em 20/10/2026 e saiu.
//
// 1) Busca: POST /affiliate-program/api/hub/search?is_affiliate=true&device=desktop com o Cookie (SEM X-Csrf-Token: testado
//    em 20/10/2026 na VPS, 200 com 18 itens). 18 por página, `offset` 18, 36…. NÃO CONFIRMADO: uso repetido várias vezes por dia.
//
// 2) LINK de afiliado (cookie + X-Csrf-Token). Não existe API de afiliados do ML. Endereços vistos
//    ao vivo no DevTools em 20/10/2026 (não documentados, podem mudar sem aviso):
//      GET  /affiliate-program/api/v2/stripe/user/tags    → { tags: [{ tag, in_use, generated_date }] } (teste de sessão e fonte da tag)
//      POST /affiliate-program/api/v2/affiliates/createLink  corpo { urls: [url], tag } → { urls: [{ short_url, ... }], total_error, ... }
//    Autenticam com Cookie + X-Csrf-Token (sem Authorization). O token é emitido à parte: não é o cookie `_csrf`.
//    NÃO usar: `.../affiliates/coupons` (404 em 20/10) nem `POST .../stripe/user/links` (400 com o corpo do site).
//    O link a publicar é o `short_url` (meli.la) EXATAMENTE como veio: os termos do programa proíbem editar o link. Cada
//    link gerado cria um item na wishlist da conta: só geramos para o que já passou pelo filtro (pipeline → `linksCurtos`).
//
// NÃO CONFIRMADO (por isso `experimental`): `createLink` pela VPS (no gerador do dono, em 20/10, as 3 formas de URL —
// `/p/MLB…`, `produto.mercadolivre.com.br/MLB-…` e `/up/MLBU…` — geraram meli.la); `tags` pela VPS; o tamanho máximo do lote
// de `urls` (por isso uma URL por chamada); `.webp` como imagem do post; hub/search repetido várias vezes por dia.

import { createHash } from 'node:crypto';
import { type Offer } from '@intelligentflow/core';
import { log } from '../log';
import { chamarJson } from './http';
import { limparUrlProduto, normalizarRespostaHub } from './mercadolivrePolycard';
import { ErroMarketplace, type Busca, type Campos, type FetchFn, type MarketplaceAdapter, type ResultadoTeste } from './tipos';
import { numero, texto, urlHttps } from './valores';

export { limparUrlProduto };

export const HOST_ML = 'https://www.mercadolivre.com.br';
export const URL_TAGS = `${HOST_ML}/affiliate-program/api/v2/stripe/user/tags`;
export const URL_GERAR_LINK = `${HOST_ML}/affiliate-program/api/v2/affiliates/createLink`;
export const URL_HUB_BUSCA = `${HOST_ML}/affiliate-program/api/hub/search?is_affiliate=true&device=desktop`;
export const REFERER_HUB = `${HOST_ML}/afiliados/hub`;
/** O hub devolve 18 cards por página; `offset` anda de 18 em 18. */
export const ITENS_POR_PAGINA_HUB = 18;
/** No máximo 2 páginas por coleta (decisão de 22/10: cada busca a mais é risco para a conta) e pausa mínima entre duas chamadas ao hub. */
export const MAX_PAGINAS_HUB = 2;
export const PAUSA_ENTRE_PAGINAS_MS = 1_500;
/** Palavra da busca de teste ao salvar a credencial. */
export const PALAVRA_DE_TESTE = 'fone';
/** Quanto tempo a tag da conta fica em memória (ela quase não muda; evita uma chamada extra por link). */
export const VALIDADE_TAG_MS = 60 * 60 * 1000;

/** Pausa entre dois links seguidos (API interna sem documentação de limite) e prazo do lote (< 35 s da rodada). */
export const PAUSA_ENTRE_LINKS_MS = 400;
export const PRAZO_LOTE_LINKS_MS = 28_000;

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';

export interface CredencialMl {
  cookie: string;
  csrf_token: string;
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

/** Código de categoria do ML (MLB1051). Qualquer outra coisa não vai para o hub. */
export const CODIGO_CATEGORIA_ML = /^MLB\d{1,12}$/;

/** Tag do afiliado a partir da resposta de `tags`: a `in_use`, senão a primeira. */
export function tagDaResposta(j: Json): string {
  if (!Array.isArray(j.tags)) throw new ErroMarketplace('O Mercado Livre respondeu num formato inesperado ao buscar a tag de afiliado.', 'temporario', 'formato');
  const lista = (j.tags as Json[]).filter((t) => t && typeof t === 'object' && texto(t.tag));
  const escolhida = lista.find((t) => t.in_use === true) ?? lista[0];
  if (!escolhida) throw new ErroMarketplace('A conta não tem tag de afiliado no Mercado Livre. Crie a tag no programa de afiliados e tente de novo.', 'credencial', 'sem_tag');
  return texto(escolhida.tag)!;
}

// ===== Adaptador =====

export function criarAdaptadorMercadoLivre(
  o: { fetchFn?: FetchFn; agora?: () => number; pausa?: (ms: number) => Promise<void> } = {},
): MarketplaceAdapter<CredencialMl> {
  const agora = o.agora ?? Date.now;
  const pausa = o.pausa ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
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

  /** A busca usa SÓ o cookie: o teste de 20/10 na VPS passou sem o `X-Csrf-Token`. */
  const cabecalhosHub = (c: CredencialMl): Record<string, string> => ({
    cookie: c.cookie,
    'content-type': 'application/json',
    accept: 'application/json',
    'accept-language': 'pt-BR,pt;q=0.9',
    origin: HOST_ML,
    referer: REFERER_HUB,
    'user-agent': USER_AGENT,
  });

  let fimDaUltimaChamadaHub = 0;

  /** Uma página do hub (18 cards), uma tentativa só. Palavra vazia = mais vendidos. Respeita a pausa entre chamadas. */
  async function paginaDoHub(c: CredencialMl, palavra: string, pagina: number, categoria?: string, aoDescartar?: Busca['aoDescartar']): Promise<Offer[]> {
    if (pagina > MAX_PAGINAS_HUB) return [];
    if (categoria !== undefined && !CODIGO_CATEGORIA_ML.test(categoria)) {
      throw new ErroMarketplace(`Código de categoria do Mercado Livre inválido ("${categoria.slice(0, 20)}"). Use o formato MLB1051.`, 'temporario', 'categoria_invalida');
    }
    const espera = fimDaUltimaChamadaHub ? fimDaUltimaChamadaHub + PAUSA_ENTRE_PAGINAS_MS - agora() : 0;
    if (espera > 0) await pausa(espera);
    const corpo = JSON.stringify({
      search: palavra,
      sort: 'relevance',
      // Verificado ao vivo em 22/10: category + best_seller = mais vendidos da categoria (mãe ou sub); category + palavra = a palavra dentro da categoria.
      filters: [...(categoria ? [{ id: 'category', value: categoria }] : []), ...(palavra ? [] : [{ id: 'best_seller', value: true }])],
      offset: (pagina - 1) * ITENS_POR_PAGINA_HUB,
    });
    try {
      const r = await http(() => ({ url: URL_HUB_BUSCA, init: { method: 'POST', headers: cabecalhosHub(c), body: corpo, redirect: 'manual' } }), 1);
      return normalizarRespostaHub(jsonDaSessao(r.status, r.json), aoDescartar);
    } finally {
      fimDaUltimaChamadaHub = agora();
    }
  }

  const falhaDoTeste = (e: unknown, prefixo = ''): ResultadoTeste => {
    if (e instanceof ErroMarketplace) return { ok: false, tipo: e.tipo, mensagem: prefixo + e.mensagem, ...(e.codigo ? { codigo: e.codigo } : {}) };
    return { ok: false, tipo: 'temporario', mensagem: 'Erro inesperado ao falar com o Mercado Livre. Tente de novo.' };
  };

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
      if (cookie.length < 20) {
        return { ok: false, erro: 'Cookie inválido: cole o valor inteiro do cabeçalho "Cookie" (texto longo) copiado do DevTools.' };
      }
      if (!/^[\x21-\x7E]{8,512}$/.test(csrf_token)) {
        return { ok: false, erro: 'X-Csrf-Token inválido: copie o valor do cabeçalho "X-Csrf-Token" (não é o cookie _csrf).' };
      }
      return { ok: true, credencial: { cookie, csrf_token } };
    },

    async testCredentials(c): Promise<ResultadoTeste> {
      try {
        await testarSessao(c);
      } catch (e) {
        return falhaDoTeste(e);
      }
      try {
        const achou = await paginaDoHub(c, PALAVRA_DE_TESTE, 1);
        if (!achou.length) {
          return { ok: false, tipo: 'temporario', mensagem: `A sessão está válida, mas a busca de teste ("${PALAVRA_DE_TESTE}") não trouxe nenhum produto do Mercado Livre. Tente de novo em alguns minutos.` };
        }
        return { ok: true, mensagem: 'Sessão do Mercado Livre confirmada (busca de ofertas e link de afiliado).' };
      } catch (e) {
        // Sessão vencida no hub mantém a mensagem de renovar; qualquer outra falha diz claramente que foi a BUSCA.
        return falhaDoTeste(e, ehSessaoExpirada(e) ? '' : 'A sessão está válida, mas a busca de ofertas do Mercado Livre falhou: ');
      }
    },

    async search(c, busca: Busca) {
      // Palavra vazia = modo geral = mais vendidos (da categoria, se vier). O tamanho da página é fixo (18): `busca.limite` não muda a chamada.
      return paginaDoHub(c, busca.keyword.trim(), Math.max(1, Math.floor(busca.pagina ?? 1)), busca.categoria, busca.aoDescartar);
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
