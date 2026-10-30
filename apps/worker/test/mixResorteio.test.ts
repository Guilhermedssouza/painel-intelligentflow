// Mix: se a loja da vez não manda nenhum post, a rodada tenta as outras do Mix (uma vez cada), grava notas que explicam
// o que houve e, havendo item pendente na fila, a primeira loja já o usa (sem sortear outra).

import { describe, expect, it } from 'vitest';
import { A, DESTINO_A, cenario } from './cenario';
import { adaptadorFalso, conectarLoja, corpoGrupo, oferta } from './ajudas';

const T0 = Date.parse('2026-10-07T10:00:00-03:00');
const H = 3600_000;

async function montar(ofertasShopee: ReturnType<typeof oferta>[], ofertasAli: ReturnType<typeof oferta>[]) {
  const shopee = adaptadorFalso('shopee', [ofertasShopee]);
  const aliexpress = adaptadorFalso('aliexpress', [ofertasAli]);
  const c = cenario(
    { sendPhoto: () => ({ message_id: 11 }), sendMessage: () => ({ message_id: 12 }) } as never,
    { agora: () => T0, aleatorio: () => 0, adaptadores: { shopee, aliexpress }, esperarRodada: async () => {} },
  );
  await conectarLoja(c.pedir, A, 'shopee');
  await conectarLoja(c.pedir, A, 'aliexpress');
  const rg = await c.pedir(A, 'POST', '/groups', corpoGrupo('A', { marketplaces: ['shopee', 'aliexpress'], destination_ids: [DESTINO_A], max_offers_day: 50 }));
  if (rg.status !== 201) throw new Error(`grupo: ${await rg.text()}`);
  const g = ((await rg.json()) as { grupo: { id: string } }).grupo.id;
  const ra = await c.pedir(A, 'POST', '/automations', {
    kind: 'mix',
    group_ids: [g],
    mix_marketplaces: ['shopee', 'aliexpress'],
    dispatch_enabled: true,
    send_whatsapp: false,
    items_per_round_tg: 3,
  });
  if (ra.status !== 201) throw new Error(`automação: ${await ra.text()}`);
  const idAuto = ((await ra.json()) as { automacao: { id: string } }).automacao.id;
  const pendenteNaFila = (marketplace: string) => {
    const id = crypto.randomUUID();
    c.banco.linhas('queue_items').push({
      id,
      account_id: A.conta,
      group_id: g,
      marketplace,
      external_id: `${marketplace}-fila`,
      title: `Fone da fila ${marketplace}`,
      url: 'https://exemplo.test/fila',
      affiliate_url: 'https://exemplo.test/a/fila',
      image_url: null,
      price_cents: 10_000,
      original_price_cents: 20_000,
      discount_pct: 50,
      discount_source: 'calculado',
      ml_catalog: false,
      source: 'automacao',
      status: 'pendente',
      error: null,
      run_id: null,
      created_at: new Date(T0 - H).toISOString(),
    });
    return id;
  };
  const rodar = async () => {
    await c.automacoes.rodar(A.conta, idAuto, 'agenda', T0);
    const runs = c.banco.linhas('automation_runs').filter((r) => r.automation_id === idAuto);
    return runs[runs.length - 1]!;
  };
  const estado = () => c.banco.linhas('automations').find((x) => x.id === idAuto)!.state as { ultima_loja_mix?: string } | null;
  return { ...c, shopee, aliexpress, rodar, estado, pendenteNaFila };
}

describe('Mix: re-sorteio quando a loja da vez não manda nenhum post', () => {
  it('sorteia Shopee (vazia), tenta AliExpress, envia e explica nas notas', async () => {
    const t = await montar([], [oferta(901, { marketplace: 'aliexpress', affiliateUrl: 'https://s.click.aliexpress.com/e/_a901' })]);
    const run = await t.rodar();
    const notas = (run.notes as string[]).join(' | ');
    expect(notas).toContain('Mix: loja sorteada nesta rodada: Shopee.');
    expect(notas).toContain('Mix: Shopee não trouxe nenhum produto, e nenhum post saiu por ela. Tentei AliExpress em seguida.');
    expect(t.shopee.buscas.length).toBeGreaterThan(0);
    expect(t.aliexpress.buscas.length).toBeGreaterThan(0);
    expect((run.sent_tg as number) + (run.sent_wa as number)).toBeGreaterThan(0);
    // a "vez" avança para a loja que mandou, para o rodízio não repetir a Shopee
    expect(t.estado()?.ultima_loja_mix).toBe('aliexpress');
  });

  it('a loja da vez que manda posts encerra a tentativa: a outra nem é buscada', async () => {
    const t = await montar([oferta(801)], [oferta(902, { marketplace: 'aliexpress', affiliateUrl: 'https://s.click.aliexpress.com/e/_a902' })]);
    const run = await t.rodar();
    expect((run.sent_tg as number) + (run.sent_wa as number)).toBeGreaterThan(0);
    expect(t.aliexpress.buscas).toHaveLength(0);
    expect((run.notes as string[]).join(' | ')).not.toContain('Tentei');
    expect(t.estado()?.ultima_loja_mix).toBe('shopee');
  });

  it('sem oferta nova, usa o que já está pendente na fila (sem sortear outra loja)', async () => {
    const t = await montar([], []);
    const id = t.pendenteNaFila('shopee');
    const run = await t.rodar();
    expect(t.banco.linhas('queue_items').find((i) => i.id === id)!.status).toBe('enviado');
    expect(t.aliexpress.buscas).toHaveLength(0);
    expect((run.notes as string[]).join(' | ')).not.toContain('Tentei');
  });

  it('nenhuma loja rende e a fila está vazia: tenta as duas, nada sai e a nota fecha dizendo isso', async () => {
    const t = await montar([], []);
    const run = await t.rodar();
    const notas = (run.notes as string[]).join(' | ');
    expect(notas).toContain('Tentei AliExpress em seguida.');
    expect(notas).toContain('Mix: AliExpress não trouxe nenhum produto, e nenhum post saiu por ela.');
    expect(notas).toContain('Nenhuma das 2 lojas do Mix rendeu e a fila não tinha item pronto: nada saiu nesta rodada.');
    expect((run.sent_tg as number) + (run.sent_wa as number)).toBe(0);
    expect(run.status).toBe('concluida');
  });

  it('a nota diz quantos vieram e por que caíram (descartes só desta loja)', async () => {
    // 3 ofertas da Shopee com poucas vendas (min_sales 20): chegam e são descartadas
    const t = await montar([oferta(701, { sales: 1 }), oferta(702, { sales: 2 }), oferta(703, { sales: 3 })], [oferta(903, { marketplace: 'aliexpress', affiliateUrl: 'https://s.click.aliexpress.com/e/_a903' })]);
    const run = await t.rodar();
    const notas = (run.notes as string[]).join(' | ');
    expect(notas).toMatch(/Mix: Shopee trouxe 3 produtos, 0 entraram na fila; o resto caiu em: .+, e nenhum post saiu por ela\. Tentei AliExpress em seguida\./);
  });
});
