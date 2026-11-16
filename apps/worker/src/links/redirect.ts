// Redirecionador público: GET https://<LINKS_HOST>/<slug> → 302 para o destino, registrando o clique.
// Só roda quando o Host da requisição é o LINKS_HOST (ver app.ts). Qualquer outra rota nesse host → 404.
// O clique é gravado em segundo plano: se falhar, só vai para o log, e o redirect sai igual.
// O IP do visitante é usado SÓ para o limite de taxa, em memória; nunca é gravado nem logado (LGPD).

import { escolherDestino, montarClique, renderizarPaginaPonte, type TipoClique, validarDestino, validarSlug } from '@intelligentflow/core';
import { Hono } from 'hono';
import type { Db } from '../db';
import { gravarClique, linkPorSlug } from '../dbLinks';
import { paginaDaConta } from '../dbPaginas';
import { log } from '../log';

export interface DepsRedirect {
  db: Db;
  agora: () => number;
  aleatorio: () => number;
  segundoPlano: (p: Promise<unknown>) => void;
  /** Host público (LINKS_HOST), para o og:url da página ponte. */
  host?: string;
  /** Cliques por IP por minuto (padrão 60). */
  limitePorMinuto?: number;
}

export const LIMITE_CLIQUES_POR_MINUTO = 60;

/** Janela fixa de 1 minuto por IP, em memória. Limpa as entradas vencidas quando cresce demais. */
export class LimiteTaxa {
  private janelas = new Map<string, { inicio: number; n: number }>();
  constructor(
    private readonly max: number,
    private readonly janelaMs = 60_000,
  ) {}
  permitir(chave: string, agora: number): boolean {
    if (this.janelas.size > 10_000) for (const [k, j] of this.janelas) if (agora - j.inicio >= this.janelaMs) this.janelas.delete(k);
    const j = this.janelas.get(chave);
    if (!j || agora - j.inicio >= this.janelaMs) {
      this.janelas.set(chave, { inicio: agora, n: 1 });
      return true;
    }
    j.n++;
    return j.n <= this.max;
  }
}

const CABECALHOS = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer-when-downgrade', 'x-content-type-options': 'nosniff' };

// Página ponte: só o que ela precisa (pixel/GA, imagem https, estilo e script inline). Nada de iframe nem formulário.
const CSP_PAGINA =
  "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline' https://connect.facebook.net https://www.googletagmanager.com; connect-src https://www.facebook.com https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

const PAGINA_404 = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Link não encontrado</title><style>body{font-family:system-ui,sans-serif;background:#0b1220;color:#e5e7eb;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;text-align:center;padding:1rem}h1{font-size:1.25rem;margin:0 0 .5rem}p{margin:0;color:#9ca3af}</style></head><body><main><h1>Link não encontrado</h1><p>Este endereço não existe ou foi removido.</p></main></body></html>`;

const naoEncontrado = () => new Response(PAGINA_404, { status: 404, headers: { ...CABECALHOS, 'content-type': 'text/html; charset=utf-8' } });

/** IP só para o limite de taxa: o Nginx Proxy Manager manda X-Real-IP; sem ele, o último item do X-Forwarded-For (o que o proxy anexou). */
export function ipDoCliente(h: (n: string) => string | undefined): string {
  const real = h('x-real-ip')?.trim();
  if (real) return real;
  const xff = h('x-forwarded-for')?.split(',').map((s) => s.trim()).filter(Boolean);
  return xff?.at(-1) ?? 'desconhecido';
}

export function rotasRedirect(deps: DepsRedirect): Hono {
  const app = new Hono();
  const limite = new LimiteTaxa(deps.limitePorMinuto ?? LIMITE_CLIQUES_POR_MINUTO);

  const limitado = (c: { req: { header: (n: string) => string | undefined } }) => !limite.permitir(ipDoCliente((n) => c.req.header(n)), deps.agora());
  const muitas = () => new Response('Muitas requisições. Tente de novo em instantes.', { status: 429, headers: { ...CABECALHOS, 'content-type': 'text/plain; charset=utf-8', 'retry-after': '60' } });

  /** Link + destino já conferido na allowlist (dado antigo ou gravado fora do worker não vira redirect aberto). */
  async function resolver(slugBruto: string, aleatorio: number) {
    const s = validarSlug(slugBruto);
    if (!s.ok) return null;
    const link = await linkPorSlug(deps.db, s.valor);
    if (!link) return null;
    const destinos = Array.isArray(link.targets) ? (link.targets as unknown[]) : [];
    const escolhido = escolherDestino(destinos, link.rotation, aleatorio);
    const destino = escolhido ? validarDestino(escolhido) : null;
    if (!destino?.ok) return null;
    return { slug: s.valor, link, url: destino.valor.url };
  }

  /** Grava o clique em segundo plano (falha só vai para o log). HEAD não é clique: só confere o link. */
  function registrar(c: { req: { method: string; url: string; header: (n: string) => string | undefined } }, link: { id: string; utm: unknown }, tipo: TipoClique): void {
    if (c.req.method !== 'GET') return;
    const clique = montarClique({ tipo, query: new URL(c.req.url).searchParams, utmPadrao: link.utm, referrer: c.req.header('referer'), userAgent: c.req.header('user-agent') });
    deps.segundoPlano(
      gravarClique(deps.db, link.id, clique, new Date(deps.agora()).toISOString()).catch((e) =>
        log.erro(`[links] clique não gravado (link ${link.id}, ${tipo}): ${(e as Error)?.name ?? 'Error'}: ${(e as Error)?.message ?? String(e)}`),
      ),
    );
  }

  app.get('/:slug', async (c) => {
    if (limitado(c)) return muitas();
    const r = await resolver(c.req.param('slug'), deps.aleatorio());
    if (!r) return naoEncontrado();
    const { link } = r;

    registrar(c, link, 'visita');

    // Página ponte: só se for DA MESMA CONTA do link. Apagada, de outra conta ou com falha de leitura → redirect direto.
    if (link.bridge_page_id) {
      try {
        const pagina = await paginaDaConta(deps.db, link.account_id, link.bridge_page_id);
        if (pagina) {
          const html = renderizarPaginaPonte(pagina, { urlBotao: `/${r.slug}/entrar`, urlDaPagina: deps.host ? `https://${deps.host}/${r.slug}` : null });
          return new Response(html, {
            status: 200,
            headers: { ...CABECALHOS, 'referrer-policy': 'strict-origin-when-cross-origin', 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP_PAGINA },
          });
        }
      } catch (e) {
        log.erro(`[links] página ponte não lida (link ${link.id}): ${(e as Error)?.name ?? 'Error'}: ${(e as Error)?.message ?? String(e)}`);
      }
    }
    return new Response(null, { status: 302, headers: { ...CABECALHOS, location: r.url } });
  });

  // Botão da página ponte: escolhe o destino (mesma rotação e allowlist) e redireciona. Grava o clique como 'botao',
  // separado da visita (migration 0022). Link sem página não tem botão: /entrar aberto na mão redireciona sem gravar.
  app.get('/:slug/entrar', async (c) => {
    if (limitado(c)) return muitas();
    const r = await resolver(c.req.param('slug'), deps.aleatorio());
    if (!r) return naoEncontrado();
    if (r.link.bridge_page_id) registrar(c, r.link, 'botao');
    return new Response(null, { status: 302, headers: { ...CABECALHOS, location: r.url } });
  });

  app.all('*', () => naoEncontrado());
  return app;
}
