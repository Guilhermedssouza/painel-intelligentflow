// Mercado Livre falso, no nível HTTP, com as respostas SINTÉTICAS montadas a partir do que foi capturado ao vivo em
// 16/10/2026 (link) e do formato público da API de busca (que NÃO foi chamada: o sandbox não alcança o ML).
// Confere o que o adaptador manda: cookie + X-Csrf-Token (sem Authorization) nas chamadas internas; Bearer na API.

import { readFileSync } from 'node:fs';
import { criarAdaptadorMercadoLivre } from '../src/marketplaces/mercadolivre';
import type { Adaptadores } from '../src/marketplaces/registro';

const arquivo = (nome: string) => readFileSync(new URL(`./fixtures/${nome}`, import.meta.url), 'utf8');
const json = (nome: string, status = 200) => new Response(arquivo(nome), { status, headers: { 'content-type': 'application/json' } });

export const ML_CERTA = {
  // Cookie real passa de 3 KB: o teste de rota prova que cabe no bodyLimit de 64 KB do worker.
  cookie: '_d2id=abc123; ssid=ghijkl; ' + 'x'.repeat(3500),
  csrf_token: 'csrf-ficticio-0123456789',
  client_id: '1837130730024759',
  client_secret: 'SEGREDOAPPFICTICIO0123456789ABCDEF',
};
export const TOKEN_ML = 'APP_USR-token-ficticio-1234567890';
export const SHORT_URL = 'https://meli.la/2p78ThS';

export type EstadoSessao = 'valida' | 'html_de_login' | 'http_403' | 'redirecionamento';

export function mlFalso() {
  const estado = {
    sessao: 'valida' as EstadoSessao,
    appValido: true,
    /** Falha só na N-ésima chamada de link em diante (1 = todas). 0 = nunca. */
    sessaoCaiNoLink: 0,
    semShortUrl: new Set<string>(),
    buscaStatus: 200,
  };
  const chamadas: { url: string; metodo: string; headers: Record<string, string>; corpo?: string }[] = [];
  let links = 0;
  let tokens = 0;

  const respostaSessao = (): Response | null => {
    if (estado.sessao === 'html_de_login') return new Response(arquivo('mercadolivre-login.sintetica.html'), { status: 200, headers: { 'content-type': 'text/html' } });
    if (estado.sessao === 'http_403') return new Response('forbidden', { status: 403 });
    if (estado.sessao === 'redirecionamento') return new Response(null, { status: 302, headers: { location: 'https://www.mercadolivre.com.br/jms/mlb/lgz/login' } });
    return null;
  };

  const fetchFn: typeof fetch = async (entrada, init) => {
    const url = String(entrada);
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    chamadas.push({ url, metodo: String(init?.method ?? 'GET'), headers, corpo: typeof init?.body === 'string' ? init.body : undefined });

    if (url.startsWith('https://www.mercadolivre.com.br/affiliate-program/')) {
      // Autentica com cookie + X-Csrf-Token; Authorization não existe nessas chamadas.
      if (headers.authorization) throw new Error('as chamadas internas não usam Authorization');
      if (headers.cookie !== ML_CERTA.cookie || headers['x-csrf-token'] !== ML_CERTA.csrf_token) return new Response('forbidden', { status: 403 });
      if (init?.redirect !== 'manual') throw new Error('a chamada com sessão precisa de redirect: manual para enxergar o login');
      if (url.includes('/affiliates/coupons')) return respostaSessao() ?? json('mercadolivre-cupons.sintetica.json');
      if (url.endsWith('/v2/stripe/user/links')) {
        links++;
        if (estado.sessaoCaiNoLink && links >= estado.sessaoCaiNoLink) return new Response('forbidden', { status: 403 });
        const falha = respostaSessao();
        if (falha) return falha;
        const alvo = (JSON.parse(String(init?.body)) as { url: string }).url;
        if ([...estado.semShortUrl].some((p) => alvo.includes(p))) return Response.json({ id: 'x', created: false });
        const base = JSON.parse(arquivo('mercadolivre-gerar-link.sintetica.json')) as Record<string, string>;
        return Response.json({ ...base, origin_url: alvo, short_url: `https://meli.la/${links}${base.id}` });
      }
    }
    if (url === 'https://api.mercadolibre.com/oauth/token') {
      tokens++;
      const f = new URLSearchParams(String(init?.body));
      if (f.get('grant_type') !== 'client_credentials' || f.get('client_id') !== ML_CERTA.client_id || f.get('client_secret') !== ML_CERTA.client_secret || !estado.appValido) {
        return Response.json({ error: 'invalid_client', message: 'client_id or client_secret invalid' }, { status: 401 });
      }
      return json('mercadolivre-token.sintetica.json');
    }
    if (url.startsWith('https://api.mercadolibre.com/sites/MLB/search')) {
      // Sem token a busca devolve 403 (confirmado em 16/10/2026).
      if (headers.authorization !== `Bearer ${TOKEN_ML}`) return Response.json({ message: 'forbidden', error: 'forbidden', status: 403 }, { status: 403 });
      if (estado.buscaStatus !== 200) return Response.json({ message: 'x' }, { status: estado.buscaStatus });
      return json('mercadolivre-busca.sintetica.json');
    }
    throw new Error(`URL inesperada: ${url}`);
  };

  const adaptadores: Adaptadores = { mercadolivre: criarAdaptadorMercadoLivre({ fetchFn, pausa: async () => undefined }) };
  return { fetchFn, adaptadores, estado, chamadas, tokensPedidos: () => tokens, linksPedidos: () => links };
}
