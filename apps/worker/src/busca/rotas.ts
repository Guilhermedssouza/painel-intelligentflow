// POST /search — busca manual (tela Produtos). A conta vem SEMPRE do JWT.
// { group_id, marketplace: 'todos' | <loja do grupo>, quantidade: 10 | 20 | 50, filtro_rapido?: sem|ate50|ate100|off30|off50 }
//
// Chama o(s) adaptador(es) com as palavras-chave do grupo → filtros do core (regras do grupo + filtro rápido) →
// dedupe contra a fila e os envios do mesmo grupo dentro de dedupe_days → link curto só para quem entra →
// grava em queue_items (source 'busca_manual', status 'pendente').
// A resposta diz quantos vieram da loja, quantos entraram e quantos foram descartados POR MOTIVO.

import { alvosMlDaColeta, CATEGORIAS_GERAIS_ALIEXPRESS, ehFiltroRapido, marketplaceInfo, totalDescartados, type IdFiltroRapido, type Marketplace } from '@intelligentflow/core';
import { Hono } from 'hono';
import { contaDaRequisicao, type ComConta } from '../conta';
import type { Db } from '../db';
import { anterioresDoGrupo, anterioresDosDestinos, inserirItens, type NovoItemFila } from '../dbFila';
import { destinosDoGrupo, grupoDaConta } from '../dbGrupos';
import { log } from '../log';
import { ehMarketplace, type Adaptadores } from '../marketplaces/registro';
import { lojaPronta } from '../marketplaces/lojaPronta';
import { marcarFalhaMl } from '../marketplaces/sessaoMl';
import { LimiteTeste } from '../telegram/teste';
import { executarBusca, type Aceita, type LojaDaBusca } from './pipeline';

export interface DepsBusca {
  db: Db;
  chave: Buffer;
  adaptadores: Adaptadores;
  agora: () => number;
  /** 1 busca a cada 10 s por conta (cada uma gasta chamadas de API da loja). */
  limiteBusca?: LimiteTeste;
}

const QUANTIDADES = [10, 20, 50];

export function itemDaBusca(a: Aceita): NovoItemFila {
  const o = a.oferta;
  return {
    marketplace: o.marketplace,
    external_id: o.externalId,
    title: o.title,
    url: o.url,
    affiliate_url: a.link,
    image_url: o.imageUrl || null,
    price_cents: o.price,
    original_price_cents: o.originalPrice ?? null,
    discount_pct: a.desconto ?? null,
    discount_source: a.origemDesconto ?? null,
    coupon: o.coupon ?? null,
    price_condition: o.priceCondition ?? null,
    conditional_price_cents: o.conditionalPrice ?? null,
    ml_catalog: o.mlCatalog ?? false,
    installments: o.installments ?? null,
    unit_price: o.unitPrice ?? null,
    rating: o.rating ?? null,
    reviews: o.reviews ?? null,
    sales: o.sales ?? null,
    origin: a.origem || null,
  };
}

export function rotasBusca(deps: DepsBusca): Hono<ComConta> {
  const app = new Hono<ComConta>();
  const limite = deps.limiteBusca ?? new LimiteTeste(10_000);
  const emAndamento = new Set<string>();

  app.post('/search', async (c) => {
    const contaId = contaDaRequisicao(c);
    const b = ((await c.req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;

    const quantidade = Number(b.quantidade ?? 10);
    if (!QUANTIDADES.includes(quantidade)) return c.json({ ok: false, erro: 'Quantidade inválida: use 10, 20 ou 50.' }, 400);
    const filtroRapido: IdFiltroRapido = b.filtro_rapido === undefined || b.filtro_rapido === null || b.filtro_rapido === '' ? 'sem' : (ehFiltroRapido(b.filtro_rapido) ? b.filtro_rapido : 'sem');
    if (b.filtro_rapido && !ehFiltroRapido(b.filtro_rapido)) return c.json({ ok: false, erro: 'Filtro rápido inválido.' }, 400);
    if (typeof b.group_id !== 'string') return c.json({ ok: false, erro: 'Escolha o grupo de destino.' }, 400);

    const grupo = await grupoDaConta(deps.db, contaId, b.group_id).catch(() => null);
    if (!grupo) return c.json({ ok: false, erro: 'Grupo não encontrado.' }, 404);

    // Lojas da busca: "todos" = as do grupo; uma loja = precisa ser do grupo.
    const pedida = typeof b.marketplace === 'string' && b.marketplace !== '' ? b.marketplace : 'todos';
    let alvo: Marketplace[];
    if (pedida === 'todos') alvo = grupo.marketplaces;
    else if (ehMarketplace(pedida) && grupo.marketplaces.includes(pedida)) alvo = [pedida];
    else return c.json({ ok: false, erro: 'Essa loja não faz parte do grupo.' }, 400);

    // Só lojas com adaptador e credencial que ainda abre.
    const lojas: LojaDaBusca[] = [];
    const semAcesso: string[] = [];
    for (const m of alvo) {
      const loja = await lojaPronta(deps.db, deps.chave, deps.adaptadores, contaId, m);
      if (loja) lojas.push(loja);
      else semAcesso.push(marketplaceInfo(m).nome);
    }
    if (!lojas.length) {
      return c.json({ ok: false, erro: `Nenhuma loja do grupo está pronta para buscar (${semAcesso.join(', ')}). Confira em Marketplaces.` }, 400);
    }

    if (emAndamento.has(contaId)) return c.json({ ok: false, erro: 'Já há uma busca em andamento. Espere terminar.' }, 409);
    const espera = limite.tentar(contaId, deps.agora());
    if (espera > 0) return c.json({ ok: false, erro: `Aguarde ${Math.ceil(espera / 1000)} s para buscar de novo.` }, 429);

    emAndamento.add(contaId);
    try {
      const agora = new Date(deps.agora());
      const desde = new Date(agora.getTime() - grupo.dedupe_days * 86_400_000).toISOString();
      const anteriores = await anterioresDoGrupo(deps.db, contaId, grupo.id, desde);
      const destinos = await destinosDoGrupo(deps.db, contaId, grupo.id);
      const porDestino = await anterioresDosDestinos(deps.db, contaId, destinos.map((d) => d.id), desde);
      const anterioresDestinos = [...porDestino.values()].flat();
      // Modo geral na busca manual: a palavra ampla da AliExpress muda a cada hora (a automação faz o rodízio por rodada).
      const categoriaAliExpress = CATEGORIAS_GERAIS_ALIEXPRESS[Math.floor(agora.getTime() / 3_600_000) % CATEGORIAS_GERAIS_ALIEXPRESS.length];
      // Idem para o Mercado Livre: o alvo (do grupo ou do rodízio automático) muda a cada hora.
      const alvos = alvosMlDaColeta(grupo.ml_categories);
      const categoriaMl = alvos.length ? alvos[Math.floor(agora.getTime() / 3_600_000) % alvos.length] : undefined;
      const r = await executarBusca({ grupo, lojas, quantidade, filtroRapido, anteriores, anterioresDestinos, categoriaAliExpress, categoriaMl, agora });

      for (const l of r.lojas) {
        if (l.sessaoExpirada) await marcarFalhaMl(deps.db, contaId, l.mensagemSessao ?? 'A sessão do Mercado Livre expirou.', agora.toISOString());
      }

      if (r.lojas.every((l) => l.erro)) {
        return c.json({ ok: false, erro: r.lojas.map((l) => `${marketplaceInfo(l.marketplace).nome}: ${l.erro}`).join(' | ') }, 502);
      }

      const aceitas = r.lojas.flatMap((l) => l.aceitas);
      const itens = await inserirItens(deps.db, contaId, grupo.id, aceitas.map(itemDaBusca), agora.toISOString());
      const descartados = totalDescartados(r.descartes);
      log.info(`[busca] conta=${contaId} grupo=${grupo.id} vieram=${r.vieram} entraram=${itens.length} descartados=${descartados}`);
      return c.json({
        ok: true,
        resumo: { vieram: r.vieram, entraram: itens.length, descartados, excedentes: Math.max(0, r.vieram - itens.length - descartados) },
        descartes: r.descartes,
        lojas: r.lojas.map((l) => ({
          marketplace: l.marketplace,
          nome: marketplaceInfo(l.marketplace).nome,
          vieram: l.vieram,
          entraram: l.aceitas.length,
          descartes: l.descartes,
          erro: l.erro ?? null,
          avisos: l.avisos,
        })),
        sem_acesso: semAcesso,
        itens: itens.map((i) => ({ id: i.id, title: i.title, marketplace: i.marketplace })),
      });
    } finally {
      emAndamento.delete(contaId);
    }
  });

  return app;
}
