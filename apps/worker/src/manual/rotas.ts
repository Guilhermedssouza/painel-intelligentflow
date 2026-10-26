// Disparo manual por URL (tela Disparar e extensão do Chrome). A conta vem SEMPRE do JWT.
// - AliExpress e Shopee: pelo endereço (as lojas com `buscarPorId`).
// - Mercado Livre: SÓ pela extensão, que manda os dados lidos da página (`pagina`): a VPS não abre página de produto do ML
//   (captcha) e o hub não tem o preço da página. O worker revalida com `ofertaDaPaginaMl` e gera o link de afiliado (createLink).
//
// POST /manual/lookup  { url, pagina? }  → produto da loja (endereço COMPLETO da página; link curto não é resolvido)
// POST /manual/queue   { url, pagina?, origem?: 'disparo_manual' | 'extensao', itens: [{ group_id, item_id? }], coupon?, texto?, enviar_agora? }
//        → um item da fila por grupo (source 'disparo_manual'); com enviar_agora, envia em segundo plano pelo MESMO
//          caminho do "Enviar agora" (reivindicarItem + processarEnvio). Nada de caminho de envio novo.
//
// AliExpress/Shopee: o servidor refaz a busca do produto ao enfileirar: preço, título, imagem e link NUNCA vêm do navegador.
// Mercado Livre (extensão): título, foto e preço vêm da página aberta no navegador do dono (é o preço que o link abre); o
// link de afiliado é sempre gerado aqui. Quem forjar a leitura só engana os próprios grupos.
// Os filtros do grupo (desconto, nota…) não se aplicam: quem cola a URL escolheu o produto. O dedupe por destino
// do envio continua valendo (destino que já recebeu o produto nos últimos dias é pulado).

import { descontoDaOferta, identificarProduto, identificarProdutoMl, linkCurtoOk, marketplaceInfo, MSG_URL_NAO_SUPORTADA, ofertaDaPaginaMl, separarVariantes, type Marketplace, type Offer, type PaginaMl } from '@intelligentflow/core';
import { Hono } from 'hono';
import { contaDaRequisicao, type ComConta } from '../conta';
import { haEnvioEmAndamento, finalizarItem, inserirItens, reivindicarItem, type NovoItemFila } from '../dbFila';
import { destinosDoGrupo, grupoDaConta } from '../dbGrupos';
import { processarEnvio } from '../envio/enviarItem';
import { log } from '../log';
import { ehLinkCurtoResolvivel, resolverLinkCurto } from './linkCurto';
import { lojaPronta } from '../marketplaces/lojaPronta';
import { TIMEOUT_CHAMADA_RODADA_MS } from '../marketplaces/comTimeout';
import type { Adaptadores } from '../marketplaces/registro';
import { ErroMarketplace } from '../marketplaces/tipos';
import { LimiteTeste } from '../telegram/teste';
import { ehUuid } from '../uuid';
import type { DepsFila, EnvioPorConta } from '../fila/rotas';

export interface DepsManual extends DepsFila {
  adaptadores: Adaptadores;
  /** A MESMA instância das rotas da fila: um envio manual por vez por conta. */
  envios: EnvioPorConta;
  limiteLookup?: LimiteTeste;
  /** Rede do link curto (o teste troca por uma falsa). */
  fetchFn?: typeof fetch;
  /** Prazo total para resolver o link curto (padrão 5 s). */
  prazoLinkCurtoMs?: number;
}

const MAX_TEXTO = 6000;
const MAX_CUPOM = 60;
const MAX_GRUPOS = 10;

class ErroManual extends Error {
  constructor(
    readonly erro: string,
    readonly status: 400 | 404 | 409 | 502,
  ) {
    super(erro);
  }
}

/** Oferta da loja → linha da fila (a mesma forma que a busca manual grava). */
export function novoItemDeOferta(o: Offer, link: string, rotulo = 'disparo manual'): NovoItemFila {
  const { desconto, origem } = descontoDaOferta(o);
  return {
    marketplace: o.marketplace,
    external_id: o.externalId,
    title: o.title,
    url: o.url,
    affiliate_url: link,
    image_url: o.imageUrl || null,
    price_cents: o.price,
    original_price_cents: o.originalPrice ?? null,
    discount_pct: desconto ?? null,
    discount_source: origem ?? null,
    coupon: o.coupon ?? null,
    price_condition: o.priceCondition ?? null,
    conditional_price_cents: o.conditionalPrice ?? null,
    ml_catalog: o.mlCatalog ?? false,
    installments: o.installments ?? null,
    unit_price: o.unitPrice ?? null,
    rating: o.rating ?? null,
    reviews: o.reviews ?? null,
    sales: o.sales ?? null,
    origin: rotulo,
  };
}

const MSG_LINK_CURTO_TEMPO = 'Não consegui abrir o link curto a tempo. Cole o endereço completo da página do produto.';

/**
 * Link curto de Shopee/AliExpress → endereço final do produto (segue no máximo 2 redirecionamentos, só nesses hosts).
 * Qualquer outro endereço volta como veio (quem chama passa por `identificarProduto`). Falha → "Ainda não suportado".
 */
export async function resolverEntrada(deps: Pick<DepsManual, 'fetchFn' | 'prazoLinkCurtoMs'>, url: unknown): Promise<string> {
  const bruto = typeof url === 'string' ? url : '';
  if (!ehLinkCurtoResolvivel(bruto)) return bruto;
  const r = await resolverLinkCurto(bruto, { fetchFn: deps.fetchFn, prazoMs: deps.prazoLinkCurtoMs });
  if (r.ok) return r.url;
  throw new ErroManual(r.motivo === 'timeout' || r.motivo === 'rede' ? MSG_LINK_CURTO_TEMPO : MSG_URL_NAO_SUPORTADA, r.motivo === 'timeout' || r.motivo === 'rede' ? 502 : 400);
}

/** Origem do pedido: a tela Disparar ou a extensão do Chrome (vira `queue_items.source`). */
export type OrigemManual = 'disparo_manual' | 'extensao';

/** Loja e id do pedido: ML vem da extensão (com `pagina`); o resto, do endereço. Sem rede. */
export function alvoDoPedido(url: string, pagina: unknown): { ok: true; marketplace: Marketplace; externalId: string } | { ok: false; erro: string } {
  if (pagina !== undefined && pagina !== null) {
    const ml = identificarProdutoMl(url);
    return ml.ok ? { ok: true, marketplace: 'mercadolivre', externalId: ml.externalId } : ml;
  }
  const id = identificarProduto(url);
  if (!id.ok && identificarProdutoMl(url).ok) return { ok: false, erro: 'Para o Mercado Livre, use a extensão do Chrome na página do produto (o preço vem da página).' };
  return id;
}

/** Produto do ML lido da página pela extensão → oferta revalidada + link de afiliado gerado aqui (createLink). */
async function produtoDaPaginaMl(
  deps: Pick<DepsManual, 'db' | 'chave' | 'adaptadores'>,
  contaId: string,
  url: string,
  pagina: unknown,
  origem: string,
): Promise<{ marketplace: Marketplace; item: NovoItemFila }> {
  const lida = ofertaDaPaginaMl((pagina && typeof pagina === 'object' ? pagina : {}) as PaginaMl);
  if (!lida.ok) throw new ErroManual(lida.erro, 400);
  const pedido = identificarProdutoMl(url);
  if (!pedido.ok || pedido.externalId !== lida.oferta.externalId) throw new ErroManual('A página lida não é a do produto pedido. Recarregue a página e tente de novo.', 400);
  const loja = await lojaPronta(deps.db, deps.chave, deps.adaptadores, contaId, 'mercadolivre', TIMEOUT_CHAMADA_RODADA_MS);
  if (!loja) throw new ErroManual('Conecte o Mercado Livre em Marketplaces antes de usar a extensão.', 400);
  try {
    const link = await loja.adaptador.affiliateLink(loja.credencial, lida.oferta);
    if (!linkCurtoOk(link)) throw new ErroManual('O Mercado Livre não devolveu um link de afiliado curto para esse produto.', 502);
    return { marketplace: 'mercadolivre', item: novoItemDeOferta(lida.oferta, link, origem) };
  } catch (e) {
    if (e instanceof ErroManual) throw e;
    if (e instanceof ErroMarketplace) throw new ErroManual(e.mensagem, e.tipo === 'credencial' ? 400 : 502);
    throw e;
  }
}

/** URL → produto da loja (rebusca por id) + link de afiliado curto. Erros viram ErroManual em português. */
export async function produtoDaUrl(
  deps: Pick<DepsManual, 'db' | 'chave' | 'adaptadores' | 'fetchFn' | 'prazoLinkCurtoMs'>,
  contaId: string,
  url: unknown,
  pagina?: unknown,
  origem: OrigemManual = 'disparo_manual',
): Promise<{ marketplace: Marketplace; item: NovoItemFila }> {
  const rotuloOrigem = origem === 'extensao' ? 'extensão' : 'disparo manual';
  if (pagina !== undefined && pagina !== null) return produtoDaPaginaMl(deps, contaId, typeof url === 'string' ? url : '', pagina, rotuloOrigem);
  const id = alvoDoPedido(await resolverEntrada(deps, url), undefined);
  if (!id.ok) throw new ErroManual(id.erro, 400);
  const nome = marketplaceInfo(id.marketplace).nome;
  const loja = await lojaPronta(deps.db, deps.chave, deps.adaptadores, contaId, id.marketplace, TIMEOUT_CHAMADA_RODADA_MS);
  if (!loja) throw new ErroManual(`Conecte a ${nome} em Marketplaces antes de usar o Disparo manual.`, 400);
  const adaptador = loja.adaptador;
  if (!adaptador.buscarPorId) throw new ErroManual(MSG_URL_NAO_SUPORTADA, 400);

  try {
    const oferta = await adaptador.buscarPorId(loja.credencial, id.externalId);
    if (!oferta) throw new ErroManual(`A ${nome} não devolveu esse produto (indisponível ou endereço errado).`, 404);
    let link: string | undefined;
    if (adaptador.linksCurtos) link = (await adaptador.linksCurtos(loja.credencial, [oferta])).links.get(oferta.externalId);
    link ??= oferta.affiliateUrl;
    if (!link) link = await adaptador.affiliateLink(loja.credencial, oferta);
    if (!linkCurtoOk(link)) throw new ErroManual(`A ${nome} não devolveu um link de afiliado curto para esse produto.`, 502);
    return { marketplace: id.marketplace, item: novoItemDeOferta(oferta, link, rotuloOrigem) };
  } catch (e) {
    if (e instanceof ErroManual) throw e;
    if (e instanceof ErroMarketplace) throw new ErroManual(e.mensagem, e.tipo === 'credencial' ? 400 : 502);
    throw e;
  }
}

export function rotasManual(deps: DepsManual): Hono<ComConta> {
  const app = new Hono<ComConta>();
  const limite = deps.limiteLookup ?? new LimiteTeste(3_000);
  const iso = () => new Date(deps.agora()).toISOString();

  app.post('/manual/lookup', async (c) => {
    const contaId = contaDaRequisicao(c);
    const b = ((await c.req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
    const espera = limite.tentar(contaId, deps.agora());
    if (espera > 0) return c.json({ ok: false, erro: `Aguarde ${Math.ceil(espera / 1000)} s para buscar de novo.` }, 429);
    try {
      const { item } = await produtoDaUrl(deps, contaId, b.url, b.pagina, b.origem === 'extensao' ? 'extensao' : 'disparo_manual');
      return c.json({ ok: true, item });
    } catch (e) {
      if (e instanceof ErroManual) return c.json({ ok: false, erro: e.erro }, e.status);
      throw e;
    }
  });

  app.post('/manual/queue', async (c) => {
    const contaId = contaDaRequisicao(c);
    const b = ((await c.req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;

    const pedidos = Array.isArray(b.itens) ? (b.itens as Record<string, unknown>[]) : [];
    if (!pedidos.length || pedidos.length > MAX_GRUPOS) return c.json({ ok: false, erro: `Escolha de 1 a ${MAX_GRUPOS} grupos.` }, 400);
    const grupoIds = pedidos.map((p) => p?.group_id);
    if (grupoIds.some((g) => typeof g !== 'string' || !ehUuid(g)) || new Set(grupoIds).size !== grupoIds.length) {
      return c.json({ ok: false, erro: 'Grupos inválidos: escolha cada grupo uma vez só.' }, 400);
    }
    const idsDeItem = pedidos.map((p) => p?.item_id);
    if (idsDeItem.some((i) => i !== undefined && i !== null && (typeof i !== 'string' || !ehUuid(i)))) return c.json({ ok: false, erro: 'Identificador de item inválido.' }, 400);

    let cupom: string | null = null;
    if (b.coupon !== undefined && b.coupon !== null) {
      if (typeof b.coupon !== 'string') return c.json({ ok: false, erro: 'Cupom inválido.' }, 400);
      cupom = b.coupon.trim().replace(/\s+/g, ' ') || null;
      if (cupom && cupom.length > MAX_CUPOM) return c.json({ ok: false, erro: `O cupom é grande demais (máximo ${MAX_CUPOM} caracteres).` }, 400);
    }
    let texto: string | null = null;
    if (b.texto !== undefined && b.texto !== null) {
      if (typeof b.texto !== 'string') return c.json({ ok: false, erro: 'Texto inválido.' }, 400);
      const t = b.texto.replace(/\r\n?/g, '\n');
      if (t.trim()) {
        if (t.length > MAX_TEXTO) return c.json({ ok: false, erro: `O texto é grande demais (máximo ${MAX_TEXTO} caracteres).` }, 400);
        if (separarVariantes(t).length === 0) return c.json({ ok: false, erro: 'O texto não pode ficar vazio.' }, 400);
        texto = t;
      }
    }
    const enviarAgora = b.enviar_agora === true;
    if (b.origem !== undefined && b.origem !== 'disparo_manual' && b.origem !== 'extensao') return c.json({ ok: false, erro: 'Origem inválida.' }, 400);
    const origem: OrigemManual = b.origem === 'extensao' ? 'extensao' : 'disparo_manual';

    // Todos os grupos precisam existir, ter a loja do produto (vem do endereço, sem rede) e ter destino ANTES de gastar uma chamada à loja.
    // O link curto é resolvido uma vez aqui; `produtoDaUrl` recebe o endereço final (que já não é link curto, então não abre a rede de novo).
    let urlFinal: string;
    try {
      urlFinal = await resolverEntrada(deps, b.url);
    } catch (e) {
      if (e instanceof ErroManual) return c.json({ ok: false, erro: e.erro }, e.status);
      throw e;
    }
    const alvo = alvoDoPedido(urlFinal, b.pagina);
    if (!alvo.ok) return c.json({ ok: false, erro: alvo.erro }, 400);
    const grupos = [];
    for (const gid of grupoIds as string[]) {
      const g = await grupoDaConta(deps.db, contaId, gid).catch(() => null);
      if (!g) return c.json({ ok: false, erro: 'Grupo não encontrado.' }, 404);
      if (!g.marketplaces.includes(alvo.marketplace)) return c.json({ ok: false, erro: `O grupo "${g.name}" não inclui ${marketplaceInfo(alvo.marketplace).nome}. Escolha só grupos dessa loja.` }, 400);
      if ((await destinosDoGrupo(deps.db, contaId, g.id)).length === 0) return c.json({ ok: false, erro: `O grupo "${g.name}" não tem destinos. Edite o grupo e escolha onde postar.` }, 400);
      grupos.push(g);
    }

    // Um envio manual por vez por conta (mesma regra do "Enviar agora").
    let reservou = false;
    if (enviarAgora) {
      if (!deps.envios.reservar(contaId)) return c.json({ ok: false, erro: 'Já há um envio em andamento. Espere terminar para enviar outro.' }, 409);
      reservou = true;
    }
    let seguiu = false;
    try {
      if (enviarAgora && (await haEnvioEmAndamento(deps.db, contaId))) return c.json({ ok: false, erro: 'Já há um envio em andamento. Espere terminar para enviar outro.' }, 409);

      const { item } = await produtoDaUrl(deps, contaId, urlFinal, b.pagina, origem);
      const criados = [];
      for (const [i, g] of grupos.entries()) {
        const [linha] = await inserirItens(
          deps.db,
          contaId,
          g.id,
          [{ ...item, ...(cupom ? { coupon: cupom } : {}), custom_text: texto, ...(typeof idsDeItem[i] === 'string' ? { id: idsDeItem[i] as string } : {}) }],
          iso(),
          origem,
        );
        criados.push({ linha: linha!, grupo: g });
      }

      if (enviarAgora) {
        seguiu = true;
        deps.segundoPlano(
          (async () => {
            try {
              for (const { linha, grupo } of criados) {
                try {
                  if (!(await reivindicarItem(deps.db, contaId, linha.id, iso()))) continue;
                  await processarEnvio(deps, contaId, linha, grupo);
                } catch (e) {
                  log.erro(`[envio] falha inesperada (disparo manual): conta=${contaId} item=${linha.id}: ${(e as Error).name}: ${(e as Error).message}`);
                  await finalizarItem(deps.db, contaId, linha.id, { status: 'falhou', erro: 'Erro inesperado no envio. Tente de novo.', agoraIso: iso() }).catch(() => undefined);
                }
              }
            } finally {
              deps.envios.liberar(contaId);
            }
          })(),
        );
      }
      return c.json({ ok: true, enviando: enviarAgora, itens: criados.map(({ linha, grupo }) => ({ id: linha.id, group_id: grupo.id })) }, enviarAgora ? 202 : 201);
    } catch (e) {
      if (e instanceof ErroManual) return c.json({ ok: false, erro: e.erro }, e.status);
      throw e;
    } finally {
      if (reservou && !seguiu) deps.envios.liberar(contaId);
    }
  });

  return app;
}
