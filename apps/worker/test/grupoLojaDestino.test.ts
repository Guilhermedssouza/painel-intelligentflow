// Fase 4B, Parte C: grupo não perde loja, categorias nem destino em silêncio.
// Cobre: salvar com loja desconectada que já estava no grupo, categorias do ML guardadas com o ML desligado,
// rodada que pula loja desconectada, aviso sem_destino_efetivo e palavras bloqueadas valendo para o Mercado Livre.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tick } from '../src/automacoes/agendador';
import { lojaPronta } from '../src/marketplaces/lojaPronta';
import type { Db } from '../src/db';
import { A, B, DESTINO_A, cenario } from './cenario';
import { adaptadorFalso, conectarLoja, corpoGrupo } from './ajudas';
import { ML_CERTA, mlFalso } from './mlFalso';

const T0 = Date.parse('2026-10-23T13:00:00-03:00');

beforeEach(() => {
  for (const m of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, m).mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

function montar() {
  let relogio = T0;
  const f = mlFalso();
  const shopee = adaptadorFalso('shopee', []);
  const adaptadores = { ...f.adaptadores, shopee };
  const c = cenario({ sendPhoto: () => ({ message_id: 11 }), sendMessage: () => ({ message_id: 12 }) } as never, {
    agora: () => relogio,
    adaptadores,
    esperarRodada: async () => undefined,
  });
  const salvarMl = () => c.pedir(A, 'POST', '/credentials/mercadolivre', { campos: ML_CERTA });
  const grupo = async (extra: Record<string, unknown> = {}) => {
    const r = await c.pedir(A, 'POST', '/groups', corpoGrupo('A', { marketplaces: ['mercadolivre'], min_sales: 0, keywords_required: [], min_discount: 30, destination_ids: [DESTINO_A], max_offers_day: 50, ...extra }));
    if (r.status !== 201) throw new Error(`grupo: ${await r.text()}`);
    return ((await r.json()) as { grupo: { id: string } }).grupo.id;
  };
  const automacao = async (g: string) => {
    const r = await c.pedir(A, 'POST', '/automations', { kind: 'grupo', group_id: g, dispatch_enabled: true, send_whatsapp: false, items_per_round_tg: 3 });
    if (r.status !== 201) throw new Error(`automação: ${await r.text()}`);
    return ((await r.json()) as { automacao: { id: string } }).automacao.id;
  };
  const rodar = (id: string) => c.automacoes.rodar(A.conta, id, 'manual', relogio);
  const rodada = (runId: string) => c.banco.linhas('automation_runs').find((x) => x.id === runId)!;
  const fila = () => c.banco.linhas('queue_items').filter((i) => i.account_id === A.conta);
  return { ...c, f, shopee, adaptadores, salvarMl, grupo, automacao, rodar, rodada, fila, passar: (ms: number) => (relogio += ms), agora: () => relogio };
}

describe('1. loja desconectada não sai do grupo', () => {
  it('salvar o grupo com o ML desconectado que JÁ estava nele funciona; adicionar o ML desconectado a outro grupo, não', async () => {
    const t = montar();
    await conectarLoja(t.pedir, A, 'shopee');
    await t.salvarMl();
    const id = await t.grupo({ marketplaces: ['mercadolivre', 'shopee'], ml_categories: [{ id: 'MLB1055', subs: [] }] });
    await t.pedir(A, 'DELETE', '/credentials/mercadolivre'); // o dono desconectou sem querer

    const salvo = await t.pedir(A, 'POST', `/groups/${id}`, corpoGrupo('A', { marketplaces: ['mercadolivre', 'shopee'], ml_categories: [{ id: 'MLB1055', subs: [] }], name: 'Renomeado' }));
    expect(salvo.status).toBe(200);
    expect(t.banco.linhas('dispatch_groups').find((g) => g.id === id)).toMatchObject({ name: 'Renomeado', marketplaces: ['mercadolivre', 'shopee'], ml_categories: [{ id: 'MLB1055', subs: [] }] });

    // outro grupo (nenhuma loja salva) adicionando o ML desconectado: erro
    const novo = await t.pedir(A, 'POST', '/groups', corpoGrupo('A', { marketplaces: ['mercadolivre', 'shopee'] }));
    expect(novo.status).toBe(400);
    expect(((await novo.json()) as { erro: string }).erro).toMatch(/não conectado: mercadolivre/);
    // grupo existente só com Shopee passando a incluir o ML desconectado: erro
    const outro = await t.grupo({ marketplaces: ['shopee'], name: 'Só Shopee' });
    const add = await t.pedir(A, 'POST', `/groups/${outro}`, corpoGrupo('A', { marketplaces: ['shopee', 'mercadolivre'] }));
    expect(add.status).toBe(400);
  });

  it('grupo só com loja desconectada (nenhuma conectada) continua sendo erro', async () => {
    const t = montar();
    await conectarLoja(t.pedir, A, 'shopee');
    await t.salvarMl();
    const id = await t.grupo({ marketplaces: ['mercadolivre'] });
    await t.pedir(A, 'DELETE', '/credentials/mercadolivre');
    const r = await t.pedir(A, 'POST', `/groups/${id}`, corpoGrupo('A', { marketplaces: ['mercadolivre'] }));
    expect(r.status).toBe(400);
    expect(((await r.json()) as { erro: string }).erro).toMatch(/pelo menos um marketplace conectado/);
  });

  it('lojaPronta devolve nulo para a loja desconectada', async () => {
    const t = montar();
    await t.salvarMl();
    await t.pedir(A, 'DELETE', '/credentials/mercadolivre');
    expect(await lojaPronta(t.banco as unknown as Db, t.chave, t.adaptadores, A.conta, 'mercadolivre')).toBeNull();
  });

  it('rodada: a loja desconectada é pulada com nota, a outra loja segue e a rodada não quebra', async () => {
    const t = montar();
    await conectarLoja(t.pedir, A, 'shopee');
    await t.salvarMl();
    const g = await t.grupo({ marketplaces: ['mercadolivre', 'shopee'] });
    const id = await t.automacao(g);
    await t.pedir(A, 'DELETE', '/credentials/mercadolivre');
    const r = (await t.rodar(id)) as { runId: string };
    const run = t.rodada(r.runId);
    expect(run.status).not.toBe('erro');
    expect(JSON.stringify(run.notes)).toContain('Mercado Livre: desconectada, ficou fora desta rodada.');
    expect(JSON.stringify(run.notes)).not.toContain('Shopee: desconectada');
    expect(t.shopee.buscas.length).toBeGreaterThan(0); // a Shopee foi buscada normalmente
  });
});

describe('2. categorias do ML não somem ao desligar o ML no grupo', () => {
  it('desligar o ML e salvar mantém as categorias; religar mostra as mesmas', async () => {
    const t = montar();
    await conectarLoja(t.pedir, A, 'shopee');
    await t.salvarMl();
    const cats = [{ id: 'MLB1055', subs: [] as string[] }];
    const id = await t.grupo({ marketplaces: ['mercadolivre', 'shopee'], ml_categories: cats });
    const linha = () => t.banco.linhas('dispatch_groups').find((g) => g.id === id)!;
    expect((await t.pedir(A, 'POST', `/groups/${id}`, corpoGrupo('A', { marketplaces: ['shopee'], ml_categories: cats }))).status).toBe(200);
    expect(linha()).toMatchObject({ marketplaces: ['shopee'], ml_categories: cats });
    expect((await t.pedir(A, 'POST', `/groups/${id}`, corpoGrupo('A', { marketplaces: ['shopee', 'mercadolivre'], ml_categories: cats }))).status).toBe(200);
    expect(linha()).toMatchObject({ marketplaces: ['shopee', 'mercadolivre'], ml_categories: cats });
  });
});

describe('3. aviso sem_destino_efetivo', () => {
  function cena() {
    const t = montar();
    const db = t.banco as unknown as Db;
    const rodar = () => tick({ db, agora: () => t.agora(), enfileirarRodada: async () => {} });
    const abertos = (conta = A.conta) => t.banco.linhas('alerts').filter((a) => a.account_id === conta && a.resolved_at == null && a.code === 'sem_destino_efetivo');
    return { ...t, rodar, abertos, db };
  }
  const futuro = () => new Date(T0 + 99 * 3_600_000).toISOString();

  it('automação sem WhatsApp e grupo só com WhatsApp: abre (crítico, uma vez), resolve ao ligar o Telegram; mensagem cita o grupo', async () => {
    const t = cena();
    await conectarLoja(t.pedir, A, 'shopee');
    const wa = '33333333-3333-4333-8333-333333333333';
    t.banco.linhas('destinations').push({ id: wa, account_id: A.conta, channel: 'whatsapp', external_id: 'x@g.us', name: 'WA', active: true });
    const g = await t.grupo({ marketplaces: ['shopee'], name: 'Só WhatsApp', destination_ids: [wa] });
    const a = await t.automacao(g);
    t.banco.linhas('automations').find((x) => x.id === a)!.next_cycle_at = futuro();
    await t.rodar();
    await t.rodar();
    expect(t.abertos()).toHaveLength(1);
    expect(t.abertos()[0]).toMatchObject({ level: 'critico', action_label: 'Ver grupos', action_href: '/grupos' });
    expect(t.abertos()[0]!.message).toContain('o grupo "Só WhatsApp" só tem destino de WhatsApp');
    expect(t.banco.linhas('alerts').filter((x) => x.code === 'sem_destino_efetivo')).toHaveLength(1);

    // liga um canal Telegram ativo ao grupo: resolve sozinho
    t.banco.linhas('dispatch_group_destinations').push({ group_id: g, destination_id: DESTINO_A });
    await t.rodar();
    expect(t.abertos()).toHaveLength(0);
  });

  it('resolve também ao ligar "Enviar no WhatsApp" na automação', async () => {
    const t = cena();
    await conectarLoja(t.pedir, A, 'shopee');
    const wa = '33333333-3333-4333-8333-333333333333';
    t.banco.linhas('destinations').push({ id: wa, account_id: A.conta, channel: 'whatsapp', external_id: 'x@g.us', name: 'WA', active: true });
    const g = await t.grupo({ marketplaces: ['shopee'], destination_ids: [wa] });
    const a = await t.automacao(g);
    const linha = t.banco.linhas('automations').find((x) => x.id === a)!;
    linha.next_cycle_at = futuro();
    await t.rodar();
    expect(t.abertos()).toHaveLength(1);
    linha.send_whatsapp = true;
    await t.rodar();
    expect(t.abertos()).toHaveLength(0);
  });

  it('não abre com a automação pausada ou desligada, nem com Telegram ativo no grupo', async () => {
    const t = cena();
    await conectarLoja(t.pedir, A, 'shopee');
    const wa = '33333333-3333-4333-8333-333333333333';
    t.banco.linhas('destinations').push({ id: wa, account_id: A.conta, channel: 'whatsapp', external_id: 'x@g.us', name: 'WA', active: true });
    const g = await t.grupo({ marketplaces: ['shopee'], destination_ids: [wa] });
    const a = await t.automacao(g);
    const linha = t.banco.linhas('automations').find((x) => x.id === a)!;
    linha.next_cycle_at = futuro();
    linha.paused_at = new Date(T0).toISOString();
    await t.rodar();
    expect(t.abertos()).toHaveLength(0);
    linha.paused_at = null;
    linha.dispatch_enabled = false;
    await t.rodar();
    expect(t.abertos()).toHaveLength(0);

    const g2 = await t.grupo({ marketplaces: ['shopee'], name: 'Com Telegram', destination_ids: [DESTINO_A, wa] });
    const a2 = await t.automacao(g2);
    t.banco.linhas('automations').find((x) => x.id === a2)!.next_cycle_at = futuro();
    await t.rodar();
    expect(t.abertos()).toHaveLength(0);
  });

  it('destino Telegram INATIVO não conta', async () => {
    const t = cena();
    await conectarLoja(t.pedir, A, 'shopee');
    const g = await t.grupo({ marketplaces: ['shopee'], destination_ids: [DESTINO_A] });
    const a = await t.automacao(g);
    t.banco.linhas('automations').find((x) => x.id === a)!.next_cycle_at = futuro();
    t.banco.linhas('destinations').find((d) => d.id === DESTINO_A)!.active = false;
    await t.rodar();
    expect(t.abertos()).toHaveLength(1);
  });

  it('Mix: um grupo com Telegram basta; sem nenhum, abre', async () => {
    const t = cena();
    await conectarLoja(t.pedir, A, 'shopee');
    const wa = '33333333-3333-4333-8333-333333333333';
    t.banco.linhas('destinations').push({ id: wa, account_id: A.conta, channel: 'whatsapp', external_id: 'x@g.us', name: 'WA', active: true });
    const g1 = await t.grupo({ marketplaces: ['shopee'], name: 'G1', destination_ids: [wa] });
    const g2 = await t.grupo({ marketplaces: ['shopee'], name: 'G2', destination_ids: [wa] });
    const r = await t.pedir(A, 'POST', '/automations', { kind: 'mix', group_ids: [g1, g2], mix_marketplaces: ['shopee'], dispatch_enabled: true, send_whatsapp: false, items_per_round_tg: 3 });
    expect(r.status).toBe(201);
    const idMix = ((await r.json()) as { automacao: { id: string } }).automacao.id;
    t.banco.linhas('automations').find((x) => x.id === idMix)!.next_cycle_at = futuro();
    await t.rodar();
    expect(t.abertos()).toHaveLength(1);
    t.banco.linhas('dispatch_group_destinations').push({ group_id: g2, destination_id: DESTINO_A });
    await t.rodar();
    expect(t.abertos()).toHaveLength(0);
  });

  it('conta A nunca abre aviso na conta B', async () => {
    const t = cena();
    await conectarLoja(t.pedir, A, 'shopee');
    t.banco.linhas('accounts').push({ id: A.conta }, { id: B.conta });
    const wa = '33333333-3333-4333-8333-333333333333';
    t.banco.linhas('destinations').push({ id: wa, account_id: A.conta, channel: 'whatsapp', external_id: 'x@g.us', name: 'WA', active: true });
    const g = await t.grupo({ marketplaces: ['shopee'], destination_ids: [wa] });
    const a = await t.automacao(g);
    t.banco.linhas('automations').find((x) => x.id === a)!.next_cycle_at = futuro();
    await t.rodar();
    expect(t.abertos(A.conta)).toHaveLength(1);
    expect(t.abertos(B.conta)).toHaveLength(0);
    // destino Telegram da conta B ligado ao grupo da A (vazamento hipotético) não conta como destino da A
    t.banco.linhas('destinations').push({ id: '44444444-4444-4444-8444-444444444444', account_id: B.conta, channel: 'telegram', external_id: '-1', name: 'TG B', active: true });
    t.banco.linhas('dispatch_group_destinations').push({ group_id: g, destination_id: '44444444-4444-4444-8444-444444444444' });
    await t.rodar();
    expect(t.abertos(A.conta)).toHaveLength(1);
  });
});

describe('4. palavras bloqueadas valem para o Mercado Livre', () => {
  const titulos = (t: ReturnType<typeof montar>) => t.fila().map((i) => String(i.title));

  it('item coletado do ML com palavra bloqueada no título é descartado (grupo SEM palavras obrigatórias)', async () => {
    const t = montar();
    await t.salvarMl();
    const id = await t.automacao(await t.grupo({ keywords_blocked: ['gamer'], keywords_required: [], ml_require_approval: true }));
    const r = (await t.rodar(id)) as { runId: string };
    expect(titulos(t).some((x) => /Gamer/i.test(x))).toBe(false);
    expect(titulos(t).length).toBeGreaterThan(0); // os outros entraram
    const descartes = t.rodada(r.runId).discards as { rotulo: string; total: number }[];
    expect(descartes).toEqual(expect.arrayContaining([expect.objectContaining({ rotulo: 'Palavra bloqueada no título', total: 1 })]));
  });

  it('controle: sem a palavra bloqueada o mesmo item entra na fila', async () => {
    const t = montar();
    await t.salvarMl();
    const id = await t.automacao(await t.grupo({ keywords_blocked: [] }));
    await t.rodar(id);
    expect(titulos(t).some((x) => /Gamer/i.test(x))).toBe(true);
  });

  it('a palavra bloqueada vale sem acento e em qualquer caixa (ex.: eleicao / ELEIÇÃO)', async () => {
    const t = montar();
    await t.salvarMl();
    const id = await t.automacao(await t.grupo({ keywords_blocked: ['FICTÍCIO DOIS', 'fone bluetooth'] }));
    await t.rodar(id);
    expect(titulos(t).some((x) => /Dois|Bluetooth/.test(x))).toBe(false);
    expect(titulos(t).some((x) => /Três/.test(x))).toBe(true);
  });
});
