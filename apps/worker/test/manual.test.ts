// Fase 5 reduzida: Disparo manual por URL (lookup + fila + envio), "pular" na Produção e a garantia de que o que a
// Produção/Editar texto mostram é EXATAMENTE o que o envio manda ao Telegram e ao WhatsApp. Lojas falsas (nada de rede).

import { montarEnvioItem, TEMPLATES_PRONTOS, type LinhaFila, type LinhaGrupo, type Offer } from '@intelligentflow/core';
import { describe, expect, it } from 'vitest';
import { ErroMarketplace } from '../src/marketplaces/tipos';
import { A, B, DESTINO_A, GRUPO_WA_A, INSTANCIA_A, cenario } from './cenario';

const DESTINO_A2 = 'da000000-0000-4000-a000-0000000000a2';
import { adaptadorFalso, conectarLoja, corpoGrupo, LINK_CURTO, LINK_LONGO, modeloDe, oferta } from './ajudas';

type Corpo = Record<string, any>;
const json = async (r: Response) => (await r.json()) as Corpo;

const URL_SHOPEE = 'https://shopee.com.br/product/111/222333?sp_atk=x';
const URL_ALI = 'https://pt.aliexpress.com/item/1005006123456789.html?spm=a2g0o';

function lojas(opcoes: { shopeeNula?: boolean; shopeeErro?: boolean } = {}) {
  const buscados: string[] = [];
  const shopee = adaptadorFalso('shopee', []);
  shopee.buscarPorId = async (_c, id) => {
    buscados.push(`shopee:${id}`);
    if (opcoes.shopeeErro) throw new ErroMarketplace('A Shopee bloqueou por excesso de chamadas.', 'temporario', 'limite');
    if (opcoes.shopeeNula) return null;
    return oferta(id, { marketplace: 'shopee', externalId: id, title: `Fone Bluetooth Original Loja ${modeloDe(id)}`, price: 14990, discountPct: 48, affiliateUrl: 'https://s.shopee.com.br/CurtoLoja', imageUrl: 'https://cf.shopee.com.br/file/loja.jpg' });
  };
  const ali = adaptadorFalso('aliexpress', [], { linksCurtos: () => LINK_CURTO });
  ali.buscarPorId = async (_c, id): Promise<Offer | null> => {
    buscados.push(`aliexpress:${id}`);
    return oferta(id, { marketplace: 'aliexpress', externalId: id, title: `Smartwatch Original Loja ${modeloDe(id)}`, price: 9990, originalPrice: 19990, affiliateUrl: LINK_LONGO, imageUrl: 'https://ae01.alicdn.com/kf/loja.jpg' });
  };
  const semBuscarPorId = adaptadorFalso('mercadolivre', []);
  return { adaptadores: { shopee, aliexpress: ali, mercadolivre: semBuscarPorId }, buscados };
}

async function montar(opcoes: Parameters<typeof lojas>[0] & { whatsapp?: boolean } = {}) {
  const l = lojas(opcoes);
  const c = cenario({ sendPhoto: () => ({ message_id: 11 }), sendMessage: () => ({ message_id: 12 }) } as never, { gruposWa: true, adaptadores: l.adaptadores as never, fetchLinkCurto: async () => new Response(null, { status: 200 }) /* link curto sem Location: nada a seguir */ });
  c.banco.linhas('destinations').push({ id: DESTINO_A2, account_id: A.conta, channel: 'telegram', external_id: '-100112', name: 'Segundo TG da A', active: true, is_admin: true });
  await conectarLoja(c.pedir, A, 'shopee');
  await conectarLoja(c.pedir, A, 'aliexpress');
  if (opcoes.whatsapp) {
    c.canalWa(A.conta)!.status = 'conectado';
    c.evo.criar(INSTANCIA_A, 'open');
  }
  const destinos = opcoes.whatsapp ? [DESTINO_A, GRUPO_WA_A] : [DESTINO_A];
  const novoGrupo = async (extra: Record<string, unknown> = {}) => {
    const r = await c.pedir(A, 'POST', '/groups', corpoGrupo('A', { destination_ids: destinos, ...extra }));
    if (r.status !== 201) throw new Error(`grupo: ${await r.text()}`);
    return (await json(r)).grupo.id as string;
  };
  const gShopee = await novoGrupo({ name: 'Shopee' });
  const gAli = await novoGrupo({ name: 'Ali', marketplaces: ['aliexpress'] });
  const fila = () => c.banco.linhas('queue_items').filter((i) => i.account_id === A.conta) as unknown as LinhaFila[];
  const grupoLinha = (id: string) => c.banco.linhas('dispatch_groups').find((g) => g.id === id) as unknown as LinhaGrupo;
  const tgEnviadas = () => c.tg.chamadas.filter((x) => ['sendPhoto', 'sendMessage'].includes(x.metodo));
  const evoMidia = () => c.evo.chamadas.filter((x) => x.caminho.startsWith('/message/send'));
  return { ...c, ...l, gShopee, gAli, novoGrupo, fila, grupoLinha, tgEnviadas, evoMidia };
}

describe('POST /manual/lookup', () => {
  it('Shopee: URL completa com ?query → rebusca por id (só o itemId) e devolve o item com link curto', async () => {
    const t = await montar();
    const r = await t.pedir(A, 'POST', '/manual/lookup', { url: URL_SHOPEE });
    expect(r.status).toBe(200);
    const { item } = await json(r);
    expect(t.buscados).toEqual(['shopee:222333']);
    expect(item).toMatchObject({ marketplace: 'shopee', external_id: '222333', title: `Fone Bluetooth Original Loja ${modeloDe('222333')}`, price_cents: 14990, affiliate_url: 'https://s.shopee.com.br/CurtoLoja', discount_source: 'informado_loja' });
  });

  it('AliExpress: o link LONGO da loja é trocado pelo curto (linksCurtos), como na busca', async () => {
    const t = await montar();
    const { item } = await json(await t.pedir(A, 'POST', '/manual/lookup', { url: URL_ALI }));
    expect(t.buscados).toEqual(['aliexpress:1005006123456789']);
    expect(item).toMatchObject({ marketplace: 'aliexpress', affiliate_url: LINK_CURTO, price_cents: 9990, original_price_cents: 19990, discount_pct: 50, discount_source: 'calculado' });
  });

  it.each([
    ['link curto da Shopee sem redirecionamento (sem Location)', 'https://s.shopee.com.br/AbCdEf', /ainda não suportado.*endereço completo da página do produto/i],
    ['link curto da AliExpress sem redirecionamento (sem Location)', 'https://a.aliexpress.com/_mAbCdE', /ainda não suportado/i],
    ['loja sem buscarPorId (Mercado Livre)', 'https://www.mercadolivre.com.br/x/p/MLB123', /ainda não suportado/i],
    ['loja desconhecida', 'https://exemplo.com.br/item/1.html', /Não reconheci a loja/],
    ['texto qualquer', 'fone bluetooth', /Endereço inválido/],
  ])('%s → 400 em português, sem chamar a loja', async (_n, url, esperado) => {
    const t = await montar();
    const r = await t.pedir(A, 'POST', '/manual/lookup', { url });
    expect(r.status).toBe(400);
    expect((await json(r)).erro).toMatch(esperado);
    expect(t.buscados).toEqual([]);
  });

  it('loja não conectada na conta: pede para conectar (e a conta B não usa a credencial da A)', async () => {
    const t = await montar();
    const r = await t.pedir(B, 'POST', '/manual/lookup', { url: URL_SHOPEE });
    expect(r.status).toBe(400);
    expect((await json(r)).erro).toContain('Conecte a Shopee');
    expect(t.buscados).toEqual([]);
  });

  it('a loja não devolve o produto → 404; erro temporário da loja → 502 com a mensagem dela', async () => {
    const nula = await montar({ shopeeNula: true });
    expect((await nula.pedir(A, 'POST', '/manual/lookup', { url: URL_SHOPEE })).status).toBe(404);
    const erro = await montar({ shopeeErro: true });
    const r = await erro.pedir(A, 'POST', '/manual/lookup', { url: URL_SHOPEE });
    expect(r.status).toBe(502);
    expect((await json(r)).erro).toContain('excesso de chamadas');
  });

  it('exige login e limita a frequência (3 s por conta)', async () => {
    const t = await montar();
    expect((await t.pedir(null, 'POST', '/manual/lookup', { url: URL_SHOPEE })).status).toBe(401);
    expect((await t.pedir(A, 'POST', '/manual/lookup', { url: URL_SHOPEE })).status).toBe(200);
    expect((await t.pedir(A, 'POST', '/manual/lookup', { url: URL_SHOPEE })).status).toBe(429);
  });
});

describe('POST /manual/queue', () => {
  it('"Colocar na fila": um item por grupo, source disparo_manual, pendente, com o preço da LOJA (não o do navegador), cupom e texto editados', async () => {
    const t = await montar();
    const g2 = await t.novoGrupo({ name: 'Shopee 2' });
    const id1 = crypto.randomUUID();
    const r = await t.pedir(A, 'POST', '/manual/queue', {
      url: URL_SHOPEE,
      itens: [{ group_id: t.gShopee, item_id: id1 }, { group_id: g2 }],
      coupon: '  CUPOM10  ',
      texto: '⚡ {titulo} por {preco}\n{link}',
      price_cents: 1, // o navegador não manda preço: se mandar, é ignorado
      title: 'Preço adulterado',
    });
    expect(r.status).toBe(201);
    const c = await json(r);
    expect(c.enviando).toBe(false);
    const fila = t.fila();
    expect(fila).toHaveLength(2);
    expect(fila.find((i) => i.group_id === t.gShopee)!.id).toBe(id1); // a prévia usa a mesma semente
    for (const i of fila) {
      expect(i).toMatchObject({ source: 'disparo_manual', status: 'pendente', price_cents: 14990, title: `Fone Bluetooth Original Loja ${modeloDe('222333')}`, coupon: 'CUPOM10', custom_text: '⚡ {titulo} por {preco}\n{link}', affiliate_url: 'https://s.shopee.com.br/CurtoLoja' });
    }
    expect(t.tg.chamadas.filter((x) => x.metodo === 'sendMessage' || x.metodo === 'sendPhoto')).toHaveLength(0); // não enviou nada
  });

  it('grupo que não tem a loja do produto, de outra conta ou repetido, ou lista vazia: recusa antes de gastar chamada à loja', async () => {
    const t = await montar();
    const outraLoja = await t.pedir(A, 'POST', '/manual/queue', { url: URL_SHOPEE, itens: [{ group_id: t.gAli }] });
    expect(outraLoja.status).toBe(400);
    expect((await json(outraLoja)).erro).toContain('não inclui Shopee');
    const deB = await t.pedir(B, 'POST', '/manual/queue', { url: URL_SHOPEE, itens: [{ group_id: t.gShopee }] });
    expect(deB.status).toBe(404);
    const repetido = await t.pedir(A, 'POST', '/manual/queue', { url: URL_SHOPEE, itens: [{ group_id: t.gShopee }, { group_id: t.gShopee }] });
    expect(repetido.status).toBe(400);
    const nenhum = await t.pedir(A, 'POST', '/manual/queue', { url: URL_SHOPEE, itens: [] });
    expect(nenhum.status).toBe(400);
    expect(t.fila()).toHaveLength(0);
    expect(t.buscados).toEqual([]);
  });

  it('cupom e texto inválidos são recusados', async () => {
    const t = await montar();
    const base = { url: URL_SHOPEE, itens: [{ group_id: t.gShopee }] };
    expect((await t.pedir(A, 'POST', '/manual/queue', { ...base, coupon: 'x'.repeat(61) })).status).toBe(400);
    expect((await t.pedir(A, 'POST', '/manual/queue', { ...base, coupon: 5 })).status).toBe(400);
    expect((await t.pedir(A, 'POST', '/manual/queue', { ...base, texto: 'x'.repeat(6001) })).status).toBe(400);
    expect((await t.pedir(A, 'POST', '/manual/queue', { ...base, itens: [{ group_id: 'nao-e-uuid' }] })).status).toBe(400);
    expect(t.fila()).toHaveLength(0);
  });

  it('"Disparar agora": 202, cria o item, envia pelo caminho do "Enviar agora" e o Telegram recebe EXATAMENTE a montagem do core', async () => {
    const t = await montar();
    const id = crypto.randomUUID();
    const r = await t.pedir(A, 'POST', '/manual/queue', { url: URL_SHOPEE, itens: [{ group_id: t.gShopee, item_id: id }], coupon: 'CUPOM10', enviar_agora: true });
    expect(r.status).toBe(202);
    expect((await json(r)).enviando).toBe(true);
    await t.aguardarEnvios();
    const item = t.fila()[0]!;
    expect(item).toMatchObject({ id, status: 'enviado', source: 'disparo_manual' });
    const esperado = montarEnvioItem(item, t.grupoLinha(t.gShopee), 'telegram');
    expect(esperado.texto).toContain('CUPOM10');
    const tg = t.tgEnviadas()[0]!.params;
    expect(String(tg.caption ?? tg.text)).toBe(esperado.texto);
    expect(t.banco.linhas('dispatches').filter((d) => d.queue_item_id === id)).toHaveLength(1);
  });

  it('dois grupos em "Disparar agora": os dois saem, em sequência; um segundo pedido enquanto envia leva 409', async () => {
    const t = await montar();
    const g2 = await t.novoGrupo({ name: 'Shopee 2', destination_ids: [DESTINO_A2] });
    const r1 = await t.pedir(A, 'POST', '/manual/queue', { url: URL_SHOPEE, itens: [{ group_id: t.gShopee }, { group_id: g2 }], enviar_agora: true });
    expect(r1.status).toBe(202);
    const r2 = await t.pedir(A, 'POST', '/manual/queue', { url: URL_SHOPEE, itens: [{ group_id: t.gShopee }], enviar_agora: true });
    expect(r2.status).toBe(409);
    await t.aguardarEnvios();
    expect(t.fila().map((i) => i.status)).toEqual(['enviado', 'enviado']);
    // liberou: um novo disparo (outro produto) volta a ser aceito
    expect((await t.pedir(A, 'POST', '/manual/queue', { url: 'https://shopee.com.br/product/111/999', itens: [{ group_id: t.gShopee }], enviar_agora: true })).status).toBe(202);
    await t.aguardarEnvios();
  });
});

describe('POST /queue/:id/pular', () => {
  async function comItem(status = 'pendente') {
    const t = await montar();
    const r = await t.pedir(A, 'POST', '/manual/queue', { url: URL_SHOPEE, itens: [{ group_id: t.gShopee }] });
    const id = (await json(r)).itens[0].id as string;
    (t.banco.linhas('queue_items').find((i) => i.id === id) as any).status = status;
    return { t, id, item: () => t.fila().find((i) => i.id === id)! };
  }

  it('pular tira da vez sem apagar (status pulado) e voltar devolve para pendente', async () => {
    const { t, id, item } = await comItem();
    expect((await t.pedir(A, 'POST', `/queue/${id}/pular`, { pular: true })).status).toBe(200);
    expect(item()).toMatchObject({ status: 'pulado' });
    expect(t.fila()).toHaveLength(1);
    expect((await t.pedir(A, 'POST', `/queue/${id}/pular`, { pular: false })).status).toBe(200);
    expect(item()).toMatchObject({ status: 'pendente', error: null });
  });

  it('não mexe em item enviado ou enviando, nem de outra conta; pedido inválido é 400', async () => {
    for (const status of ['enviado', 'enviando']) {
      const { t, id, item } = await comItem(status);
      expect((await t.pedir(A, 'POST', `/queue/${id}/pular`, { pular: true })).status).toBe(409);
      expect(item().status).toBe(status);
    }
    const { t, id, item } = await comItem();
    expect((await t.pedir(B, 'POST', `/queue/${id}/pular`, { pular: true })).status).toBe(409);
    expect(item().status).toBe('pendente');
    expect((await t.pedir(A, 'POST', `/queue/${id}/pular`, {})).status).toBe(400);
    expect((await t.pedir(A, 'POST', '/queue/nao-e-uuid/pular', { pular: true })).status).toBe(404);
  });

});

describe('o que a Produção mostra é exatamente o que o envio manda (Telegram e WhatsApp)', () => {
  for (const modelo of TEMPLATES_PRONTOS) {
    it(`template "${modelo.nome}": sem edição e com texto editado`, async () => {
      const t = await montar({ whatsapp: true });
      const g = await t.novoGrupo({ name: `G ${modelo.id}`, template: modelo.template, template_preset: modelo.id, extra_texts: { shopee: 'Cupons do dia: abra o app' } });
      for (const [n, texto] of [null, '✏️ Editado: {titulo} por {preco}\n{link}\n---\n🔥 Outra: {titulo}'].entries()) {
        t.tg.chamadas.length = 0;
        t.evo.chamadas.length = 0;
        const id = crypto.randomUUID();
        const r = await t.pedir(A, 'POST', '/manual/queue', { url: `https://shopee.com.br/product/111/${400 + n}`, itens: [{ group_id: g, item_id: id }], texto, coupon: 'CUPOM10', enviar_agora: true });
        expect(r.status).toBe(202);
        await t.aguardarEnvios();
        const item = t.fila().find((i) => i.id === id)!;
        expect(item.status).toBe('enviado');

        // O que a Produção/Editar texto desenham: a MESMA função, com o item e o grupo como estão no banco.
        const preview = (canal: 'telegram' | 'whatsapp') => montarEnvioItem(item, t.grupoLinha(g), canal);
        const tg = t.tgEnviadas()[0]!.params;
        expect(String(tg.caption ?? tg.text)).toBe(preview('telegram').texto);
        const wa = t.evoMidia()[0]!.corpo;
        expect(String(wa.caption ?? wa.text)).toBe(preview('whatsapp').texto);
        // a foto da prévia é a foto que sai
        expect(tg.photo ?? null).toBe(preview('telegram').fotoUrl);
        // o que ficou gravado no Histórico é o mesmo texto
        expect(t.banco.linhas('dispatches').find((d) => d.queue_item_id === id && d.channel === 'telegram')!.rendered_text).toBe(preview('telegram').texto);
        if (texto) expect(preview('telegram').texto).toMatch(/Editado|Outra/); // a variante sorteada pela semente (id do item)
      }
    });
  }

  it('editar o texto DEPOIS de colocar na fila (rota /queue/:id/texto) também sai igual ao preview', async () => {
    const t = await montar({ whatsapp: true });
    const id = crypto.randomUUID();
    await t.pedir(A, 'POST', '/manual/queue', { url: URL_SHOPEE, itens: [{ group_id: t.gShopee, item_id: id }] });
    expect((await t.pedir(A, 'POST', `/queue/${id}/texto`, { texto: '🛒 Revisado na Produção: {titulo} — {preco}\n{link}' })).status).toBe(200);
    const antes = t.fila().find((i) => i.id === id)!;
    const previa = montarEnvioItem(antes, t.grupoLinha(t.gShopee), 'telegram').texto;
    expect((await t.pedir(A, 'POST', `/queue/${id}/send`)).status).toBe(202);
    await t.aguardarEnvios();
    const tg = t.tgEnviadas()[0]!.params;
    expect(String(tg.caption ?? tg.text)).toBe(previa);
    expect(previa).toContain('Revisado na Produção');
  });

  it('com o grupo em "sem foto", a prévia e o envio não levam foto', async () => {
    const t = await montar();
    const g = await t.novoGrupo({ name: 'Sem foto', image_mode: 'nenhuma' });
    const id = crypto.randomUUID();
    await t.pedir(A, 'POST', '/manual/queue', { url: URL_SHOPEE, itens: [{ group_id: g, item_id: id }], enviar_agora: true });
    await t.aguardarEnvios();
    const item = t.fila().find((i) => i.id === id)!;
    expect(montarEnvioItem(item, t.grupoLinha(g), 'telegram').fotoUrl).toBeNull();
    expect(t.tgEnviadas()[0]!.metodo).toBe('sendMessage');
  });
});
