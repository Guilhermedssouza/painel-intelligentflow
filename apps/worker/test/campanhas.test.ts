// Item 3 — Campanhas sem Meta (rotas). Os nomes dos testes citam o critério de aceite (docs/03-FASES.md).
import { MAX_CAMPANHAS_POR_CONTA, MAX_LANCAMENTOS_POR_CAMPANHA } from '@intelligentflow/core';
import { describe, expect, it } from 'vitest';
import { A, B, cenario, DESTINO_A, GRUPO_WA_A, GRUPO_WA_B } from './cenario';

/** Instante a partir da hora de Brasília. */
const brt = (dia: string, hora: string) => new Date(`${dia}T${hora}-03:00`).toISOString();
const AGORA = Date.parse(brt('2026-11-20', '12:00:00'));
const OUTRO_GRUPO_A = 'dc000000-0000-4000-a000-000000000009';

type Json = Record<string, any>;

async function mundo(opcoes: Parameters<typeof cenario>[1] = {}) {
  let agora = AGORA;
  const t = cenario({}, { gruposWa: true, linksHost: 'go.exemplo.invalid', agora: () => agora, ...opcoes });
  t.banco.linhas('destinations').push({ id: OUTRO_GRUPO_A, account_id: A.conta, channel: 'whatsapp', external_id: '120363000000000009@g.us', name: 'Segundo WA da A', active: true });
  const json = async (quem: typeof A | null, metodo: string, caminho: string, corpo?: unknown) => {
    const r = await t.pedir(quem, metodo, caminho, corpo);
    return { status: r.status, corpo: (await r.json()) as Json };
  };
  const criarLink = async (quem: typeof A, slug: string) => (await json(quem, 'POST', '/links', { name: slug, slug, targets: [{ type: 'url', url: 'https://chat.whatsapp.com/AbCdEfGhIjKlMnOpQrStUv' }] })).corpo.link.id as string;
  const linkA = await criarLink(A, 'campanha-a');
  const linkB = await criarLink(B, 'campanha-b');
  const base = (extra: Json = {}) => ({ name: 'Black Friday', smart_link_id: linkA, destination_ids: [GRUPO_WA_A], starts_on: '2026-11-10', ends_on: '2026-11-12', ...extra });
  const criar = async (extra: Json = {}, quem = A) => json(quem, 'POST', '/campanhas', quem === B ? { ...base({ smart_link_id: linkB, destination_ids: [GRUPO_WA_B] }), ...extra } : base(extra));
  const clique = (linkId: string, em: string, extra: Json = {}) => t.banco.linhas('link_clicks').push({ id: Math.random(), link_id: linkId, clicked_at: em, kind: 'visita', device: 'mobile', utm: null, ...extra });
  const evento = (destino: string, em: string, extra: Json = {}) =>
    t.banco.linhas('group_member_events').push({ id: Math.random(), account_id: destino === GRUPO_WA_B ? B.conta : A.conta, destination_id: destino, action: 'entrou', participant_hash: 'h', at: em, ...extra });
  return { ...t, json, criarLink, linkA, linkB, base, criar, clique, evento, definirAgora: (ms: number) => void (agora = ms) };
}

describe('R1 — vínculos têm de ser da conta', () => {
  it('cria com link e grupo de WhatsApp da conta; grava com a conta do token', async () => {
    const t = await mundo();
    const r = await t.criar({ account_id: B.conta });
    expect(r.status).toBe(201);
    expect(t.banco.linhas('campaigns')).toHaveLength(1);
    expect(t.banco.linhas('campaigns')[0]).toMatchObject({ account_id: A.conta, name: 'Black Friday', smart_link_id: t.linkA, destination_ids: [GRUPO_WA_A], starts_on: '2026-11-10', ends_on: '2026-11-12' });
  });

  it('recusa link de outra conta, grupo de outra conta e destino de Telegram, sem gravar', async () => {
    const t = await mundo();
    for (const extra of [{ smart_link_id: t.linkB }, { destination_ids: [GRUPO_WA_B] }, { destination_ids: [GRUPO_WA_A, GRUPO_WA_B] }, { destination_ids: [DESTINO_A] }, { smart_link_id: '99999999-9999-4999-8999-999999999999' }]) {
      const r = await t.criar(extra);
      expect(r.status, JSON.stringify(extra)).toBe(400);
      expect(r.corpo.erro).toMatch(/não encontrado/);
    }
    expect(t.banco.linhas('campaigns')).toHaveLength(0);
  });

  it('editar também confere: não dá para trocar para o link ou o grupo de outra conta', async () => {
    const t = await mundo();
    const id = (await t.criar()).corpo.campanha.id;
    expect((await t.json(A, 'POST', `/campanhas/${id}`, t.base({ smart_link_id: t.linkB }))).status).toBe(400);
    expect((await t.json(A, 'POST', `/campanhas/${id}`, t.base({ destination_ids: [GRUPO_WA_B] }))).status).toBe(400);
    expect(t.banco.linhas('campaigns')[0]).toMatchObject({ smart_link_id: t.linkA, destination_ids: [GRUPO_WA_A] });
    const ok = await t.json(A, 'POST', `/campanhas/${id}`, t.base({ name: 'Novo nome', destination_ids: [GRUPO_WA_A, OUTRO_GRUPO_A] }));
    expect(ok.status).toBe(200);
    expect(t.banco.linhas('campaigns')[0]).toMatchObject({ name: 'Novo nome', destination_ids: [GRUPO_WA_A, OUTRO_GRUPO_A] });
  });

  it('dados ruins: 400 com o motivo', async () => {
    const t = await mundo();
    expect((await t.criar({ name: '' })).status).toBe(400);
    expect((await t.criar({ ends_on: '2026-11-01' })).corpo.erro).toContain('antes');
    expect((await t.pedir(A, 'POST', '/campanhas', undefined)).status).toBe(400);
  });
});

describe('R2 — cliques: só visita do link vinculado, na janela; botão separado', () => {
  it('conta visita de gente; robô, botão, outro link e fora da janela ficam fora', async () => {
    const t = await mundo();
    const id = (await t.criar()).corpo.campanha.id;
    const outroLink = await t.criarLink(A, 'outro-link');
    t.clique(t.linkA, brt('2026-11-10', '00:00:00'));
    t.clique(t.linkA, brt('2026-11-11', '15:00:00'));
    t.clique(t.linkA, brt('2026-11-12', '23:59:59'));
    t.clique(t.linkA, brt('2026-11-11', '15:00:00'), { device: 'bot' });
    t.clique(t.linkA, brt('2026-11-11', '15:01:00'), { kind: 'botao' });
    t.clique(t.linkA, brt('2026-11-11', '15:02:00'), { kind: 'botao' });
    t.clique(t.linkA, brt('2026-11-11', '15:02:00'), { kind: 'botao', device: 'bot' });
    t.clique(t.linkA, brt('2026-11-09', '23:59:59'));
    t.clique(t.linkA, brt('2026-11-13', '00:00:00'));
    t.clique(t.linkA, brt('2026-11-13', '00:00:00'), { kind: 'botao' });
    t.clique(outroLink, brt('2026-11-11', '15:00:00'));
    t.clique(t.linkB, brt('2026-11-11', '15:00:00'));
    const d = (await t.json(A, 'GET', `/campanhas/${id}`)).corpo;
    expect(d.resumo.visitas).toBe(3);
    expect(d.resumo.botao).toBe(2);
    expect(d.resumo.serie.map((p: Json) => [p.dia, p.visitas, p.botao])).toEqual([['2026-11-10', 1, 0], ['2026-11-11', 1, 2], ['2026-11-12', 1, 0]]);
    const lista = (await t.json(A, 'GET', '/campanhas')).corpo.campanhas[0];
    expect(lista.resumo).toMatchObject({ visitas: 3, botao: 2 });
    expect(lista.resumo.serie).toBeUndefined();
  });
});

describe('R3 — entradas: só "entrou" dos grupos vinculados, na janela', () => {
  it('saída, outro grupo, outra conta e fora da janela ficam fora', async () => {
    const t = await mundo();
    const id = (await t.criar()).corpo.campanha.id;
    t.evento(GRUPO_WA_A, brt('2026-11-10', '00:00:00'));
    t.evento(GRUPO_WA_A, brt('2026-11-12', '23:59:59'));
    t.evento(GRUPO_WA_A, brt('2026-11-11', '10:00:00'), { action: 'saiu' });
    t.evento(GRUPO_WA_A, brt('2026-11-11', '10:00:00'), { action: 'removido' });
    t.evento(GRUPO_WA_A, brt('2026-11-09', '23:59:59'));
    t.evento(GRUPO_WA_A, brt('2026-11-13', '00:00:00'));
    t.evento(OUTRO_GRUPO_A, brt('2026-11-11', '10:00:00'));
    t.evento(GRUPO_WA_B, brt('2026-11-11', '10:00:00'));
    const d = (await t.json(A, 'GET', `/campanhas/${id}`)).corpo;
    expect(d.resumo.entradas).toBe(2);
    expect(d.resumo.serie.map((p: Json) => p.entradas)).toEqual([1, 0, 1]);
  });

  it('dois grupos vinculados somam', async () => {
    const t = await mundo();
    const id = (await t.criar({ destination_ids: [GRUPO_WA_A, OUTRO_GRUPO_A] })).corpo.campanha.id;
    t.evento(GRUPO_WA_A, brt('2026-11-11', '10:00:00'));
    t.evento(OUTRO_GRUPO_A, brt('2026-11-11', '11:00:00'));
    expect((await t.json(A, 'GET', `/campanhas/${id}`)).corpo.resumo.entradas).toBe(2);
  });

  it('custo por entrada = gasto ÷ entradas; sem entradas vem null com o motivo', async () => {
    const t = await mundo();
    const id = (await t.criar()).corpo.campanha.id;
    await t.json(A, 'POST', `/campanhas/${id}/gastos`, { amount_cents: 1000 });
    let d = (await t.json(A, 'GET', `/campanhas/${id}`)).corpo;
    expect(d.resumo).toMatchObject({ gasto_centavos: 1000, entradas: 0, custo_por_entrada_centavos: null, motivo_sem_custo: 'sem_entradas' });
    for (const h of ['10:00:00', '11:00:00', '12:00:00']) t.evento(GRUPO_WA_A, brt('2026-11-11', h));
    d = (await t.json(A, 'GET', `/campanhas/${id}`)).corpo;
    expect(d.resumo).toMatchObject({ gasto_centavos: 1000, entradas: 3, custo_por_entrada_centavos: 333, motivo_sem_custo: null });
    expect((await t.json(A, 'GET', '/campanhas')).corpo.campanhas[0].resumo).toMatchObject({ entradas: 3, custo_por_entrada_centavos: 333 });
  });
});

describe('R4 — lançar gasto', () => {
  it('grava inteiro em centavos, com ou sem dia, na conta do token; apagar remove', async () => {
    const t = await mundo();
    const id = (await t.criar()).corpo.campanha.id;
    const semDia = await t.json(A, 'POST', `/campanhas/${id}/gastos`, { amount_cents: 1234, account_id: B.conta });
    expect(semDia.status).toBe(201);
    await t.json(A, 'POST', `/campanhas/${id}/gastos`, { amount_cents: 500, day: '2026-11-11' });
    expect(t.banco.linhas('campaign_spend').map((g) => [g.account_id, g.campaign_id, g.day, g.amount_cents])).toEqual([[A.conta, id, null, 1234], [A.conta, id, '2026-11-11', 500]]);
    let d = (await t.json(A, 'GET', `/campanhas/${id}`)).corpo;
    expect(d.resumo.gasto_centavos).toBe(1734);
    expect(d.resumo.custo_diario).toBe(false);
    expect(d.gastos).toHaveLength(2);
    expect((await t.json(A, 'DELETE', `/campanhas/${id}/gastos/${semDia.corpo.gasto.id}`)).status).toBe(200);
    d = (await t.json(A, 'GET', `/campanhas/${id}`)).corpo;
    expect(d.resumo).toMatchObject({ gasto_centavos: 500, custo_diario: true });
    expect(d.resumo.serie.map((p: Json) => p.gasto_centavos)).toEqual([0, 500, 0]);
  });

  it('cada campanha soma só os próprios lançamentos', async () => {
    const t = await mundo();
    const um = (await t.criar()).corpo.campanha.id;
    const dois = (await t.criar({ name: 'Outra' })).corpo.campanha.id;
    await t.json(A, 'POST', `/campanhas/${um}/gastos`, { amount_cents: 1000 });
    await t.json(A, 'POST', `/campanhas/${dois}/gastos`, { amount_cents: 250 });
    expect((await t.json(A, 'GET', `/campanhas/${um}`)).corpo.resumo.gasto_centavos).toBe(1000);
    expect((await t.json(A, 'GET', `/campanhas/${dois}`)).corpo.resumo.gasto_centavos).toBe(250);
    const lista = (await t.json(A, 'GET', '/campanhas')).corpo.campanhas;
    expect(Object.fromEntries(lista.map((c: Json) => [c.name, c.resumo.gasto_centavos]))).toEqual({ 'Black Friday': 1000, Outra: 250 });
  });

  it('recusa quebrado, texto, zero, negativo, teto, dia fora do período e dia futuro; nada é gravado', async () => {
    const t = await mundo();
    const id = (await t.criar({ ends_on: '2026-11-30' })).corpo.campanha.id; // hoje é 20/11
    for (const corpo of [{ amount_cents: 12.5 }, { amount_cents: '1234' }, { amount_cents: 0 }, { amount_cents: -5 }, { amount_cents: 10_000_001 }, {}, { amount_cents: 100, day: '2026-11-09' }, { amount_cents: 100, day: '2026-12-01' }, { amount_cents: 100, day: '2026-11-21' }, { amount_cents: 100, day: 'ontem' }]) {
      expect((await t.json(A, 'POST', `/campanhas/${id}/gastos`, corpo)).status, JSON.stringify(corpo)).toBe(400);
    }
    expect(t.banco.linhas('campaign_spend')).toHaveLength(0);
    expect((await t.json(A, 'POST', `/campanhas/${id}/gastos`, { amount_cents: 100, day: '2026-11-20' })).status).toBe(201);
  });
});

describe('R5 — isolamento entre contas', () => {
  it('B não lista, não abre, não edita, não exclui, não lança nem apaga gasto de campanha da A', async () => {
    const t = await mundo();
    const id = (await t.criar()).corpo.campanha.id;
    const gasto = (await t.json(A, 'POST', `/campanhas/${id}/gastos`, { amount_cents: 1000 })).corpo.gasto.id;
    t.evento(GRUPO_WA_A, brt('2026-11-11', '10:00:00'));
    const idB = (await t.criar({}, B)).corpo.campanha.id;

    const listaB = (await t.json(B, 'GET', '/campanhas')).corpo;
    expect(listaB.campanhas.map((c: Json) => c.id)).toEqual([idB]);
    expect(listaB.links.map((l: Json) => l.id)).toEqual([t.linkB]);
    expect(listaB.grupos.map((g: Json) => g.id)).toEqual([GRUPO_WA_B]);
    expect(listaB.campanhas[0].resumo).toMatchObject({ gasto_centavos: 0, entradas: 0 });

    const antes = JSON.stringify([t.banco.linhas('campaigns'), t.banco.linhas('campaign_spend')]);
    expect((await t.json(B, 'GET', `/campanhas/${id}`)).status).toBe(404);
    expect((await t.json(B, 'POST', `/campanhas/${id}`, { name: 'Invadida', smart_link_id: t.linkB, destination_ids: [GRUPO_WA_B], starts_on: '2026-11-10', ends_on: '2026-11-12' })).status).toBe(404);
    expect((await t.json(B, 'DELETE', `/campanhas/${id}`)).status).toBe(404);
    expect((await t.json(B, 'POST', `/campanhas/${id}/gastos`, { amount_cents: 999 })).status).toBe(404);
    expect((await t.json(B, 'DELETE', `/campanhas/${id}/gastos/${gasto}`)).status).toBe(404);
    // gasto da A pela campanha da B: também não
    expect((await t.json(B, 'DELETE', `/campanhas/${idB}/gastos/${gasto}`)).status).toBe(404);
    expect(JSON.stringify([t.banco.linhas('campaigns'), t.banco.linhas('campaign_spend')])).toBe(antes);

    expect((await t.json(null, 'GET', '/campanhas')).status).toBe(401);
    expect((await t.json(A, 'GET', '/campanhas/nao-e-uuid')).status).toBe(404);
  });

  it('excluir a campanha apaga os lançamentos dela e só dela', async () => {
    const t = await mundo();
    const id = (await t.criar()).corpo.campanha.id;
    const outra = (await t.criar({ name: 'Outra' })).corpo.campanha.id;
    await t.json(A, 'POST', `/campanhas/${id}/gastos`, { amount_cents: 1000 });
    await t.json(A, 'POST', `/campanhas/${outra}/gastos`, { amount_cents: 2000 });
    expect((await t.json(A, 'DELETE', `/campanhas/${id}`)).status).toBe(200);
    expect(t.banco.linhas('campaigns').map((c) => c.id)).toEqual([outra]);
    expect(t.banco.linhas('campaign_spend').map((g) => g.amount_cents)).toEqual([2000]);
  });
});

describe('R6 — mudar o período com lançamento datado', () => {
  it('recusa dizendo o dia; sem o lançamento, aceita', async () => {
    const t = await mundo();
    const id = (await t.criar()).corpo.campanha.id;
    const g = (await t.json(A, 'POST', `/campanhas/${id}/gastos`, { amount_cents: 500, day: '2026-11-12' })).corpo.gasto.id;
    await t.json(A, 'POST', `/campanhas/${id}/gastos`, { amount_cents: 500 });
    const r = await t.json(A, 'POST', `/campanhas/${id}`, t.base({ ends_on: '2026-11-11' }));
    expect(r.status).toBe(409);
    expect(r.corpo.erro).toContain('12/11/2026');
    expect(t.banco.linhas('campaigns')[0]!.ends_on).toBe('2026-11-12');
    await t.json(A, 'DELETE', `/campanhas/${id}/gastos/${g}`);
    expect((await t.json(A, 'POST', `/campanhas/${id}`, t.base({ ends_on: '2026-11-11' }))).status).toBe(200);
  });
});

describe('R7 — plano sem o recurso campanhas', () => {
  it('criar, editar e lançar gasto: 403; listar, abrir e excluir continuam', async () => {
    const t = await mundo();
    const id = (await t.criar()).corpo.campanha.id;
    t.banco.linhas('accounts').find((c) => c.id === A.conta)!.plan_id = 'profissional';
    expect((await t.criar({ name: 'Outra' })).status).toBe(403);
    expect((await t.json(A, 'POST', `/campanhas/${id}`, t.base({ name: 'x' }))).status).toBe(403);
    expect((await t.json(A, 'POST', `/campanhas/${id}/gastos`, { amount_cents: 100 })).status).toBe(403);
    expect(t.banco.linhas('campaigns')).toHaveLength(1);
    expect(t.banco.linhas('campaign_spend')).toHaveLength(0);
    expect((await t.json(A, 'GET', '/campanhas')).status).toBe(200);
    expect((await t.json(A, 'GET', `/campanhas/${id}`)).status).toBe(200);
    expect((await t.json(A, 'DELETE', `/campanhas/${id}`)).status).toBe(200);
  });
});

describe('R8 — link ou grupo excluído depois', () => {
  it('link excluído: cliques null, entradas e custo seguem', async () => {
    const t = await mundo();
    const id = (await t.criar()).corpo.campanha.id;
    t.clique(t.linkA, brt('2026-11-11', '15:00:00'));
    t.evento(GRUPO_WA_A, brt('2026-11-11', '10:00:00'));
    await t.json(A, 'POST', `/campanhas/${id}/gastos`, { amount_cents: 700 });
    await t.json(A, 'DELETE', `/links/${t.linkA}`);
    const d = (await t.json(A, 'GET', `/campanhas/${id}`)).corpo;
    expect(d.link).toBeNull();
    expect(d.resumo).toMatchObject({ visitas: null, botao: null, entradas: 1, custo_por_entrada_centavos: 700 });
    expect((await t.json(A, 'GET', '/campanhas')).corpo.campanhas[0]).toMatchObject({ link: null });
  });

  it('grupo excluído: sai da conta das entradas e a resposta diz quantos sumiram', async () => {
    const t = await mundo();
    const id = (await t.criar({ destination_ids: [GRUPO_WA_A, OUTRO_GRUPO_A] })).corpo.campanha.id;
    t.evento(GRUPO_WA_A, brt('2026-11-11', '10:00:00'));
    t.evento(OUTRO_GRUPO_A, brt('2026-11-11', '10:00:00'));
    t.banco.tabelas.destinations = t.banco.linhas('destinations').filter((d) => d.id !== OUTRO_GRUPO_A);
    const d = (await t.json(A, 'GET', `/campanhas/${id}`)).corpo;
    expect(d.grupos_removidos).toBe(1);
    expect(d.grupos.map((g: Json) => g.id)).toEqual([GRUPO_WA_A]);
    expect(d.resumo.entradas).toBe(1);
  });
});

describe('R9 — limites', () => {
  it(`${MAX_CAMPANHAS_POR_CONTA} campanhas por conta (as da outra conta não contam)`, async () => {
    const t = await mundo();
    for (let i = 0; i < MAX_CAMPANHAS_POR_CONTA - 1; i++) t.banco.linhas('campaigns').push({ id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, account_id: A.conta, name: `c${i}`, smart_link_id: t.linkA, destination_ids: [GRUPO_WA_A], starts_on: '2026-01-01', ends_on: '2026-01-02', created_at: brt('2026-01-01', '00:00:00') });
    for (let i = 0; i < 5; i++) t.banco.linhas('campaigns').push({ id: `0000000b-0000-4000-8000-${String(i).padStart(12, '0')}`, account_id: B.conta, name: `b${i}`, smart_link_id: t.linkB, destination_ids: [GRUPO_WA_B], starts_on: '2026-01-01', ends_on: '2026-01-02', created_at: brt('2026-01-01', '00:00:00') });
    expect((await t.criar()).status).toBe(201);
    const r = await t.criar({ name: 'Passou' });
    expect(r.status).toBe(409);
    expect(r.corpo.erro).toContain(String(MAX_CAMPANHAS_POR_CONTA));
  });

  it(`${MAX_LANCAMENTOS_POR_CAMPANHA} lançamentos por campanha`, async () => {
    const t = await mundo();
    const id = (await t.criar()).corpo.campanha.id;
    for (let i = 0; i < MAX_LANCAMENTOS_POR_CAMPANHA - 1; i++) t.banco.linhas('campaign_spend').push({ id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, account_id: A.conta, campaign_id: id, day: null, amount_cents: 1, created_at: brt('2026-11-10', '00:00:00') });
    expect((await t.json(A, 'POST', `/campanhas/${id}/gastos`, { amount_cents: 1 })).status).toBe(201);
    expect((await t.json(A, 'POST', `/campanhas/${id}/gastos`, { amount_cents: 1 })).status).toBe(409);
  });
});

describe('C7/C8 nas rotas — avisos do detalhe', () => {
  it('sobreposição: nomeia a outra campanha e o grupo dividido; campanha de outra conta nunca aparece', async () => {
    const t = await mundo();
    const id = (await t.criar({ destination_ids: [GRUPO_WA_A, OUTRO_GRUPO_A] })).corpo.campanha.id;
    await t.criar({ name: 'Natal', destination_ids: [GRUPO_WA_A], starts_on: '2026-11-12', ends_on: '2026-12-25' });
    // "Sem cruzar" não cruza com a Black Friday, mas cruza com a Natal (13 e 14/11, mesmo grupo).
    await t.criar({ name: 'Sem cruzar', destination_ids: [GRUPO_WA_A], starts_on: '2026-11-13', ends_on: '2026-11-14' });
    await t.criar({ name: 'Da B' }, B);
    const d = (await t.json(A, 'GET', `/campanhas/${id}`)).corpo;
    expect(d.sobreposicoes.map((s: Json) => [s.nome, s.grupos])).toEqual([['Natal', ['Ofertas WA da A']]]);
    const lista = (await t.json(A, 'GET', '/campanhas')).corpo.campanhas;
    expect(Object.fromEntries(lista.map((c: Json) => [c.name, c.sobreposicoes]))).toEqual({ 'Black Friday': 1, Natal: 2, 'Sem cruzar': 1 });
  });

  it('monitoramento incompleto: grupo sem evento ou com o primeiro evento depois do início', async () => {
    const t = await mundo();
    const id = (await t.criar({ destination_ids: [GRUPO_WA_A, OUTRO_GRUPO_A] })).corpo.campanha.id;
    let d = (await t.json(A, 'GET', `/campanhas/${id}`)).corpo;
    expect(d.monitoramento_incompleto).toEqual([{ grupo: 'Ofertas WA da A', desde: null }, { grupo: 'Segundo WA da A', desde: null }]);
    t.evento(GRUPO_WA_A, brt('2026-10-01', '10:00:00'), { action: 'saiu' }); // qualquer evento prova que já gravava
    t.evento(OUTRO_GRUPO_A, brt('2026-11-11', '09:00:00'));
    t.evento(GRUPO_WA_B, brt('2026-01-01', '09:00:00')); // evento de outra conta não "cobre" grupo da A
    d = (await t.json(A, 'GET', `/campanhas/${id}`)).corpo;
    expect(d.monitoramento_incompleto).toEqual([{ grupo: 'Segundo WA da A', desde: '2026-11-11' }]);
  });
});

describe('C2 nas rotas — campanha em andamento', () => {
  it('a série vai até hoje em Brasília e o dia vira à meia-noite de Brasília', async () => {
    const t = await mundo();
    const id = (await t.criar({ starts_on: '2026-11-19', ends_on: '2026-11-30' })).corpo.campanha.id;
    t.definirAgora(Date.parse('2026-11-21T02:59:59Z')); // 23:59:59 do dia 20 em Brasília
    expect((await t.json(A, 'GET', `/campanhas/${id}`)).corpo.resumo.serie.map((p: Json) => p.dia)).toEqual(['2026-11-19', '2026-11-20']);
    t.definirAgora(Date.parse('2026-11-21T03:00:00Z'));
    expect((await t.json(A, 'GET', `/campanhas/${id}`)).corpo.resumo.serie.map((p: Json) => p.dia)).toEqual(['2026-11-19', '2026-11-20', '2026-11-21']);
  });
});
