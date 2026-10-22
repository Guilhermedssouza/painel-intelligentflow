// Fase 7A.4 (PR B): link curto do Disparar (s.shopee.com.br e a.aliexpress.com). Segue até 2 redirecionamentos, só nesses
// hosts, e o destino final tem que passar em identificarProduto. Rede falsa: nada é aberto de verdade.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_SALTOS, resolverLinkCurto } from '../src/manual/linkCurto';
import { adaptadorFalso, conectarLoja, modeloDe, oferta } from './ajudas';
import { A, DESTINO_A, cenario } from './cenario';
import { corpoGrupo } from './ajudas';

let logs: string[] = [];
beforeEach(() => {
  logs = [];
  for (const m of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' ')));
});
afterEach(() => vi.restoreAllMocks());

const CURTO_SHOPEE = 'https://s.shopee.com.br/AbCdEf?utm=segredo-do-afiliado';
const CURTO_ALI = 'https://a.aliexpress.com/_mXyZ123';
const PRODUTO_SHOPEE = 'https://shopee.com.br/product/111/222333?sp_atk=x';
const PRODUTO_ALI = 'https://pt.aliexpress.com/item/1005006123456789.html?spm=a2g0o';

type Rota = { status: number; location?: string } | 'pendura';
/** Rede falsa: tabela endereço → resposta. Guarda cada URL pedida e o `redirect` usado. */
function rede(rotas: Record<string, Rota>) {
  const pedidos: { url: string; redirect?: string }[] = [];
  const fetchFn: typeof fetch = async (entrada, init) => {
    const url = String(entrada);
    pedidos.push({ url, redirect: init?.redirect });
    const r = rotas[url];
    if (r === undefined) throw new Error(`endereço fora da tabela: ${url}`);
    if (r === 'pendura') {
      await new Promise((_, rej) => init?.signal?.addEventListener('abort', () => rej(new DOMException('abortado', 'AbortError'))));
    }
    const { status, location } = r as { status: number; location?: string };
    return new Response(null, { status, headers: location ? { location } : {} });
  };
  return { fetchFn, pedidos };
}

describe('resolverLinkCurto', () => {
  it('destino válido: Shopee e AliExpress resolvem em 1 salto, com redirect manual', async () => {
    const n = rede({ [CURTO_SHOPEE]: { status: 302, location: PRODUTO_SHOPEE }, [CURTO_ALI]: { status: 301, location: PRODUTO_ALI } });
    expect(await resolverLinkCurto(CURTO_SHOPEE, { fetchFn: n.fetchFn })).toEqual({ ok: true, url: PRODUTO_SHOPEE });
    expect(await resolverLinkCurto(CURTO_ALI, { fetchFn: n.fetchFn })).toEqual({ ok: true, url: PRODUTO_ALI });
    expect(n.pedidos.every((p) => p.redirect === 'manual')).toBe(true);
  });

  it('2 saltos pelos hosts permitidos até o produto funcionam; Location relativo é resolvido contra o host', async () => {
    const n = rede({
      [CURTO_ALI]: { status: 302, location: '/_segundo' },
      'https://a.aliexpress.com/_segundo': { status: 302, location: PRODUTO_ALI },
    });
    expect(await resolverLinkCurto(CURTO_ALI, { fetchFn: n.fetchFn })).toEqual({ ok: true, url: PRODUTO_ALI });
    expect(n.pedidos).toHaveLength(MAX_SALTOS);
  });

  it('o 3º salto não existe: passou de 2 saltos sem chegar ao produto → recusa e NÃO faz a 3ª requisição', async () => {
    const n = rede({
      [CURTO_ALI]: { status: 302, location: 'https://a.aliexpress.com/_b' },
      'https://a.aliexpress.com/_b': { status: 302, location: 'https://a.aliexpress.com/_c' },
      'https://a.aliexpress.com/_c': { status: 302, location: PRODUTO_ALI },
    });
    expect(await resolverLinkCurto(CURTO_ALI, { fetchFn: n.fetchFn })).toEqual({ ok: false, motivo: 'saltos' });
    expect(n.pedidos).toHaveLength(2);
  });

  it('destino em outro host é recusado SEM abrir esse host (nem produto de outra loja, nem host desconhecido, nem http)', async () => {
    for (const destino of ['https://www.amazon.com.br/dp/B0TESTE', 'https://exemplo-malicioso.test/item/1005006123456789.html', 'http://shopee.com.br/product/1/2', 'https://shopee.com.br.exemplo.test/product/1/2']) {
      const n = rede({ [CURTO_SHOPEE]: { status: 302, location: destino } });
      const r = await resolverLinkCurto(CURTO_SHOPEE, { fetchFn: n.fetchFn });
      expect(r).toMatchObject({ ok: false });
      expect(n.pedidos.map((p) => p.url)).toEqual([CURTO_SHOPEE]);
    }
  });

  it('só abre os hosts da lista: nenhum outro host recebe requisição (inclui https obrigatório e subdomínio parecido)', async () => {
    for (const entrada of ['https://shopee.com.br/product/1/2', 'https://s.shopee.com.br.exemplo.test/x', 'http://s.shopee.com.br/x', 'https://exemplo.test/', 'lixo', 'https://a.aliexpress.com.exemplo.test/x']) {
      const n = rede({});
      expect(await resolverLinkCurto(entrada, { fetchFn: n.fetchFn })).toMatchObject({ ok: false, motivo: 'destino' });
      expect(n.pedidos).toHaveLength(0);
    }
  });

  it('loop (A → B → A, e A → A) é detectado', async () => {
    const n = rede({
      [CURTO_ALI]: { status: 302, location: 'https://a.aliexpress.com/_b' },
      'https://a.aliexpress.com/_b': { status: 302, location: CURTO_ALI },
    });
    expect(await resolverLinkCurto(CURTO_ALI, { fetchFn: n.fetchFn })).toEqual({ ok: false, motivo: 'loop' });
    const n2 = rede({ [CURTO_ALI]: { status: 302, location: CURTO_ALI } });
    expect(await resolverLinkCurto(CURTO_ALI, { fetchFn: n2.fetchFn })).toEqual({ ok: false, motivo: 'loop' });
  });

  it('sem Location (200, ou 302 sem o cabeçalho) → sem_location', async () => {
    for (const r of [{ status: 200 }, { status: 302 }, { status: 404 }]) {
      const n = rede({ [CURTO_SHOPEE]: r });
      expect(await resolverLinkCurto(CURTO_SHOPEE, { fetchFn: n.fetchFn })).toEqual({ ok: false, motivo: 'sem_location' });
    }
  });

  it('timeout: a loja pendura → motivo timeout dentro do prazo; erro de rede → rede', async () => {
    const n = rede({ [CURTO_SHOPEE]: 'pendura' });
    const t0 = Date.now();
    expect(await resolverLinkCurto(CURTO_SHOPEE, { fetchFn: n.fetchFn, prazoMs: 30 })).toEqual({ ok: false, motivo: 'timeout' });
    expect(Date.now() - t0).toBeLessThan(1000);
    const r = await resolverLinkCurto(CURTO_SHOPEE, {
      fetchFn: async () => {
        throw new TypeError('fetch failed');
      },
    });
    expect(r).toEqual({ ok: false, motivo: 'rede' });
  });

  it('o log nunca traz o endereço completo (nem o ?query do afiliado)', async () => {
    const n = rede({ [CURTO_SHOPEE]: { status: 200 } });
    await resolverLinkCurto(CURTO_SHOPEE, { fetchFn: n.fetchFn });
    const n2 = rede({ [CURTO_SHOPEE]: { status: 302, location: 'https://www.amazon.com.br/dp/B0SEGREDO?tag=x' } });
    await resolverLinkCurto(CURTO_SHOPEE, { fetchFn: n2.fetchFn });
    const tudo = logs.join('\n');
    expect(tudo).toContain('s.shopee.com.br');
    for (const proibido of ['segredo-do-afiliado', 'AbCdEf', 'B0SEGREDO', 'https://']) expect(tudo).not.toContain(proibido);
  });
});

describe('Disparar com link curto (rotas /manual)', () => {
  async function montar(rotas: Record<string, Rota>, prazoLinkCurtoMs?: number) {
    const n = rede(rotas);
    const buscados: string[] = [];
    const shopee = adaptadorFalso('shopee', []);
    shopee.buscarPorId = async (_c, id) => {
      buscados.push(id);
      return oferta(id, { marketplace: 'shopee', externalId: id, title: `Fone Bluetooth Original Loja ${modeloDe(id)}`, price: 14990, discountPct: 48, affiliateUrl: 'https://s.shopee.com.br/CurtoLoja', imageUrl: 'https://cf.shopee.com.br/file/loja.jpg' });
    };
    const c = cenario({ sendPhoto: () => ({ message_id: 11 }), sendMessage: () => ({ message_id: 12 }) } as never, { adaptadores: { shopee } as never, fetchLinkCurto: n.fetchFn, prazoLinkCurtoMs });
    await conectarLoja(c.pedir, A, 'shopee');
    const r = await c.pedir(A, 'POST', '/groups', corpoGrupo('A', { destination_ids: [DESTINO_A] }));
    const grupo = ((await r.json()) as { grupo: { id: string } }).grupo.id;
    return { ...c, n, buscados, grupo };
  }

  it('lookup: link curto que cai numa página de produto da Shopee vira o item (rebusca pelo id do destino)', async () => {
    const t = await montar({ [CURTO_SHOPEE]: { status: 302, location: PRODUTO_SHOPEE } });
    const r = await t.pedir(A, 'POST', '/manual/lookup', { url: CURTO_SHOPEE });
    expect(r.status).toBe(200);
    expect(t.buscados).toEqual(['222333']);
    expect(((await r.json()) as { item: { marketplace: string } }).item.marketplace).toBe('shopee');
  });

  it('queue: resolve o link curto uma vez e enfileira o item do destino', async () => {
    const t = await montar({ [CURTO_SHOPEE]: { status: 302, location: PRODUTO_SHOPEE } });
    const r = await t.pedir(A, 'POST', '/manual/queue', { url: CURTO_SHOPEE, itens: [{ group_id: t.grupo }] });
    expect(r.status).toBe(201);
    expect(t.n.pedidos).toHaveLength(1);
    expect(t.banco.linhas('queue_items').filter((i) => i.account_id === A.conta)).toHaveLength(1);
  });

  it('destino em outro host, sem Location e loop → "Ainda não suportado"; timeout → mensagem própria; nada é enfileirado', async () => {
    const casos: [Record<string, Rota>, RegExp, number][] = [
      [{ [CURTO_SHOPEE]: { status: 302, location: 'https://www.amazon.com.br/dp/B0TESTE' } }, /Ainda não suportado/, 400],
      [{ [CURTO_SHOPEE]: { status: 200 } }, /Ainda não suportado/, 400],
      [{ [CURTO_SHOPEE]: { status: 302, location: CURTO_SHOPEE } }, /Ainda não suportado/, 400],
    ];
    for (const [rotas, msg, status] of casos) {
      const t = await montar(rotas);
      const r = await t.pedir(A, 'POST', '/manual/lookup', { url: CURTO_SHOPEE });
      expect(r.status).toBe(status);
      expect(((await r.json()) as { erro: string }).erro).toMatch(msg);
      expect(t.buscados).toEqual([]);
    }
    const t = await montar({ [CURTO_SHOPEE]: 'pendura' }, 30);
    const r = await t.pedir(A, 'POST', '/manual/lookup', { url: CURTO_SHOPEE });
    expect(r.status).toBe(502);
    expect(((await r.json()) as { erro: string }).erro).toMatch(/a tempo/);
    const q = await t.pedir(A, 'POST', '/manual/queue', { url: CURTO_SHOPEE, itens: [{ group_id: t.grupo }] });
    expect(q.status).toBe(502);
    expect(t.banco.linhas('queue_items')).toHaveLength(0);
  });

  it('outros links curtos (amzn.to, shp.ee…) continuam recusados SEM abrir a rede', async () => {
    for (const url of ['https://amzn.to/abc', 'https://shp.ee/abc', 'https://meli.la/abc', 'https://s.click.aliexpress.com/e/_abc']) {
      const t = await montar({}); // um app por endereço: o lookup tem limite de 1 a cada 3 s por conta
      const r = await t.pedir(A, 'POST', '/manual/lookup', { url });
      expect(r.status).toBe(400);
      expect(((await r.json()) as { erro: string }).erro).toMatch(/Ainda não suportado/);
      expect(t.n.pedidos).toHaveLength(0);
    }
  });
});
