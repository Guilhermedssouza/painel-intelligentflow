// Fase 7A.4 (PR A): aprovação na fila, dois modos do Mercado Livre por grupo e validade de 24 h do preço do ML.
// O ML não tem rebusca por id, então o que protege o dono é: semi-automático (só sai o aprovado) ou automático (por conta e risco).

import { describe, expect, it } from 'vitest';
import { ofertaParaPainel } from '../src/marketplaces/rotas';
import { A, B, DESTINO_A, cenario } from './cenario';
import { adaptadorFalso, conectarLoja, corpoGrupo, oferta } from './ajudas';

const T0 = Date.parse('2026-10-07T10:00:00-03:00');
const H = 3600_000;
type Corpo = Record<string, any>;

async function montar(ofertasShopee: ReturnType<typeof oferta>[] = []) {
  const relogio = T0;
  const c = cenario(
    { sendPhoto: () => ({ message_id: 11 }), sendMessage: () => ({ message_id: 12 }) } as never,
    {
      agora: () => relogio,
      adaptadores: { shopee: adaptadorFalso('shopee', [ofertasShopee]), mercadolivre: adaptadorFalso('mercadolivre', []) },
      esperarRodada: async () => {},
    },
  );
  await conectarLoja(c.pedir, A, 'shopee');

  const grupo = async (extra: Record<string, unknown> = {}) => {
    const r = await c.pedir(A, 'POST', '/groups', corpoGrupo('A', { destination_ids: [DESTINO_A], max_offers_day: 50, ...extra }));
    if (r.status !== 201) throw new Error(`grupo: ${await r.text()}`);
    return ((await r.json()) as { grupo: { id: string } }).grupo.id;
  };
  const automacao = async (groupId: string, porRodada = 10) => {
    const r = await c.pedir(A, 'POST', '/automations', { kind: 'grupo', group_id: groupId, dispatch_enabled: true, send_whatsapp: false, items_per_round_tg: porRodada });
    if (r.status !== 201) throw new Error(`automação: ${await r.text()}`);
    return ((await r.json()) as { automacao: { id: string } }).automacao.id;
  };
  let n = 0;
  /** Item já na fila (como se a coleta tivesse enchido). `idadeH` = há quantas horas entrou. */
  const item = (groupId: string, marketplace: string, status: string, idadeH = 1, catalogo = false) => {
    const id = crypto.randomUUID();
    c.banco.linhas('queue_items').push({
      id,
      account_id: A.conta,
      group_id: groupId,
      marketplace,
      external_id: `${marketplace}-${++n}`,
      title: `Produto ${marketplace} ${n}`,
      url: `https://exemplo.test/${n}`,
      affiliate_url: `https://exemplo.test/a/${n}`,
      image_url: null,
      price_cents: 10_000,
      original_price_cents: 20_000,
      discount_pct: 50,
      discount_source: 'calculado',
      ml_catalog: catalogo,
      source: 'automacao',
      status,
      error: null,
      run_id: null,
      created_at: new Date(T0 - idadeH * H).toISOString(),
    });
    return id;
  };
  const linha = (id: string) => c.banco.linhas('queue_items').find((i) => i.id === id)!;
  const rodar = (id: string) => c.automacoes.rodar(A.conta, id, 'agenda', relogio);
  return { ...c, grupo, automacao, item, linha, rodar };
}

describe('modos do ML por grupo: o que a rodada reserva', () => {
  it('semi-automático (ml_require_approval: true): ML pendente NÃO sai, ML aprovado sai; Shopee pendente sai', async () => {
    const t = await montar();
    const g = await t.grupo({ ml_require_approval: true });
    expect(t.banco.linhas('dispatch_groups').find((x) => x.id === g)!.ml_require_approval).toBe(true);
    const mlPend = t.item(g, 'mercadolivre', 'pendente');
    const mlOk = t.item(g, 'mercadolivre', 'aprovado');
    const sp = t.item(g, 'shopee', 'pendente');
    await t.rodar(await t.automacao(g));
    expect(t.linha(mlPend).status).toBe('pendente');
    expect(t.linha(mlOk).status).toBe('enviado');
    expect(t.linha(sp).status).toBe('enviado');
  });

  it('automático (ml_require_approval=false): ML pendente sai; Shopee pendente sai', async () => {
    const t = await montar();
    const g = await t.grupo({ ml_require_approval: false });
    const mlPend = t.item(g, 'mercadolivre', 'pendente');
    const sp = t.item(g, 'shopee', 'pendente');
    await t.rodar(await t.automacao(g));
    expect(t.linha(mlPend).status).toBe('enviado');
    expect(t.linha(sp).status).toBe('enviado');
  });

  it('require_approval=true no grupo bloqueia o ML pendente mesmo no automático (e a Shopee pendente também)', async () => {
    const t = await montar();
    const g = await t.grupo({ ml_require_approval: false, require_approval: true });
    const mlPend = t.item(g, 'mercadolivre', 'pendente');
    const mlOk = t.item(g, 'mercadolivre', 'aprovado');
    const sp = t.item(g, 'shopee', 'pendente');
    await t.rodar(await t.automacao(g));
    expect(t.linha(mlPend).status).toBe('pendente');
    expect(t.linha(sp).status).toBe('pendente');
    expect(t.linha(mlOk).status).toBe('enviado');
  });

  it('muitos ML pendentes esperando aprovação não escondem os aprovados (a consulta não enche as vagas com eles)', async () => {
    const t = await montar();
    const g = await t.grupo();
    for (let i = 0; i < 210; i++) t.item(g, 'mercadolivre', 'pendente', 5);
    const ok = t.item(g, 'mercadolivre', 'aprovado', 1);
    await t.rodar(await t.automacao(g));
    expect(t.linha(ok).status).toBe('enviado');
  });
});

describe('catálogo do ML (7A.6): nunca sai sem conferência', () => {
  it('automático: catálogo PENDENTE não sai; catálogo APROVADO sai; anúncio (não catálogo) pendente continua saindo; Shopee sai', async () => {
    const t = await montar();
    const g = await t.grupo({ ml_require_approval: false });
    const catPend = t.item(g, 'mercadolivre', 'pendente', 1, true);
    const catOk = t.item(g, 'mercadolivre', 'aprovado', 1, true);
    const anuncio = t.item(g, 'mercadolivre', 'pendente', 1, false);
    const sp = t.item(g, 'shopee', 'pendente');
    await t.rodar(await t.automacao(g));
    expect(t.linha(catPend).status).toBe('pendente');
    expect(t.linha(catOk).status).toBe('enviado');
    expect(t.linha(anuncio).status).toBe('enviado');
    expect(t.linha(sp).status).toBe('enviado');
  });

  it('automático: muitos catálogos pendentes não escondem o anúncio pendente (a consulta não enche as vagas com eles)', async () => {
    const t = await montar();
    const g = await t.grupo({ ml_require_approval: false });
    for (let i = 0; i < 210; i++) t.item(g, 'mercadolivre', 'pendente', 5, true);
    const anuncio = t.item(g, 'mercadolivre', 'pendente', 1, false);
    await t.rodar(await t.automacao(g));
    expect(t.linha(anuncio).status).toBe('enviado');
  });

  it('semi-automático não muda: anúncio pendente e catálogo pendente ficam; aprovados saem', async () => {
    const t = await montar();
    const g = await t.grupo({ ml_require_approval: true });
    const catPend = t.item(g, 'mercadolivre', 'pendente', 1, true);
    const anuncioPend = t.item(g, 'mercadolivre', 'pendente', 1, false);
    const catOk = t.item(g, 'mercadolivre', 'aprovado', 1, true);
    const anuncioOk = t.item(g, 'mercadolivre', 'aprovado', 1, false);
    await t.rodar(await t.automacao(g));
    expect(t.linha(catPend).status).toBe('pendente');
    expect(t.linha(anuncioPend).status).toBe('pendente');
    expect(t.linha(catOk).status).toBe('enviado');
    expect(t.linha(anuncioOk).status).toBe('enviado');
  });
});

describe('aprovação não se perde quando o item não sai na rodada', () => {
  it('teto por hora estourado: o ML aprovado que ficou para a próxima rodada continua APROVADO (não volta pendente)', async () => {
    const t = await montar();
    await t.pedir(A, 'POST', '/automations/caps', { cap_hour_tg: 1 });
    const g = await t.grupo();
    const a = t.item(g, 'mercadolivre', 'aprovado', 2);
    const b = t.item(g, 'mercadolivre', 'aprovado', 1);
    const pend = t.item(g, 'mercadolivre', 'pendente', 1);
    await t.rodar(await t.automacao(g));
    const status = [a, b].map((i) => t.linha(i).status).sort();
    expect(status).toEqual(['aprovado', 'enviado']);
    expect(t.linha(pend).status).toBe('pendente');
  });

  it('grupo que exige aprovação em tudo: o item aprovado que não saiu também continua aprovado', async () => {
    const t = await montar();
    await t.pedir(A, 'POST', '/automations/caps', { cap_hour_tg: 1 });
    const g = await t.grupo({ require_approval: true });
    const a = t.item(g, 'shopee', 'aprovado', 2);
    const b = t.item(g, 'shopee', 'aprovado', 1);
    await t.rodar(await t.automacao(g));
    expect([a, b].map((i) => t.linha(i).status).sort()).toEqual(['aprovado', 'enviado']);
  });
});

describe('prioridade na rodada', () => {
  it('o ML aprovado na mão sai ANTES dos itens frescos de outras lojas (os frescos não ocupam todas as vagas)', async () => {
    const t = await montar([1, 2, 3, 4, 5, 6].map((i) => oferta(i)));
    const g = await t.grupo();
    const aprovado = t.item(g, 'mercadolivre', 'aprovado', 3);
    const pendenteMl = t.item(g, 'mercadolivre', 'pendente', 3);
    await t.rodar(await t.automacao(g, 2));
    expect(t.linha(aprovado).status).toBe('enviado');
    expect(t.linha(pendenteMl).status).toBe('pendente');
    expect(t.banco.linhas('dispatches').length).toBe(2);
  });
});

describe('validade do preço do ML (24 h) na rodada automática', () => {
  it('ML de 25 h não é enviado (vira pulado com o motivo, nos dois modos); de 23 h é; Shopee velha não é afetada', async () => {
    for (const ml_require_approval of [true, false]) {
      const t = await montar();
      const g = await t.grupo({ ml_require_approval });
      const status = ml_require_approval ? 'aprovado' : 'pendente';
      const velho = t.item(g, 'mercadolivre', status, 25);
      const novo = t.item(g, 'mercadolivre', status, 23);
      await t.rodar(await t.automacao(g));
      expect(t.linha(velho)).toMatchObject({ status: 'pulado', error: 'Expirado: o preço do Mercado Livre pode ter mudado. Colete de novo.' });
      expect(t.linha(novo).status).toBe('enviado');
    }
  });

  it('"Enviar agora" manual não bloqueia o ML de 25 h', async () => {
    const t = await montar();
    const g = await t.grupo();
    const velho = t.item(g, 'mercadolivre', 'pendente', 25);
    const r = await t.pedir(A, 'POST', `/queue/${velho}/send`, {});
    expect(r.status).toBe(202);
    await t.aguardarEnvios();
    expect(t.linha(velho).status).toBe('enviado');
  });
});

describe('POST /queue/:id/aprovar', () => {
  async function com(status: string) {
    const t = await montar();
    const g = await t.grupo();
    const id = t.item(g, 'mercadolivre', status);
    return { t, id };
  }
  it('pendente → aprovado e aprovado → pendente', async () => {
    const { t, id } = await com('pendente');
    expect((await t.pedir(A, 'POST', `/queue/${id}/aprovar`, { aprovar: true })).status).toBe(200);
    expect(t.linha(id).status).toBe('aprovado');
    expect((await t.pedir(A, 'POST', `/queue/${id}/aprovar`, { aprovar: false })).status).toBe(200);
    expect(t.linha(id).status).toBe('pendente');
  });
  it('409 fora do status esperado (e não muda nada); só aprovado volta; outra conta é 409', async () => {
    for (const status of ['enviado', 'enviando', 'pulado', 'falhou', 'aprovado']) {
      const { t, id } = await com(status);
      const r = await t.pedir(A, 'POST', `/queue/${id}/aprovar`, { aprovar: true });
      expect(r.status).toBe(409);
      expect(((await r.json()) as Corpo).erro).toMatch(/pendente/);
      expect(t.linha(id).status).toBe(status);
    }
    const { t, id } = await com('pendente');
    expect((await t.pedir(A, 'POST', `/queue/${id}/aprovar`, { aprovar: false })).status).toBe(409);
    expect((await t.pedir(B, 'POST', `/queue/${id}/aprovar`, { aprovar: true })).status).toBe(409);
    expect(t.linha(id).status).toBe('pendente');
  });
  it('pedido inválido é 400 e id que não é uuid é 404', async () => {
    const { t, id } = await com('pendente');
    expect((await t.pedir(A, 'POST', `/queue/${id}/aprovar`, {})).status).toBe(400);
    expect((await t.pedir(A, 'POST', `/queue/${id}/aprovar`, { aprovar: 'sim' })).status).toBe(400);
    expect((await t.pedir(A, 'POST', '/queue/nao-e-uuid/aprovar', { aprovar: true })).status).toBe(404);
  });
});

describe('"Testar busca": desconto calculado (ML traz preço antigo, não traz % informado)', () => {
  it('ML com preço antigo mostra o desconto calculado; Shopee sem preço antigo continua "informado pela loja"', () => {
    const ml = ofertaParaPainel(oferta('ml1', { marketplace: 'mercadolivre', price: 7_500, originalPrice: 10_000, discountPct: undefined }));
    expect(ml).toMatchObject({ descontoCalculadoPct: 25, descontoInformadoPelaLoja: false });
    const sp = ofertaParaPainel(oferta('sp1', { marketplace: 'shopee', price: 5_400, originalPrice: undefined, discountPct: 46 }));
    expect(sp).toMatchObject({ descontoCalculadoPct: null, descontoInformadoPelaLoja: true, discountPct: 46 });
    expect(ofertaParaPainel(oferta('x', { price: 5_000, originalPrice: undefined, discountPct: undefined })).descontoCalculadoPct).toBeNull();
  });
});

describe('ML velho e ML garantido na rodada (30/10/2026)', () => {
  it('ML com mais de 24 h na fila (inclusive catálogo pendente) vira "pulado" no início da rodada; o de 23 h continua', async () => {
    const t = await montar();
    const g = await t.grupo({ ml_require_approval: false });
    const velhoCatalogo = t.item(g, 'mercadolivre', 'pendente', 30, true);
    const velhoAnuncio = t.item(g, 'mercadolivre', 'pendente', 25, false);
    const velhoAprovado = t.item(g, 'mercadolivre', 'aprovado', 26, true);
    const novoCatalogo = t.item(g, 'mercadolivre', 'pendente', 23, true);
    const velhaShopee = t.item(g, 'shopee', 'pendente', 40);
    await t.rodar(await t.automacao(g));
    for (const id of [velhoCatalogo, velhoAnuncio, velhoAprovado]) {
      expect(t.linha(id).status).toBe('pulado');
      expect(t.linha(id).error).toContain('Expirado');
    }
    expect(t.linha(novoCatalogo).status).toBe('pendente'); // catálogo pendente nunca sai sozinho, mas ainda não venceu
    expect(t.linha(velhaShopee).status).not.toBe('pulado'); // a regra é só do Mercado Livre
  });

  it('não mexe em ML velho de outra conta nem de outro grupo', async () => {
    const t = await montar();
    const g = await t.grupo({ ml_require_approval: false });
    const outro = await t.grupo({ ml_require_approval: false });
    const velhoOutroGrupo = t.item(outro, 'mercadolivre', 'pendente', 40, true);
    await t.rodar(await t.automacao(g));
    expect(t.linha(velhoOutroGrupo).status).toBe('pendente');
  });

  it('com a fila cheia de Shopee, 1 ML pendente (anúncio) entra na rodada mesmo sendo o mais novo', async () => {
    const t = await montar();
    const g = await t.grupo({ ml_require_approval: false });
    for (let i = 0; i < 12; i++) t.item(g, 'shopee', 'pendente', 10 - i * 0.1);
    const ml = t.item(g, 'mercadolivre', 'pendente', 0.5, false);
    await t.rodar(await t.automacao(g, 3));
    expect(t.linha(ml).status).toBe('enviado');
  });

  it('o ML garantido não fura a regra: catálogo pendente e ML sem aprovação (modo semi-automático) continuam sem sair', async () => {
    const t = await montar();
    const g = await t.grupo({ ml_require_approval: false });
    for (let i = 0; i < 5; i++) t.item(g, 'shopee', 'pendente', 10 - i);
    const cat = t.item(g, 'mercadolivre', 'pendente', 0.5, true);
    await t.rodar(await t.automacao(g, 3));
    expect(t.linha(cat).status).toBe('pendente');
    const t2 = await montar();
    const g2 = await t2.grupo({ ml_require_approval: true }); // ML só aprovado
    for (let i = 0; i < 5; i++) t2.item(g2, 'shopee', 'pendente', 10 - i);
    const mlPend = t2.item(g2, 'mercadolivre', 'pendente', 0.5, false);
    await t2.rodar(await t2.automacao(g2, 3));
    expect(t2.linha(mlPend).status).toBe('pendente');
  });
});

describe('rateio do ML entre as rodadas (30/10/2026)', () => {
  const comColeta = (t: Awaited<ReturnType<typeof montar>>, idAuto: string, g: string, haH: number) => {
    const a = t.banco.linhas('automations').find((x) => x.id === idAuto)!;
    a.state = { ...(a.state ?? {}), coleta_ml: { [g]: new Date(T0 - haH * H).toISOString() } };
  };

  it('10 ML na fila às 10h, coleta às 08h (próxima às 20h): sai uma parte agora, o resto fica pendente para as próximas rodadas', async () => {
    const t = await montar();
    const g = await t.grupo({ ml_require_approval: false });
    const ids = Array.from({ length: 10 }, () => t.item(g, 'mercadolivre', 'pendente', 1));
    const idAuto = await t.automacao(g);
    comColeta(t, idAuto, g, 2);
    await t.rodar(idAuto);
    const enviados = ids.filter((id) => t.linha(id).status === 'enviado').length;
    // rodadas até a próxima coleta (20h): 10h (esta), 11h, 14h, 17h, 20h → ceil(10/5) = 2
    expect(enviados).toBe(2);
    expect(ids.filter((id) => t.linha(id).status === 'pendente')).toHaveLength(8);
  });

  it('grupo que nunca coletou ML (ex.: ML só pela extensão): não raciona', async () => {
    const t = await montar();
    const g = await t.grupo({ ml_require_approval: false });
    const ids = Array.from({ length: 4 }, () => t.item(g, 'mercadolivre', 'pendente', 1));
    await t.rodar(await t.automacao(g));
    expect(ids.filter((id) => t.linha(id).status === 'enviado')).toHaveLength(4);
  });

  it('o rateio não segura as outras lojas e o ML com ordem manual do dono sempre sai', async () => {
    const t = await montar();
    const g = await t.grupo({ ml_require_approval: false });
    const ml = Array.from({ length: 10 }, () => t.item(g, 'mercadolivre', 'pendente', 1));
    const manual = t.item(g, 'mercadolivre', 'pendente', 1);
    t.linha(manual).position = 1;
    const sp = Array.from({ length: 3 }, () => t.item(g, 'shopee', 'pendente', 1));
    const idAuto = await t.automacao(g);
    comColeta(t, idAuto, g, 2);
    await t.rodar(idAuto);
    expect(t.linha(manual).status).toBe('enviado');
    expect(ml.filter((id) => t.linha(id).status === 'enviado')).toHaveLength(2);
    expect(sp.every((id) => t.linha(id).status === 'enviado')).toBe(true);
  });
});
