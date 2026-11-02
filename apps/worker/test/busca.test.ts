// Busca manual (POST /search): contagem de descartes por motivo, dedupe por grupo e dedupe_days,
// link curto só para quem entra na fila (nenhum item com link > 100), paginação, filtros rápidos,
// isolamento conta A × B.

import { CATEGORIAS_GERAIS_ALIEXPRESS, MAX_CHARS_LINK } from '@intelligentflow/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { A, B, cenario } from './cenario';
import { LINK_CURTO, LINK_LONGO, adaptadorFalso, conectarLoja, corpoGrupo, oferta, type AdaptadorFalso } from './ajudas';

type Corpo = {
  ok: boolean;
  erro?: string;
  resumo?: { vieram: number; entraram: number; descartados: number; excedentes: number };
  descartes?: { chave: string; rotulo: string; total: number }[];
  lojas?: { marketplace: string; vieram: number; entraram: number; erro: string | null; avisos: string[]; descartes: { chave: string; total: number }[] }[];
  itens?: { id: string; title: string }[];
};
const corpo = async (r: Response) => (await r.json()) as Corpo;
const porMotivo = (c: Corpo) => Object.fromEntries((c.descartes ?? []).map((d) => [d.chave, d.total]));

const T0 = Date.parse('2026-10-07T15:00:00Z');
const DIA = 86_400_000;

interface Opcoes {
  shopee?: AdaptadorFalso;
  aliexpress?: AdaptadorFalso;
}

async function preparar(o: Opcoes) {
  let relogio = T0;
  const adaptadores: Record<string, AdaptadorFalso> = {};
  if (o.shopee) adaptadores.shopee = o.shopee;
  if (o.aliexpress) adaptadores.aliexpress = o.aliexpress;
  const c = cenario({}, { adaptadores, agora: () => relogio });
  await conectarLoja(c.pedir, A, 'shopee');
  if (o.aliexpress) await conectarLoja(c.pedir, A, 'aliexpress');
  relogio += 11_000; // passa o limite de teste de credencial

  const criarGrupo = async (extra: Record<string, unknown> = {}, quem: 'A' | 'B' = 'A') => {
    const r = await c.pedir(quem === 'A' ? A : B, 'POST', '/groups', corpoGrupo(quem, extra));
    if (r.status !== 201) throw new Error(`grupo: ${await r.text()}`);
    return ((await r.json()) as { grupo: { id: string } }).grupo.id;
  };
  const buscar = async (groupId: string, extra: Record<string, unknown> = {}, quem = A) => {
    relogio += 11_000; // limite de 1 busca a cada 10 s por conta
    return c.pedir(quem, 'POST', '/search', { group_id: groupId, marketplace: 'todos', quantidade: 10, ...extra });
  };
  const fila = (conta = A.conta) => c.banco.linhas('queue_items').filter((i) => i.account_id === conta);
  return { ...c, criarGrupo, buscar, fila, passar: (ms: number) => (relogio += ms), agora: () => relogio };
}

describe('POST /search: grava na fila e conta os descartes por motivo', () => {
  it('itens aprovados entram como pendente / busca_manual, na conta e no grupo certos', async () => {
    const shopee = adaptadorFalso('shopee', [[oferta(1), oferta(2), oferta(3)]]);
    const t = await preparar({ shopee });
    const g = await t.criarGrupo();
    const r = await t.buscar(g);
    expect(r.status).toBe(200);
    const c = await corpo(r);
    expect(c.resumo).toEqual({ vieram: 3, entraram: 3, descartados: 0, excedentes: 0 });
    expect(t.fila()).toHaveLength(3);
    expect(t.fila()[0]).toMatchObject({
      account_id: A.conta,
      group_id: g,
      source: 'busca_manual',
      status: 'pendente',
      marketplace: 'shopee',
      price_cents: 14990,
      original_price_cents: null, // Shopee não informa preço original: nunca inventamos "De R$"
      discount_pct: 48,
      discount_source: 'informado_loja',
      affiliate_url: 'https://s.shopee.com.br/Link1',
    });
    expect(shopee.buscas[0]).toMatchObject({ keyword: 'fone', pagina: 1 });
  });

  it('descarta e CONTA por motivo: desconto, sem desconto, nota, vendas, palavra, sem imagem, link longo, repetido', async () => {
    const shopee = adaptadorFalso('shopee', [
      [
        oferta('bom'),
        oferta('desc-baixo', { discountPct: 10 }),
        oferta('desc-suspeito', { discountPct: 95 }),
        oferta('sem-desc', { discountPct: undefined }),
        oferta('nota', { rating: 3.2 }),
        oferta('vendas', { sales: 2 }),
        oferta('capa', { title: 'Capa de fone bluetooth' }),
        oferta('sem-fone', { title: 'Organizador de cabo' }),
        oferta('sem-img', { imageUrl: '' }),
        oferta('sem-link', { affiliateUrl: undefined }),
        oferta('link-longo', { affiliateUrl: LINK_LONGO }),
        oferta('repetido'),
        oferta('caro', { price: 99900 }),
      ],
    ]);
    const t = await preparar({ shopee });
    const g = await t.criarGrupo({ keywords_blocked: ['capa'], max_price_cents: 50000 });
    t.banco.linhas('queue_items').push({
      id: 'e0000000-0000-4000-8000-000000000001',
      account_id: A.conta,
      group_id: g,
      marketplace: 'shopee',
      external_id: 'repetido',
      status: 'pendente',
      created_at: new Date(T0 - DIA).toISOString(),
    });
    const c = await corpo(await t.buscar(g));
    expect(c.resumo!.vieram).toBe(13);
    expect(c.resumo!.entraram).toBe(1);
    expect(porMotivo(c)).toEqual({
      desconto: 1,
      desconto_suspeito: 1,
      sem_desconto: 1,
      nota: 1,
      vendas: 1,
      keyword: 1,
      sem_keyword: 1,
      sem_imagem: 1,
      sem_link: 1,
      link_longo: 1,
      repetido: 1,
      preco: 1,
    });
    // entraram + descartados + excedentes = vieram
    expect(c.resumo!.entraram + c.resumo!.descartados + c.resumo!.excedentes).toBe(c.resumo!.vieram);
    expect(t.fila().map((i) => i.external_id)).toContain('bom');
    expect(t.fila().filter((i) => i.group_id === g && i.external_id !== 'repetido')).toHaveLength(1);
  });

  it('resposta traz o rótulo em português de cada motivo', async () => {
    const t = await preparar({ shopee: adaptadorFalso('shopee', [[oferta(1, { rating: 3 })]]) });
    const c = await corpo(await t.buscar(await t.criarGrupo()));
    expect(c.descartes).toEqual([{ chave: 'nota', rotulo: 'Nota baixa', total: 1 }]);
  });

  it('grupo GERAL (sem keywords): Shopee busca sem palavra (mais vendidos), AliExpress pela palavra ampla da vez', async () => {
    const shopee = adaptadorFalso('shopee', [[oferta(1)]]);
    const aliexpress = adaptadorFalso('aliexpress', (b) => [oferta(`ae-${b.keyword}`, { marketplace: 'aliexpress', affiliateUrl: LINK_CURTO })]);
    const t = await preparar({ shopee, aliexpress });
    const g = await t.criarGrupo({ keywords_required: [], marketplaces: ['shopee', 'aliexpress'] });
    const c = await corpo(await t.buscar(g));
    expect(c.ok).toBe(true);
    expect(shopee.buscas[0]).toMatchObject({ keyword: '', pagina: 1 });
    expect(CATEGORIAS_GERAIS_ALIEXPRESS).toContain(aliexpress.buscas[0]!.keyword);
    const origens = t.fila().map((i) => `${i.marketplace}:${i.origin}`).sort();
    expect(origens).toEqual([`aliexpress:${aliexpress.buscas[0]!.keyword}`, 'shopee:mais vendidos']);
  });

  it('(g) fallback de ordenação da Shopee entra no resumo como motivo (sem contar como descarte)', async () => {
    const shopee = adaptadorFalso('shopee', [[oferta(1), oferta(2)]]);
    const buscaOriginal = shopee.search;
    shopee.search = async (cred, b) => {
      b.aoUsarReserva?.('fallback_ordenacao');
      return buscaOriginal(cred, b);
    };
    const t = await preparar({ shopee });
    const g = await t.criarGrupo();
    const c = await corpo(await t.buscar(g));
    expect(porMotivo(c).fallback_ordenacao).toBeGreaterThanOrEqual(1);
    expect(c.descartes!.find((d) => d.chave === 'fallback_ordenacao')!.rotulo).toMatch(/Fallback de ordenação/);
    expect(c.resumo!.descartados).toBe(0);
    expect(c.resumo!.entraram).toBe(2);
  });
});

describe('dedupe', () => {
  it('por grupo: o mesmo produto pode entrar em OUTRO grupo; no mesmo grupo não repete', async () => {
    const t = await preparar({ shopee: adaptadorFalso('shopee', () => [oferta(1), oferta(2)]) });
    const g1 = await t.criarGrupo({ name: 'G1' });
    const g2 = await t.criarGrupo({ name: 'G2' });
    expect((await corpo(await t.buscar(g1))).resumo!.entraram).toBe(2);
    const outra = await corpo(await t.buscar(g1));
    expect(outra.resumo!.entraram).toBe(0);
    expect(porMotivo(outra)).toEqual({ repetido: 2 });
    expect((await corpo(await t.buscar(g2))).resumo!.entraram).toBe(2); // outro grupo: entra
    expect(t.fila().filter((i) => i.group_id === g1)).toHaveLength(2);
    expect(t.fila().filter((i) => i.group_id === g2)).toHaveLength(2);
  });

  it('dedupe_days: 6 dias atrás ainda repete; 8 dias atrás já pode voltar (grupo com 7 dias)', async () => {
    const t = await preparar({ shopee: adaptadorFalso('shopee', () => [oferta('recente'), oferta('antigo')]) });
    const g = await t.criarGrupo({ dedupe_days: 7 });
    const antes = (id: string, dias: number, status = 'enviado') =>
      t.banco.linhas('queue_items').push({ id: crypto.randomUUID(), account_id: A.conta, group_id: g, marketplace: 'shopee', external_id: id, status, created_at: new Date(T0 - dias * DIA).toISOString() });
    antes('recente', 6);
    antes('antigo', 8);
    const c = await corpo(await t.buscar(g));
    expect(c.resumo!.entraram).toBe(1);
    expect(t.fila().filter((i) => i.status === 'pendente').map((i) => i.external_id)).toEqual(['antigo']);
    expect(porMotivo(c)).toEqual({ repetido: 1 });
  });

  it('dedupe_days menor (2 dias) libera o que tinha 3 dias', async () => {
    const t = await preparar({ shopee: adaptadorFalso('shopee', () => [oferta('x')]) });
    const g = await t.criarGrupo({ dedupe_days: 2 });
    t.banco.linhas('queue_items').push({ id: crypto.randomUUID(), account_id: A.conta, group_id: g, marketplace: 'shopee', external_id: 'x', status: 'enviado', created_at: new Date(T0 - 3 * DIA).toISOString() });
    expect((await corpo(await t.buscar(g))).resumo!.entraram).toBe(1);
  });

  it('o que já foi ENVIADO continua valendo mesmo depois de "Limpar enviados" (vale o dispatch)', async () => {
    const t = await preparar({ shopee: adaptadorFalso('shopee', () => [oferta('vendido')]) });
    const g = await t.criarGrupo();
    t.banco.linhas('dispatches').push({ id: crypto.randomUUID(), account_id: A.conta, group_id: g, marketplace: 'shopee', external_id: 'vendido', status: 'enviado', created_at: new Date(T0 - 2 * DIA).toISOString() });
    const c = await corpo(await t.buscar(g));
    expect(c.resumo!.entraram).toBe(0);
    expect(porMotivo(c)).toEqual({ repetido: 1 });
    // dispatch que FALHOU não impede de tentar de novo
    t.banco.tabelas.dispatches![0]!.status = 'falhou';
    expect((await corpo(await t.buscar(g))).resumo!.entraram).toBe(1);
  });

  it('(i) por DESTINO: já saiu no canal por OUTRO grupo (mesmo id ou título parecido) → não entra; em outro destino entra', async () => {
    const outroDestino = 'da000000-0000-4000-a000-0000000000f2';
    const shopee = adaptadorFalso('shopee', () => [
      oferta('mesmo-id'),
      oferta('outro-id', { title: 'Fones Bluetooth i12 TWS sem fio' }),
      oferta('novo'),
    ]);
    const t = await preparar({ shopee });
    t.banco.linhas('destinations').push({ id: outroDestino, account_id: A.conta, channel: 'telegram', external_id: '-100999', name: 'Outro canal', active: true, is_admin: true });
    const tecnologia = await t.criarGrupo({ name: 'Tecnologia' });
    const achados = await t.criarGrupo({ name: 'Achados do dia' }); // mesmo destino (DESTINO_A)
    const outro = await t.criarGrupo({ name: 'Outro canal', destination_ids: [outroDestino] });
    const dispatch = (external_id: string, title: string) =>
      t.banco.linhas('dispatches').push({ id: crypto.randomUUID(), account_id: A.conta, group_id: tecnologia, destination_id: 'da000000-0000-4000-a000-000000000001', marketplace: 'aliexpress', external_id, title, status: 'enviado', created_at: new Date(T0 - DIA).toISOString() });
    dispatch('x', 'Fone Bluetooth TWS i12 Sem Fio'); // mesmo produto, outra loja
    t.banco.linhas('dispatches').push({ id: crypto.randomUUID(), account_id: A.conta, group_id: tecnologia, destination_id: 'da000000-0000-4000-a000-000000000001', marketplace: 'shopee', external_id: 'mesmo-id', title: 'qualquer', status: 'enviado', created_at: new Date(T0 - DIA).toISOString() });

    const c = await corpo(await t.buscar(achados));
    expect(t.fila().filter((i) => i.group_id === achados).map((i) => i.external_id)).toEqual(['novo']);
    expect(porMotivo(c)).toEqual({ repetido_destino: 2 });
    // outro destino: os três entram
    expect((await corpo(await t.buscar(outro))).resumo!.entraram).toBe(3);
  });

  it('dedupe da conta A não enxerga a fila nem os envios da conta B', async () => {
    const t = await preparar({ shopee: adaptadorFalso('shopee', () => [oferta(1)]) });
    await conectarLoja(t.pedir, B, 'shopee');
    const gA = await t.criarGrupo({}, 'A');
    const gB = await t.criarGrupo({}, 'B');
    expect((await corpo(await t.buscar(gB, {}, B))).resumo!.entraram).toBe(1);
    expect((await corpo(await t.buscar(gA, {}, A))).resumo!.entraram).toBe(1); // o item 1 da B não conta para a A
  });
});

describe('link curto: só para quem entra na fila', () => {
  it('AliExpress: gera o link curto em lote só dos aprovados e nenhum item da fila passa de 100 caracteres', async () => {
    const longas = Array.from({ length: 20 }, (_, i) =>
      oferta(i + 1, { marketplace: 'aliexpress', affiliateUrl: LINK_LONGO, url: `https://pt.aliexpress.com/item/${i + 1}.html`, discountPct: undefined, originalPrice: 20000 + i * 100, price: 10000 }),
    );
    const ali = adaptadorFalso('aliexpress', () => longas, { linksCurtos: (o) => `${LINK_CURTO}${o.externalId}` });
    const t = await preparar({ shopee: adaptadorFalso('shopee', []), aliexpress: ali });
    const g = await t.criarGrupo({ marketplaces: ['aliexpress'], min_sales: 0 });
    const c = await corpo(await t.buscar(g, { quantidade: 10 }));
    expect(c.resumo!.entraram).toBe(10);
    // 20 vieram, mas o link curto foi pedido só para os 10 que entram (em UMA chamada em lote)
    expect(ali.chamadasLinks).toHaveLength(1);
    expect(ali.chamadasLinks[0]).toHaveLength(10);
    expect(t.fila()).toHaveLength(10);
    for (const i of t.fila()) {
      expect(String(i.affiliate_url).length).toBeLessThanOrEqual(MAX_CHARS_LINK);
      expect(String(i.affiliate_url)).toContain(LINK_CURTO);
    }
  });

  it('oferta cujo link curto não saiu (ou saiu com mais de 100 caracteres) NÃO entra: motivo "link longo"; a próxima ocupa o lugar', async () => {
    const todas = Array.from({ length: 6 }, (_, i) => oferta(i + 1, { marketplace: 'aliexpress', affiliateUrl: LINK_LONGO, url: `https://pt.aliexpress.com/item/${i + 1}.html`, discountPct: undefined, originalPrice: 20000, price: 10000 }));
    const ali = adaptadorFalso('aliexpress', () => todas, {
      // 1 e 2 sem link curto; 3 com link curto ainda longo demais; 4, 5 e 6 ok
      linksCurtos: (o) => (['1', '2'].includes(o.externalId) ? undefined : o.externalId === '3' ? LINK_LONGO : `${LINK_CURTO}${o.externalId}`),
    });
    const t = await preparar({ shopee: adaptadorFalso('shopee', []), aliexpress: ali });
    const g = await t.criarGrupo({ marketplaces: ['aliexpress'], min_sales: 0 });
    const c = await corpo(await t.buscar(g, { quantidade: 10 }));
    expect(t.fila().map((i) => i.external_id).sort()).toEqual(['4', '5', '6']);
    expect(porMotivo(c)).toMatchObject({ link_longo: 3 });
    expect(t.fila().every((i) => String(i.affiliate_url).length <= MAX_CHARS_LINK)).toBe(true);
  });

  it('link.generate recusado: ninguém entra com link longo e o erro aparece na resposta', async () => {
    const todas = [oferta(1, { marketplace: 'aliexpress', affiliateUrl: LINK_LONGO, discountPct: undefined, originalPrice: 20000, price: 10000 })];
    const ali = adaptadorFalso('aliexpress', () => todas, { linksCurtos: () => undefined, erroLinks: 'A AliExpress recusou a assinatura' });
    const t = await preparar({ shopee: adaptadorFalso('shopee', []), aliexpress: ali });
    const g = await t.criarGrupo({ marketplaces: ['aliexpress'], min_sales: 0 });
    const c = await corpo(await t.buscar(g));
    expect(t.fila()).toHaveLength(0);
    expect(porMotivo(c)).toEqual({ link_longo: 1 });
    expect(c.lojas![0]!.avisos.join(' ')).toMatch(/AliExpress recusou a assinatura/);
  });

  it('Shopee (link já curto, sem linksCurtos): link maior que 100 também é descartado', async () => {
    const t = await preparar({ shopee: adaptadorFalso('shopee', [[oferta(1), oferta(2, { affiliateUrl: LINK_LONGO })]]) });
    const c = await corpo(await t.buscar(await t.criarGrupo()));
    expect(t.fila().map((i) => i.external_id)).toEqual(['1']);
    expect(porMotivo(c)).toEqual({ link_longo: 1 });
  });
});

describe('páginas e quantidade', () => {
  it('pagina até juntar candidatos suficientes e para (3 páginas no máximo por palavra)', async () => {
    // 4 aprovadas por página; pede 10 → precisa de 3 páginas
    const pagina = (n: number) => Array.from({ length: 4 }, (_, i) => oferta(`p${n}-${i}`));
    const shopee = adaptadorFalso('shopee', (b) => (b.pagina! <= 5 ? pagina(b.pagina!) : []));
    const t = await preparar({ shopee });
    const g = await t.criarGrupo();
    const c = await corpo(await t.buscar(g, { quantidade: 10 }));
    expect(shopee.buscas.map((b) => b.pagina)).toEqual([1, 2, 3]);
    expect(c.resumo!.entraram).toBe(10);
    expect(c.resumo!.excedentes).toBe(2); // 12 aprovadas, só 10 pedidas
    expect(t.fila()).toHaveLength(10);
  });

  it('para na 1ª página se já bastou', async () => {
    const shopee = adaptadorFalso('shopee', (b) => Array.from({ length: 30 }, (_, i) => oferta(`${b.pagina}-${i}`)));
    const t = await preparar({ shopee });
    await t.buscar(await t.criarGrupo(), { quantidade: 10 });
    expect(shopee.buscas).toHaveLength(1);
  });

  it('com alguma aprovada, para na 3ª página mesmo faltando candidatos', async () => {
    const shopee = adaptadorFalso('shopee', (b) => Array.from({ length: 50 }, (_, i) => oferta(`${b.pagina}-${i}`, { rating: i === 0 ? 4.8 : 1 })));
    const t = await preparar({ shopee });
    const g = await t.criarGrupo({ keywords_required: ['fone'] });
    await t.buscar(g, { quantidade: 50 });
    expect(shopee.buscas.map((b) => b.pagina)).toEqual([1, 2, 3]);
  });

  it('02/11: uma palavra só e NENHUMA aprovada até a 3ª página → vai até a 6ª (teto de chamadas); com várias palavras não', async () => {
    const shopee = adaptadorFalso('shopee', (b) => Array.from({ length: 50 }, (_, i) => oferta(`${b.keyword}-${b.pagina}-${i}`, { rating: 1 })));
    const t = await preparar({ shopee });
    await t.buscar(await t.criarGrupo({ keywords_required: ['fone'] }), { quantidade: 10 });
    expect(shopee.buscas.map((b) => b.pagina)).toEqual([1, 2, 3, 4, 5, 6]);
    shopee.buscas.length = 0;
    await t.buscar(await t.criarGrupo({ keywords_required: ['fone', 'cabo'] }), { quantidade: 10 });
    expect(shopee.buscas.map((b) => [b.keyword, b.pagina])).toEqual([['fone', 1], ['fone', 2], ['fone', 3], ['cabo', 1], ['cabo', 2], ['cabo', 3]]);
  });

  it('02/11: Shopee e AliExpress pedem 50 por página mesmo com meta pequena (antes: 4 → 18, só os 54 primeiros)', async () => {
    const shopee = adaptadorFalso('shopee', (b) => Array.from({ length: 2 }, (_, i) => oferta(`${b.pagina}-${i}`)));
    const t = await preparar({ shopee });
    await t.buscar(await t.criarGrupo(), { quantidade: 10 });
    expect(shopee.buscas.every((b) => b.limite === 50)).toBe(true);
  });

  it('para quando a loja acaba (página vazia ou sem nada novo)', async () => {
    const shopee = adaptadorFalso('shopee', (b) => (b.pagina === 1 ? [oferta(1), oferta(2)] : []));
    const t = await preparar({ shopee });
    await t.buscar(await t.criarGrupo(), { quantidade: 10 });
    expect(shopee.buscas.map((b) => b.pagina)).toEqual([1, 2]);
    const repetida = adaptadorFalso('shopee', () => [oferta(1), oferta(2)]); // a loja devolve sempre a mesma página
    const t2 = await preparar({ shopee: repetida });
    await t2.buscar(await t2.criarGrupo(), { quantidade: 10 });
    expect(repetida.buscas.map((b) => b.pagina)).toEqual([1, 2]);
  });

  it('várias palavras-chave: busca uma por uma até bastar', async () => {
    const shopee = adaptadorFalso('shopee', (b) => [oferta(`${b.keyword}-1`, { title: `${b.keyword} bluetooth` }), oferta(`${b.keyword}-2`, { title: `${b.keyword} gamer` })]);
    const t = await preparar({ shopee });
    const g = await t.criarGrupo({ keywords_required: ['fone', 'headset', 'caixa'] });
    await t.buscar(g, { quantidade: 10 });
    expect([...new Set(shopee.buscas.map((b) => b.keyword))]).toEqual(['fone', 'headset', 'caixa']);
  });

  it('quantidade só 10, 20 ou 50', async () => {
    const t = await preparar({ shopee: adaptadorFalso('shopee', []) });
    const g = await t.criarGrupo();
    expect((await t.buscar(g, { quantidade: 15 })).status).toBe(400);
    expect((await t.buscar(g, { quantidade: 999 })).status).toBe(400);
  });

  it('em "Todos", a quantidade se divide entre as lojas do grupo', async () => {
    const shopee = adaptadorFalso('shopee', () => Array.from({ length: 30 }, (_, i) => oferta(`s${i}`)));
    const ali = adaptadorFalso('aliexpress', () => Array.from({ length: 30 }, (_, i) => oferta(`a${i}`, { marketplace: 'aliexpress', affiliateUrl: LINK_CURTO, discountPct: undefined, originalPrice: 30000, price: 10000 })));
    const t = await preparar({ shopee, aliexpress: ali });
    const g = await t.criarGrupo({ marketplaces: ['shopee', 'aliexpress'] });
    const c = await corpo(await t.buscar(g, { quantidade: 10 }));
    expect(c.lojas!.map((l) => [l.marketplace, l.entraram])).toEqual([['shopee', 5], ['aliexpress', 5]]);
    expect(t.fila()).toHaveLength(10);
  });

  it('escolher UMA loja do grupo busca só nela; loja fora do grupo é recusada', async () => {
    const shopee = adaptadorFalso('shopee', () => [oferta(1)]);
    const ali = adaptadorFalso('aliexpress', () => [oferta(2, { marketplace: 'aliexpress', affiliateUrl: LINK_CURTO, discountPct: undefined, originalPrice: 30000, price: 10000 })]);
    const t = await preparar({ shopee, aliexpress: ali });
    const g = await t.criarGrupo({ marketplaces: ['shopee', 'aliexpress'] });
    await t.buscar(g, { marketplace: 'aliexpress' });
    expect(shopee.buscas).toHaveLength(0);
    expect(ali.buscas.length).toBeGreaterThan(0);
    const so = await t.criarGrupo({ name: 'só shopee' });
    expect((await t.buscar(so, { marketplace: 'aliexpress' })).status).toBe(400);
  });

  it('uma loja com erro não derruba as outras', async () => {
    const shopee = adaptadorFalso('shopee', () => [oferta(1)], { erroNaPagina: 1 });
    const ali = adaptadorFalso('aliexpress', () => [oferta(2, { marketplace: 'aliexpress', affiliateUrl: LINK_CURTO, discountPct: undefined, originalPrice: 30000, price: 10000 })]);
    const t = await preparar({ shopee, aliexpress: ali });
    const g = await t.criarGrupo({ marketplaces: ['shopee', 'aliexpress'] });
    const r = await t.buscar(g);
    expect(r.status).toBe(200);
    const c = await corpo(r);
    expect(c.lojas!.find((l) => l.marketplace === 'shopee')!.erro).toMatch(/limite de chamadas/);
    expect(c.lojas!.find((l) => l.marketplace === 'aliexpress')!.entraram).toBe(1);
  });
});

describe('filtros rápidos', () => {
  const oferecer = () => adaptadorFalso('shopee', () => [oferta('barato', { price: 4000, discountPct: 60 }), oferta('medio', { price: 9000, discountPct: 35 }), oferta('caro', { price: 30000, discountPct: 22 })]);

  async function entrada(filtro: string) {
    const t = await preparar({ shopee: oferecer() });
    const g = await t.criarGrupo();
    await t.buscar(g, { filtro_rapido: filtro });
    return t.fila().map((i) => i.external_id).sort();
  }
  it('sem filtro: só valem as regras do grupo', async () => expect(await entrada('sem')).toEqual(['barato', 'caro', 'medio']));
  it('até R$50', async () => expect(await entrada('ate50')).toEqual(['barato']));
  it('até R$100', async () => expect(await entrada('ate100')).toEqual(['barato', 'medio']));
  it('+30% OFF', async () => expect(await entrada('off30')).toEqual(['barato', 'medio']));
  it('+50% OFF', async () => expect(await entrada('off50')).toEqual(['barato']));
  it('filtro inventado → 400', async () => {
    const t = await preparar({ shopee: oferecer() });
    expect((await t.buscar(await t.criarGrupo(), { filtro_rapido: 'tudo-de-graca' })).status).toBe(400);
  });
});

describe('limites e acesso', () => {
  it('1 busca a cada 10 s por conta', async () => {
    const t = await preparar({ shopee: adaptadorFalso('shopee', []) });
    const g = await t.criarGrupo();
    expect((await t.buscar(g)).status).toBe(200);
    const sem = await t.pedir(A, 'POST', '/search', { group_id: g, quantidade: 10 }); // mesmo instante, sem passar o relógio
    expect(sem.status).toBe(429);
  });

  it('loja desconectada depois de criar o grupo: não busca', async () => {
    const shopee = adaptadorFalso('shopee', () => [oferta(1)]);
    const t = await preparar({ shopee });
    const g = await t.criarGrupo();
    await t.pedir(A, 'DELETE', '/credentials/shopee');
    const r = await t.buscar(g);
    expect(r.status).toBe(400);
    expect((await corpo(r)).erro).toMatch(/Marketplaces/);
    expect(shopee.buscas).toHaveLength(0);
  });

  it('sem login → 401', async () => {
    const t = await preparar({ shopee: adaptadorFalso('shopee', []) });
    expect((await t.pedir(null, 'POST', '/search', { group_id: 'x' })).status).toBe(401);
  });
});

describe('isolamento conta A × conta B na busca', () => {
  let t: Awaited<ReturnType<typeof preparar>>;
  let shopeeA: AdaptadorFalso;
  let gA: string;
  beforeEach(async () => {
    shopeeA = adaptadorFalso('shopee', () => [oferta(1)]);
    t = await preparar({ shopee: shopeeA });
    await conectarLoja(t.pedir, B, 'shopee');
    gA = await t.criarGrupo({}, 'A');
  });

  it('B não busca usando o grupo da A (404, nada gravado, nenhuma chamada à loja)', async () => {
    const antes = shopeeA.buscas.length;
    const r = await t.buscar(gA, {}, B);
    expect(r.status).toBe(404);
    expect(shopeeA.buscas.length).toBe(antes);
    expect(t.fila()).toHaveLength(0);
    expect(t.fila(B.conta)).toHaveLength(0);
  });

  it('o grupo da A não vira da B por account_id/group_id injetados no corpo', async () => {
    const r = await t.pedir(B, 'POST', '/search', { group_id: gA, account_id: A.conta, quantidade: 10 });
    expect(r.status).toBe(404);
  });

  it('a busca da A grava só na conta da A; a fila da B continua vazia', async () => {
    expect((await t.buscar(gA, {}, A)).status).toBe(200);
    expect(t.fila(A.conta)).toHaveLength(1);
    expect(t.fila(B.conta)).toHaveLength(0);
  });

  it('id de grupo que não é uuid → 404 sem erro de banco', async () => {
    expect((await t.buscar('nao-e-uuid')).status).toBe(404);
  });
});
