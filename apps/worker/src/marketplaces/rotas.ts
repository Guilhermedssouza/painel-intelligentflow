// Rotas autenticadas de Marketplaces. A conta vem SEMPRE de contaDaRequisicao(c) (JWT), nunca do corpo.
//
// POST   /credentials/:marketplace          { campos } → testa → SÓ se ok grava cifrado (AES-256-GCM)
// POST   /credentials/:marketplace/retest   testa a credencial salva
// DELETE /credentials/:marketplace          desconectar (apaga a linha)
// POST   /marketplaces/:marketplace/preview { keyword, limit } → ofertas normalizadas, sem filtro e sem gravar
//
// O segredo nunca volta na resposta nem vai para o log. O painel lê só a view marketplace_status.

import { descontoDaOferta, podeConectarLoja, linkCurtoOk, marketplaceInfo, MAX_CHARS_LINK, type Marketplace, type Offer } from '@intelligentflow/core';
import { Hono, type Context } from 'hono';
import { contaDaRequisicao, type ComConta } from '../conta';
import { cifrar, decifrar } from '../cripto';
import {
  apagarCredencialMarketplace,
  checar,
  credencialMarketplace,
  registrarTesteMarketplace,
  salvarCredencialMarketplace,
  type CredencialSalva,
  type Db,
} from '../db';
import { log } from '../log';
import { planoDaConta } from '../plano';
import { LimiteTeste } from '../telegram/teste';
import { camposDaLoja, ehMarketplace, type Adaptadores } from './registro';
import { ehMensagemSessaoExpirada, limparAvisosMl, marcarFalhaMl } from './sessaoMl';
import { ErroMarketplace, type Campos, type MarketplaceAdapter } from './tipos';

export interface DepsMarketplaces {
  db: Db;
  chave: Buffer;
  adaptadores: Adaptadores;
  agora: () => number;
  /** 1 teste a cada 10 s por conta e loja (Testar e Salvar + Testar de novo). */
  limiteTeste?: LimiteTeste;
  /** 1 busca de teste a cada 10 s por conta e loja. */
  limiteBusca?: LimiteTeste;
}

/** Contexto (AAD) da cifragem: o segredo só decifra na linha da própria conta e loja. */
export const contextoCredencial = (contaId: string, marketplace: string) => `marketplace_credentials.secret:${marketplace}:${contaId}`;

const LIMITE_PREVIEW_PADRAO = 5;
const LIMITE_PREVIEW_MAX = 10;

type Ctx = Context<ComConta>;

function descontoCalculado(o: Offer): number | null {
  const d = descontoDaOferta(o);
  return d.origem === 'calculado' ? (d.desconto ?? null) : null;
}

/** Oferta como o painel mostra (sem raw). */
export function ofertaParaPainel(o: Offer) {
  return {
    externalId: o.externalId,
    title: o.title,
    imageUrl: o.imageUrl,
    price: o.price,
    originalPrice: o.originalPrice ?? null,
    discountPct: o.discountPct ?? null,
    // Calculado pelos preços (atual × antigo), o mesmo que os filtros usam. O ML não informa desconto: só traz o preço antigo.
    descontoCalculadoPct: descontoCalculado(o),
    // Shopee: o desconto é o número da loja, não calculado de preço antigo (não existe).
    descontoInformadoPelaLoja: o.discountPct != null && o.originalPrice == null,
    rating: o.rating ?? null,
    sales: o.sales ?? null,
    coupon: o.coupon ?? null,
    affiliateUrl: o.affiliateUrl ?? null,
    // Conferir depois do deploy: o link que vai para o post tem que ser curto (≤ MAX_CHARS_LINK).
    linkTamanho: o.affiliateUrl?.length ?? 0,
    linkCurto: linkCurtoOk(o.affiliateUrl),
    limiteLink: MAX_CHARS_LINK,
  };
}

/** Campos secretos decifrados (JSON) da credencial salva, ou null se não há segredo / não decifra (CREDENTIALS_KEY trocada). */
export function abrirCredencial(chave: Buffer, contaId: string, m: Marketplace, salva: CredencialSalva | null): Campos | null {
  if (!salva?.segredo) return null;
  try {
    const obj = JSON.parse(decifrar(salva.segredo, chave, contextoCredencial(contaId, m))) as unknown;
    return obj && typeof obj === 'object' ? (obj as Campos) : null;
  } catch {
    return null;
  }
}

export function rotasMarketplaces(deps: DepsMarketplaces): Hono<ComConta> {
  const app = new Hono<ComConta>();
  const limiteTeste = deps.limiteTeste ?? new LimiteTeste(10_000);
  const limiteBusca = deps.limiteBusca ?? new LimiteTeste(10_000);

  /** Loja válida e com adaptador nesta fase; senão a resposta de erro. */
  function lojaAtiva(c: Ctx): { m: Marketplace; adaptador: MarketplaceAdapter<any> } | Response {
    const m = c.req.param('marketplace') ?? '';
    if (!ehMarketplace(m)) return c.json({ ok: false, erro: 'Marketplace desconhecido.' }, 404);
    const adaptador = deps.adaptadores[m];
    if (!adaptador) {
      const info = marketplaceInfo(m);
      return c.json({ ok: false, erro: `${info.nome} fica disponível na Fase ${info.fase}.` }, 400);
    }
    return { m, adaptador };
  }

  const abrirSegredo = (contaId: string, m: Marketplace, salva: CredencialSalva | null) => abrirCredencial(deps.chave, contaId, m, salva);

  function esperar(limite: LimiteTeste, contaId: string, m: string): number {
    return limite.tentar(`${contaId}:${m}`, deps.agora());
  }

  const msgEspera = (ms: number) => `Aguarde ${Math.ceil(ms / 1000)} s para testar de novo.`;
  const agoraIso = () => new Date(deps.agora()).toISOString();

  // Testar e Salvar.
  app.post('/credentials/:marketplace', async (c) => {
    const contaId = contaDaRequisicao(c);
    const loja = lojaAtiva(c);
    if (loja instanceof Response) return loja;
    const { m, adaptador } = loja;

    const corpo = (await c.req.json().catch(() => ({}))) as { campos?: unknown };
    const recebidos = corpo.campos && typeof corpo.campos === 'object' ? (corpo.campos as Record<string, unknown>) : {};
    const { secretos, publicos } = camposDaLoja(m);

    // Campo deixado em branco = mantém o valor salvo (o painel nunca pré-preenche segredo).
    const salva = await credencialMarketplace(deps.db, contaId, m);
    // Limite de marketplaces do plano (servidor, 30/10/2026): vale para loja NOVA; reconectar a que já existe sempre pode.
    if (!salva) {
      const lojas = checar(await deps.db.from('marketplace_credentials').select('marketplace').eq('account_id', contaId)) as { marketplace: string }[];
      const limite = podeConectarLoja(await planoDaConta(deps.db, contaId), lojas.map((l) => l.marketplace), m);
      if (!limite.ok) return c.json({ ok: false, erro: limite.erro }, 403);
    }
    const segredoAntigo = abrirSegredo(contaId, m, salva) ?? {};
    const campos: Campos = {};
    for (const k of [...secretos, ...publicos]) {
      const v = typeof recebidos[k] === 'string' ? (recebidos[k] as string).trim() : '';
      campos[k] = v || (secretos.includes(k) ? (segredoAntigo[k] ?? '') : (salva?.publicos[k] ?? ''));
    }

    const valido = adaptador.validar(campos);
    if (!valido.ok) return c.json({ ok: false, erro: valido.erro }, 400);

    const espera = esperar(limiteTeste, contaId, m);
    if (espera > 0) return c.json({ ok: false, erro: msgEspera(espera) }, 429);

    const teste = await adaptador.testCredentials(valido.credencial);
    const testadoEm = agoraIso();
    if (!teste.ok) {
      log.aviso(`[marketplaces] teste de credencial falhou: loja=${m} conta=${contaId} tipo=${teste.tipo}`);
      // Não grava o segredo novo e não apaga o anterior. Só registra o erro se já havia credencial.
      if (salva) await registrarTesteMarketplace(deps.db, contaId, m, { ok: false, erro: teste.mensagem, testadoEm });
      return c.json({ ok: false, erro: teste.mensagem }, teste.tipo === 'credencial' ? 400 : 502);
    }

    const cred = valido.credencial as Campos;
    const segredo = JSON.stringify(Object.fromEntries(secretos.map((k) => [k, cred[k] ?? ''])));
    const visiveis = Object.fromEntries(publicos.map((k) => [k, cred[k] ?? '']).filter(([, v]) => v));
    await salvarCredencialMarketplace(deps.db, contaId, m, {
      publicos: visiveis,
      segredo: cifrar(segredo, deps.chave, contextoCredencial(contaId, m)),
      testadoEm,
    });
    if (m === 'mercadolivre') await limparAvisosMl(deps.db, contaId, testadoEm);
    return c.json({ ok: true, status: 'conectado', last_test_at: testadoEm, mensagem: teste.mensagem });
  });

  // Testar de novo (credencial salva).
  app.post('/credentials/:marketplace/retest', async (c) => {
    const contaId = contaDaRequisicao(c);
    const loja = lojaAtiva(c);
    if (loja instanceof Response) return loja;
    const { m, adaptador } = loja;

    const salva = await credencialMarketplace(deps.db, contaId, m);
    if (!salva?.segredo) return c.json({ ok: false, erro: 'Nenhuma credencial salva para essa loja.' }, 404);

    const espera = esperar(limiteTeste, contaId, m);
    if (espera > 0) return c.json({ ok: false, erro: msgEspera(espera) }, 429);

    const testadoEm = agoraIso();
    const segredo = abrirSegredo(contaId, m, salva);
    const valido = segredo ? adaptador.validar({ ...salva.publicos, ...segredo }) : null;
    if (!valido?.ok) {
      const erro = 'Não consegui abrir a credencial salva (a chave do servidor mudou?). Configure de novo.';
      await registrarTesteMarketplace(deps.db, contaId, m, { ok: false, erro, testadoEm, status: 'erro' });
      return c.json({ ok: false, erro }, 400);
    }

    const teste = await adaptador.testCredentials(valido.credencial);
    if (!teste.ok) {
      log.aviso(`[marketplaces] novo teste falhou: loja=${m} conta=${contaId} tipo=${teste.tipo}`);
      // Credencial recusada → ERRO. Falha temporária (rede, limite) não muda o status.
      await registrarTesteMarketplace(deps.db, contaId, m, {
        ok: false,
        erro: teste.mensagem,
        testadoEm,
        status: teste.tipo === 'credencial' ? 'erro' : undefined,
      });
      // Sessão do Mercado Livre vencida: além do status ERRO, abre o aviso crítico (o mesmo do teste diário).
      if (m === 'mercadolivre' && teste.tipo === 'credencial' && ehMensagemSessaoExpirada(teste.mensagem)) await marcarFalhaMl(deps.db, contaId, teste.mensagem, testadoEm);
      return c.json({ ok: false, erro: teste.mensagem }, teste.tipo === 'credencial' ? 400 : 502);
    }
    await registrarTesteMarketplace(deps.db, contaId, m, { ok: true, erro: null, testadoEm, status: 'conectado' });
    if (m === 'mercadolivre') await limparAvisosMl(deps.db, contaId, testadoEm);
    return c.json({ ok: true, status: 'conectado', last_test_at: testadoEm, mensagem: teste.mensagem });
  });

  // Desconectar.
  app.delete('/credentials/:marketplace', async (c) => {
    const contaId = contaDaRequisicao(c);
    const m = c.req.param('marketplace') ?? '';
    if (!ehMarketplace(m)) return c.json({ ok: false, erro: 'Marketplace desconhecido.' }, 404);
    await apagarCredencialMarketplace(deps.db, contaId, m);
    return c.json({ ok: true });
  });

  // Testar busca: ofertas normalizadas, sem filtro de grupo, sem gravar nada.
  app.post('/marketplaces/:marketplace/preview', async (c) => {
    const contaId = contaDaRequisicao(c);
    const loja = lojaAtiva(c);
    if (loja instanceof Response) return loja;
    const { m, adaptador } = loja;

    const corpo = (await c.req.json().catch(() => ({}))) as { keyword?: unknown; limit?: unknown; categoria?: unknown };
    const keyword = typeof corpo.keyword === 'string' ? corpo.keyword.trim().replace(/\s+/g, ' ') : '';
    // Categoria (só Mercado Livre, opcional): código MLB…. Com categoria, a palavra pode ficar vazia (= mais vendidos da categoria).
    const categoria = typeof corpo.categoria === 'string' ? corpo.categoria.trim() : '';
    if (categoria) {
      if (m !== 'mercadolivre') return c.json({ ok: false, erro: 'Categoria só existe no Mercado Livre.' }, 400);
      if (!/^MLB\d{1,12}$/.test(categoria)) return c.json({ ok: false, erro: 'Código de categoria inválido. Use o formato MLB1051.' }, 400);
    }
    if (!(categoria && keyword === '') && (keyword.length < 2 || keyword.length > 80)) return c.json({ ok: false, erro: 'Digite uma palavra-chave (2 a 80 letras).' }, 400);
    const pedido = Number(corpo.limit ?? LIMITE_PREVIEW_PADRAO);
    const limite = Number.isInteger(pedido) && pedido >= 1 ? Math.min(pedido, LIMITE_PREVIEW_MAX) : LIMITE_PREVIEW_PADRAO;

    const salva = await credencialMarketplace(deps.db, contaId, m);
    const segredo = abrirSegredo(contaId, m, salva);
    const valido = salva && segredo ? adaptador.validar({ ...salva.publicos, ...segredo }) : null;
    if (!valido?.ok) return c.json({ ok: false, erro: 'Conecte essa loja primeiro (Testar e Salvar).' }, 400);

    const espera = esperar(limiteBusca, contaId, m);
    if (espera > 0) return c.json({ ok: false, erro: `Aguarde ${Math.ceil(espera / 1000)} s para buscar de novo.` }, 429);

    try {
      // Sem imagem não aparece (como na 3A). O link curto sai só para as que vão aparecer (em lote).
      const ofertas = (await adaptador.search(valido.credencial, { keyword, limite, ...(categoria ? { categoria } : {}) })).filter((o) => o.imageUrl).slice(0, limite);
      let avisoLinks: string | undefined;
      if (adaptador.linksCurtos && ofertas.length) {
        const r = await adaptador.linksCurtos(valido.credencial, ofertas);
        avisoLinks = r.erro;
        for (const o of ofertas) {
          const curto = r.links.get(o.externalId);
          if (curto) o.affiliateUrl = curto;
        }
      }
      return c.json({ ok: true, ofertas: ofertas.map(ofertaParaPainel), ...(avisoLinks ? { aviso: avisoLinks } : {}) });
    } catch (e) {
      if (e instanceof ErroMarketplace) {
        log.aviso(`[marketplaces] busca de teste falhou: loja=${m} conta=${contaId} codigo=${e.codigo ?? '-'}`);
        return c.json({ ok: false, erro: e.mensagem }, e.tipo === 'credencial' ? 400 : 502);
      }
      throw e;
    }
  });

  return app;
}
