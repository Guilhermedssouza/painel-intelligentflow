// Mercado Livre falso, no nível HTTP, com as respostas SINTÉTICAS montadas a partir do que foi capturado ao vivo em
// 20/10/2026 (tags, createLink e hub/search); valores fictícios. O sandbox não alcança o ML: nada foi chamado ao vivo.
// Confere o que o adaptador manda: cookie + X-Csrf-Token (sem Authorization) no tags/createLink; só o cookie, SEM
// X-Csrf-Token, no hub/search.

import { readFileSync } from 'node:fs';
import { criarAdaptadorMercadoLivre } from '../src/marketplaces/mercadolivre';
import type { Adaptadores } from '../src/marketplaces/registro';

const arquivo = (nome: string) => readFileSync(new URL(`./fixtures/${nome}`, import.meta.url), 'utf8');
const json = (nome: string, status = 200) => new Response(arquivo(nome), { status, headers: { 'content-type': 'application/json' } });

export const ML_CERTA = {
  // Cookie real passa de 3 KB: o teste de rota prova que cabe no bodyLimit de 64 KB do worker.
  cookie: '_d2id=abc123; ssid=ghijkl; ' + 'x'.repeat(3500),
  csrf_token: 'csrf-ficticio-0123456789',
};
export const SHORT_URL = 'https://meli.la/AbC1xYz';
export const TAG_FICTICIA = 'afiliado-ficticio';

export type EstadoSessao = 'valida' | 'html_de_login' | 'http_401' | 'http_403' | 'http_404' | 'redirecionamento';

export function mlFalso() {
  const estado = {
    sessao: 'valida' as EstadoSessao,
    appValido: true,
    /** Falha só na N-ésima chamada de link em diante (1 = todas). 0 = nunca. */
    sessaoCaiNoLink: 0,
    semShortUrl: new Set<string>(),
    /** Resposta de `tags`: troca por { tags: [] } para a conta sem tag. */
    tagsVazias: false,
    /** Status do hub/search (200 = normal). */
    buscaStatus: 200,
    /** Páginas seguintes (offset > 0) vêm cheias, com ids novos; por padrão vêm vazias. */
    paginasCheias: false,
    /** Resposta do hub sem `polycard_client_model` (formato inesperado). */
    hubSemCards: false,
    /** Hub 200 com a lista de cards vazia. */
    hubVazio: false,
  };
  const chamadas: { url: string; metodo: string; headers: Record<string, string>; corpo?: string }[] = [];
  let links = 0;
  let tagsPedidas = 0;
  let hubChamadas = 0;

  const respostaSessao = (): Response | null => {
    if (estado.sessao === 'html_de_login') return new Response(arquivo('mercadolivre-login.sintetica.html'), { status: 200, headers: { 'content-type': 'text/html' } });
    if (estado.sessao === 'http_401') return new Response('unauthorized', { status: 401 });
    if (estado.sessao === 'http_403') return new Response('forbidden', { status: 403 });
    if (estado.sessao === 'http_404') return Response.json({ status: 404, message: 'Not Found' }, { status: 404 });
    if (estado.sessao === 'redirecionamento') return new Response(null, { status: 302, headers: { location: 'https://www.mercadolivre.com.br/jms/mlb/lgz/login' } });
    return null;
  };

  const fetchFn: typeof fetch = async (entrada, init) => {
    const url = String(entrada);
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    chamadas.push({ url, metodo: String(init?.method ?? 'GET'), headers, corpo: typeof init?.body === 'string' ? init.body : undefined });

    if (url.startsWith('https://www.mercadolivre.com.br/affiliate-program/api/hub/search?is_affiliate=true&device=desktop')) {
      hubChamadas++;
      if (init?.method !== 'POST') throw new Error('hub/search é POST');
      if (headers['x-csrf-token'] !== undefined) throw new Error('a busca NÃO envia X-Csrf-Token');
      if (headers.authorization) throw new Error('o hub não usa Authorization');
      if (init?.redirect !== 'manual') throw new Error('a chamada com sessão precisa de redirect: manual para enxergar o login');
      if (headers.cookie !== ML_CERTA.cookie) return new Response('unauthorized', { status: 401 });
      const esperados: Record<string, string> = {
        'content-type': 'application/json',
        accept: 'application/json',
        'accept-language': 'pt-BR,pt;q=0.9',
        origin: 'https://www.mercadolivre.com.br',
        referer: 'https://www.mercadolivre.com.br/afiliados/hub',
      };
      for (const [k, v] of Object.entries(esperados)) if (headers[k] !== v) throw new Error(`cabeçalho ${k} diferente do testado em 20/10: ${headers[k]}`);
      if (!/Chrome\/141/.test(headers['user-agent'] ?? '')) throw new Error('User-Agent precisa ser o Chrome 141');
      const corpo = JSON.parse(String(init?.body)) as { search?: string; sort?: string; filters?: { id: string; value: unknown }[]; offset?: number };
      if (typeof corpo.search !== 'string' || corpo.sort !== 'relevance' || !Array.isArray(corpo.filters) || typeof corpo.offset !== 'number') return Response.json({ error: 'bad_request' }, { status: 400 });
      const geral = corpo.search === '';
      // Verificado ao vivo em 22/10: `category` (código MLB…) combina com `best_seller` (palavra vazia) e com palavra; sem categoria nem palavra, só best_seller.
      const categorias = corpo.filters.filter((x) => x.id === 'category');
      const outros = corpo.filters.filter((x) => x.id !== 'category');
      const categoriaOk = categorias.length === 0 || (categorias.length === 1 && /^MLB\d+$/.test(String(categorias[0]!.value)));
      if (!categoriaOk || JSON.stringify(outros) !== JSON.stringify(geral ? [{ id: 'best_seller', value: true }] : [])) return Response.json({ error: 'bad_request' }, { status: 400 });
      if (estado.buscaStatus !== 200) return Response.json({ message: 'x' }, { status: estado.buscaStatus });
      const falha = respostaSessao();
      if (falha) return falha;
      if (estado.hubSemCards) return Response.json({ outra: 'coisa' });
      if (estado.hubVazio) return Response.json({ polycard_client_model: { polycards: [] } });
      const base = JSON.parse(arquivo('mercadolivre-hub.sintetica.json')) as { polycard_client_model: { polycards: { metadata: { id: string } }[] } };
      if (corpo.offset > 0) {
        if (!estado.paginasCheias) return Response.json({ polycard_client_model: { polycards: [] } });
        for (const card of base.polycard_client_model.polycards) card.metadata.id = `${card.metadata.id}P${corpo.offset}`;
      }
      return Response.json(base);
    }
    if (url.startsWith('https://www.mercadolivre.com.br/affiliate-program/')) {
      // Autentica com cookie + X-Csrf-Token; Authorization não existe nessas chamadas.
      if (headers.authorization) throw new Error('as chamadas internas não usam Authorization');
      if (headers.cookie !== ML_CERTA.cookie || headers['x-csrf-token'] !== ML_CERTA.csrf_token) return new Response('unauthorized', { status: 401 });
      if (init?.redirect !== 'manual') throw new Error('a chamada com sessão precisa de redirect: manual para enxergar o login');
      if (url.endsWith('/v2/stripe/user/tags')) {
        tagsPedidas++;
        if (init?.method && init.method !== 'GET') throw new Error('tags é GET');
        return respostaSessao() ?? (estado.tagsVazias ? Response.json({ tags: [] }) : json('mercadolivre-tags.sintetica.json'));
      }
      if (url.endsWith('/v2/affiliates/createLink')) {
        links++;
        if (init?.method !== 'POST') throw new Error('createLink é POST');
        if (estado.sessaoCaiNoLink && links >= estado.sessaoCaiNoLink) return new Response('unauthorized', { status: 401 });
        const falha = respostaSessao();
        if (falha) return falha;
        const corpo = JSON.parse(String(init?.body)) as { urls?: string[]; tag?: string };
        // Corpo real: lista `urls` + `tag`. Qualquer outro formato o site recusa (400), como o `url` singular.
        if (!Array.isArray(corpo.urls) || corpo.urls.length !== 1 || typeof corpo.tag !== 'string') return Response.json({ code: 400, error: 'invalid_characters_in_input' }, { status: 400 });
        if (corpo.tag !== TAG_FICTICIA || corpo.urls[0]!.includes('?') || corpo.urls[0]!.includes('#')) return Response.json({ code: 400, error: 'invalid_characters_in_input' }, { status: 400 });
        const alvo = corpo.urls[0]!;
        const base = JSON.parse(arquivo('mercadolivre-gerar-link.sintetica.json')) as { urls: Record<string, unknown>[] } & Record<string, unknown>;
        if ([...estado.semShortUrl].some((p) => alvo.includes(p))) return Response.json({ status: 200, urls: [], total_items: 1, total_success: 0, total_error: 1 });
        return Response.json({ ...base, urls: [{ ...base.urls[0], origin_url: alvo.replace(/^https:\/\//, ''), short_url: `https://meli.la/${links}${String(base.urls[0]!.id)}` }] });
      }
    }
    throw new Error(`URL inesperada: ${url}`);
  };

  const adaptadores: Adaptadores = { mercadolivre: criarAdaptadorMercadoLivre({ fetchFn, pausa: async () => undefined }) };
  return { fetchFn, adaptadores, estado, chamadas, hubChamadas: () => hubChamadas, linksPedidos: () => links, tagsPedidas: () => tagsPedidas };
}
