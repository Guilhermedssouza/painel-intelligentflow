// Extensão do Chrome: produto do Mercado Livre com os dados lidos da página (preço da página, link gerado no worker).

import type { Offer } from '@intelligentflow/core';
import { describe, expect, it } from 'vitest';
import { A, B, DESTINO_A, cenario } from './cenario';
import { adaptadorFalso, corpoGrupo } from './ajudas';

type Corpo = Record<string, any>;
const json = async (r: Response) => (await r.json()) as Corpo;

const URL_CAT = 'https://www.mercadolivre.com.br/jogo-de-panelas-ceramico-triplo-inducao-vitrex-ecoglid-5-pecas-cor-baunilha/p/MLB67003545';
const LINK_ML = 'https://meli.la/2P3VMUG';
const pagina = (extra: Record<string, unknown> = {}) => ({
  url: `${URL_CAT}?searchVariation=1`,
  titulo: 'Jogo De Panelas Cerâmico Triplo Indução Vitrex Ecoglid 5 Peças',
  imagem: 'https://http2.mlstatic.com/D_NQ_NP_880380-MLA112602247810_062026-O.webp',
  precos: ['Antes: 699 reales', '275 reales con 08 centavos', '299 reales'],
  textoPreco: 'R$ 699 R$ 275 , 08 60% OFF no Pix ou Saldo no Mercado Pago ou R$ 299 em outros meios',
  metaPreco: '275.08',
  ...extra,
});

async function montar(opcoes: { semMl?: boolean } = {}) {
  const linksPedidos: string[] = [];
  const ml = adaptadorFalso('mercadolivre', []);
  ml.affiliateLink = async (_c, o: Offer) => {
    linksPedidos.push(o.url);
    return LINK_ML;
  };
  const c = cenario({ sendPhoto: () => ({ message_id: 11 }), sendMessage: () => ({ message_id: 12 }) } as never, { adaptadores: { mercadolivre: ml } as never });
  const r = await c.pedir(A, 'POST', '/credentials/mercadolivre', { campos: { cookie: 'x=1', csrf_token: 'tokenficticio123' } });
  if (r.status !== 200) throw new Error(`ml: ${await r.text()}`);
  const rg = await c.pedir(A, 'POST', '/groups', corpoGrupo('A', { name: 'ML', marketplaces: ['mercadolivre'], destination_ids: [DESTINO_A] }));
  if (rg.status !== 201) throw new Error(`grupo: ${await rg.text()}`);
  const gMl = (await json(rg)).grupo.id as string;
  // "Desconectou" depois de criar o grupo
  if (opcoes.semMl) for (const l of c.banco.linhas('marketplace_credentials')) if (l.account_id === A.conta && l.marketplace === 'mercadolivre') l.status = 'desconectado';
  const fila = () => c.banco.linhas('queue_items').filter((i) => i.account_id === A.conta);
  return { ...c, gMl, fila, linksPedidos };
}

describe('extensão: Mercado Livre pela página', () => {
  it('lookup: preço da página (Pix + outros meios), catálogo marcado, link gerado no worker com o endereço limpo', async () => {
    const t = await montar();
    const r = await t.pedir(A, 'POST', '/manual/lookup', { url: `${URL_CAT}?searchVariation=1`, pagina: pagina(), origem: 'extensao' });
    expect(r.status).toBe(200);
    expect((await json(r)).item).toMatchObject({
      marketplace: 'mercadolivre',
      external_id: 'MLB67003545',
      url: URL_CAT,
      affiliate_url: LINK_ML,
      price_cents: 29900,
      original_price_cents: 69900,
      price_condition: 'pix',
      conditional_price_cents: 27508,
      ml_catalog: true,
      origin: 'extensão',
    });
    expect(t.linksPedidos).toEqual([URL_CAT]);
  });

  it('fila: item com origem "extensao"; enviar agora sai pelo caminho normal', async () => {
    const t = await montar();
    const r = await t.pedir(A, 'POST', '/manual/queue', { url: URL_CAT, pagina: pagina(), origem: 'extensao', itens: [{ group_id: t.gMl }], enviar_agora: true });
    expect(r.status).toBe(202);
    await t.aguardarEnvios();
    expect(t.fila()).toEqual([expect.objectContaining({ source: 'extensao', marketplace: 'mercadolivre', price_cents: 29900, status: 'enviado' })]);
  });

  it('página de outro produto, preço inconsistente ou foto fora do ML: 400 e nada na fila', async () => {
    const t = await montar();
    const outro = 'https://www.mercadolivre.com.br/outra-coisa/p/MLB11111111';
    expect((await t.pedir(A, 'POST', '/manual/queue', { url: outro, pagina: pagina(), itens: [{ group_id: t.gMl }] })).status).toBe(400);
    expect((await t.pedir(A, 'POST', '/manual/queue', { url: URL_CAT, pagina: pagina({ metaPreco: '1.00' }), itens: [{ group_id: t.gMl }] })).status).toBe(400);
    expect((await t.pedir(A, 'POST', '/manual/queue', { url: URL_CAT, pagina: pagina({ imagem: 'https://golpe.example/a.jpg' }), itens: [{ group_id: t.gMl }] })).status).toBe(400);
    expect(t.fila()).toHaveLength(0);
    expect(t.linksPedidos).toHaveLength(0);
  });

  it('endereço do ML colado no Disparar (sem página): explica que é pela extensão', async () => {
    const t = await montar();
    const r = await t.pedir(A, 'POST', '/manual/lookup', { url: URL_CAT });
    expect(r.status).toBe(400);
    expect((await json(r)).erro).toMatch(/extensão do Chrome/);
  });

  it('ML não conectado: 400 com o motivo; origem inválida: 400', async () => {
    const t = await montar({ semMl: true });
    const r = await t.pedir(A, 'POST', '/manual/lookup', { url: URL_CAT, pagina: pagina() });
    expect(r.status).toBe(400);
    expect((await json(r)).erro).toMatch(/Conecte o Mercado Livre/);
    expect((await t.pedir(A, 'POST', '/manual/queue', { url: URL_CAT, pagina: pagina(), origem: 'hacker', itens: [{ group_id: t.gMl }] })).status).toBe(400);
  });

  it('a conta B não usa o grupo nem a sessão do ML da A', async () => {
    const t = await montar();
    expect((await t.pedir(B, 'POST', '/manual/queue', { url: URL_CAT, pagina: pagina(), itens: [{ group_id: t.gMl }] })).status).toBe(404);
    expect((await t.pedir(B, 'POST', '/manual/lookup', { url: URL_CAT, pagina: pagina() })).status).toBe(400);
    expect(t.linksPedidos).toHaveLength(0);
  });
});
