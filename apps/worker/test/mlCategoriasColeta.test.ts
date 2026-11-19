// Fase 7A.4 (PR B): categorias do ML na busca (filtro `category` do hub + rodízio no modo geral) e coleta espaçada do ML
// (no máximo a cada 12 h por grupo, sem enviar nada na própria coleta, máx. 2 páginas do hub).

import { alvosMl, CATEGORIAS_ML_AUTOMATICAS, palavrasGerais, proximaCategoria } from '@intelligentflow/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { criarAdaptadorMercadoLivre } from '../src/marketplaces/mercadolivre';
import { A, DESTINO_A, cenario } from './cenario';
import { apiMlDaFila, corpoGrupo } from './ajudas';
import { ML_CERTA, mlFalso } from './mlFalso';

const T0 = Date.parse('2026-10-22T13:00:00-03:00');
const H = 3_600_000;

beforeEach(() => {
  for (const m of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, m).mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('adaptador: filtro de categoria no hub', () => {
  const credencial = { cookie: ML_CERTA.cookie, csrf_token: ML_CERTA.csrf_token };
  const preparar = () => {
    const f = mlFalso();
    const adaptador = criarAdaptadorMercadoLivre({ fetchFn: f.fetchFn, pausa: async () => undefined });
    const corpos = () => f.chamadas.filter((c) => c.url.includes('/hub/search')).map((c) => JSON.parse(c.corpo!));
    return { f, adaptador, corpos };
  };

  it('palavra vazia + categoria = category + best_seller; palavra + categoria = só category; sem categoria como antes', async () => {
    const { adaptador, corpos } = preparar();
    await adaptador.search(credencial, { keyword: '', limite: 5, categoria: 'MLB1051' });
    await adaptador.search(credencial, { keyword: 'fone', limite: 5, categoria: 'MLB1000' });
    await adaptador.search(credencial, { keyword: '', limite: 5 });
    await adaptador.search(credencial, { keyword: 'fone', limite: 5 });
    expect(corpos().map((c) => [c.search, c.filters])).toEqual([
      ['', [{ id: 'category', value: 'MLB1051' }, { id: 'best_seller', value: true }]],
      ['fone', [{ id: 'category', value: 'MLB1000' }]],
      ['', [{ id: 'best_seller', value: true }]],
      ['fone', []],
    ]);
  });

  it('código de categoria fora do formato MLB… é recusado ANTES de chamar o hub', async () => {
    const { adaptador, f } = preparar();
    for (const ruim of ['', 'mlb1051', 'MLB', 'MLB1051"}],"x":[{', 'MLB1051 ', 'fone']) {
      await expect(adaptador.search(credencial, { keyword: '', limite: 5, categoria: ruim })).rejects.toMatchObject({ codigo: 'categoria_invalida' });
    }
    expect(f.hubChamadas()).toBe(0);
  });
});

describe('core: alvos e rodízio do ML', () => {
  it('alvosMl: subs de cada categoria (ou a categoria sem subs), em ordem, sem repetidos', () => {
    expect(alvosMl([{ id: 'MLB1051', subs: ['MLB1055', 'MLB1056'] }, { id: 'MLB1000', subs: [] }, { id: 'MLB1648', subs: ['MLB1055'] }])).toEqual(['MLB1055', 'MLB1056', 'MLB1000']);
    expect(alvosMl([])).toEqual([]);
    expect(alvosMl(undefined)).toEqual([]);
  });
  it('palavrasGerais do ML: com categoria da vez vai category; sem, só mais vendidos; Shopee e AliExpress não mudam', () => {
    expect(palavrasGerais('mercadolivre', 'fone', 'MLB1055')).toEqual([{ palavra: '', origem: 'MLB1055', categoria: 'MLB1055' }]);
    expect(palavrasGerais('mercadolivre', 'fone')).toEqual([{ palavra: '', origem: 'mais vendidos' }]);
    expect(palavrasGerais('shopee', 'fone', 'MLB1055')).toEqual([{ palavra: '', origem: 'mais vendidos' }]);
    expect(palavrasGerais('aliexpress', 'pet', 'MLB1055')).toEqual([{ palavra: 'pet', origem: 'pet' }]);
  });
  it('o rodízio passa por todos os alvos em ordem e volta ao primeiro', () => {
    const alvos = ['A', 'B', 'C'];
    let atual: string | null = null;
    const vistos: string[] = [];
    for (let i = 0; i < 4; i++) vistos.push((atual = proximaCategoria(atual, alvos)));
    expect(vistos).toEqual(['A', 'B', 'C', 'A']);
  });
});

function montar() {
  let relogio = T0;
  const f = mlFalso();
  // API oficial do ML falsa que concorda com o hub (7A.7): o catálogo da fila é conferido nela antes de sair.
  const bancoRef: { banco?: { linhas(t: string): any[] } } = {};
  const apiMl = apiMlDaFila(() => bancoRef.banco!.linhas('queue_items'));
  const c = cenario({ sendPhoto: () => ({ message_id: 11 }), sendMessage: () => ({ message_id: 12 }) } as never, { agora: () => relogio, adaptadores: f.adaptadores, esperarRodada: async () => undefined, apiMl });
  bancoRef.banco = c.banco;
  const passar = (ms: number) => (relogio += ms);
  const salvar = () => c.pedir(A, 'POST', '/credentials/mercadolivre', { campos: ML_CERTA });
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
  /** Corpos das buscas ao hub desde o último `zerar` (o "Testar e Salvar" já fez a dele). */
  let marca = 0;
  const zerar = () => (marca = f.chamadas.length);
  const buscas = () => f.chamadas.slice(marca).filter((x) => x.url.includes('/hub/search')).map((x) => JSON.parse(x.corpo!));
  const fila = () => c.banco.linhas('queue_items').filter((i) => i.account_id === A.conta);
  const notas = (runId: string) => JSON.stringify(c.banco.linhas('automation_runs').find((x) => x.id === runId)!.notes);
  return { ...c, f, passar, salvar, grupo, automacao, rodar, zerar, buscas, fila, notas };
}

const CATEGORIAS = [{ id: 'MLB1051', subs: ['MLB1055', 'MLB1056'] }, { id: 'MLB1000', subs: [] }];

describe('rodada: categorias do ML no modo geral (rodízio)', () => {
  it('a cada coleta usa os DOIS próximos alvos (1 página de cada) e continua de onde parou; origem = o código', async () => {
    const t = montar();
    await t.salvar();
    const id = await t.automacao(await t.grupo({ ml_categories: CATEGORIAS }));
    t.zerar();
    const usadas: unknown[][] = [];
    for (let i = 0; i < 3; i++) {
      t.passar(13 * H);
      const antes = t.buscas().length;
      await t.rodar(id);
      usadas.push(t.buscas().slice(antes).map((b) => b.filters));
    }
    const cat = (v: string) => [{ id: 'category', value: v }, { id: 'best_seller', value: true }];
    // alvos = MLB1055, MLB1056, MLB1000: coleta 1 = 1055+1056, coleta 2 = 1000+1055, coleta 3 = 1056+1000
    expect(usadas).toEqual([[cat('MLB1055'), cat('MLB1056')], [cat('MLB1000'), cat('MLB1055')], [cat('MLB1056'), cat('MLB1000')]]);
    expect(new Set(t.fila().map((i) => i.origin))).toContain('MLB1055');
  });

  it('duas categorias por coleta NÃO aumentam as chamadas: no máximo 2 ao hub, com offset 0 em cada (1 página de cada)', async () => {
    const t = montar();
    await t.salvar();
    t.f.estado.paginasCheias = true;
    const id = await t.automacao(await t.grupo({ ml_categories: CATEGORIAS }));
    t.zerar();
    await t.rodar(id);
    const b = t.buscas();
    expect(b.length).toBeLessThanOrEqual(2);
    expect(b.every((x) => x.offset === 0)).toBe(true);
    expect(b).toHaveLength(2);
    expect(b[0]!.filters).not.toEqual(b[1]!.filters);
  });

  it('02/11: sem categorias no grupo usa o rodízio automático (CATEGORIAS_ML_AUTOMATICAS), não os mesmos mais vendidos gerais', async () => {
    const t = montar();
    await t.salvar();
    const id = await t.automacao(await t.grupo());
    t.zerar();
    const usadas: unknown[] = [];
    for (let i = 0; i < 2; i++) {
      t.passar(13 * H);
      const antes = t.buscas().length;
      await t.rodar(id);
      usadas.push(...t.buscas().slice(antes).map((b) => b.filters));
    }
    const cat = (v: string) => [{ id: 'category', value: v }, { id: 'best_seller', value: true }];
    // 2 coletas × 2 categorias: as 4 primeiras do rodízio automático, em ordem
    expect(usadas).toEqual([0, 1, 2, 3].map((i) => cat(CATEGORIAS_ML_AUTOMATICAS[i]!)));
  });
});

describe('rodada: coleta espaçada do ML', () => {
  it('2ª rodada 1 h depois e 11 h depois NÃO chama o hub (e diz isso na nota); 13 h depois coleta de novo; máx. 2 páginas', async () => {
    const t = montar();
    await t.salvar();
    t.f.estado.paginasCheias = true;
    const id = await t.automacao(await t.grupo());
    t.zerar();
    const r1 = await t.rodar(id);
    expect(t.buscas().length).toBeGreaterThan(0);
    expect(t.buscas().length).toBeLessThanOrEqual(2);
    const aposPrimeira = t.buscas().length;
    t.passar(1 * H);
    const r2 = await t.rodar(id);
    t.passar(10 * H);
    await t.rodar(id);
    expect(t.buscas().length).toBe(aposPrimeira);
    expect(t.notas((r2 as { runId: string }).runId)).toMatch(/Mercado Livre: coleta espaçada, próxima (às|em)/);
    expect(r1).toMatchObject({ iniciada: true });
    t.passar(2 * H); // 13 h desde a 1ª coleta
    await t.rodar(id);
    expect(t.buscas().length).toBeGreaterThan(aposPrimeira);
    expect(t.buscas().length - aposPrimeira).toBeLessThanOrEqual(2);
  });

  it('rodada das 20h coleta mesmo começando segundos antes de completar 12 h da coleta das 08h (bug de 30/10)', async () => {
    // Em produção a coleta das 08h começava às 08:00:35 e a rodada das 20h às 20:00:2x: faltavam segundos para 12 h
    // e o ML só era coletado 1 vez por dia.
    const t = montar();
    await t.salvar();
    const id = await t.automacao(await t.grupo());
    t.zerar();
    await t.rodar(id);
    const aposPrimeira = t.buscas().length;
    expect(aposPrimeira).toBeGreaterThan(0);
    t.passar(12 * H - 15_000); // 15 s antes de completar 12 h
    await t.rodar(id);
    expect(t.buscas().length).toBeGreaterThan(aposPrimeira);
  });

  it('a tolerância é pequena: 11 h depois continua sem coletar', async () => {
    const t = montar();
    await t.salvar();
    const id = await t.automacao(await t.grupo());
    t.zerar();
    await t.rodar(id);
    const aposPrimeira = t.buscas().length;
    t.passar(11 * H + 30 * 60_000); // 11h30
    await t.rodar(id);
    expect(t.buscas().length).toBe(aposPrimeira);
  });

  it('a coleta não envia nada: os itens entram pendentes e saem na rodada de envio seguinte', async () => {
    const t = montar();
    await t.salvar();
    const id = await t.automacao(await t.grupo({ ml_require_approval: false }));
    await t.rodar(id);
    const coletados = t.fila().filter((i) => i.source === 'automacao');
    expect(coletados.length).toBeGreaterThan(0);
    expect(coletados.every((i) => i.status === 'pendente')).toBe(true);
    expect(t.banco.linhas('dispatches')).toHaveLength(0);
    t.passar(3 * H); // próxima rodada normal (3 h): não coleta, mas envia o que está na fila
    await t.rodar(id);
    expect(t.fila().some((i) => i.status === 'enviado')).toBe(true);
    expect(t.banco.linhas('dispatches').length).toBeGreaterThan(0);
  });

  it('o intervalo é por grupo: outro grupo coleta mesmo dentro da janela do primeiro', async () => {
    const t = montar();
    await t.salvar();
    const id1 = await t.automacao(await t.grupo({ name: 'Grupo 1' }));
    const id2 = await t.automacao(await t.grupo({ name: 'Grupo 2' }));
    t.zerar();
    await t.rodar(id1);
    const depoisDoPrimeiro = t.buscas().length;
    t.passar(1 * H);
    await t.rodar(id2);
    expect(t.buscas().length).toBeGreaterThan(depoisDoPrimeiro);
  });

  it('no Mix (uma automação, vários grupos) a coleta também é por grupo: cada grupo coleta a sua vez, e só depois do intervalo repete', async () => {
    const t = montar();
    await t.salvar();
    const g1 = await t.grupo({ name: 'Grupo 1' });
    const g2 = await t.grupo({ name: 'Grupo 2' });
    const r = await t.pedir(A, 'POST', '/automations', { kind: 'mix', group_ids: [g1, g2], mix_marketplaces: ['mercadolivre'], dispatch_enabled: true, send_whatsapp: false, items_per_round_tg: 3 });
    expect(r.status).toBe(201);
    const id = ((await r.json()) as { automacao: { id: string } }).automacao.id;
    t.zerar();
    await t.rodar(id);
    const buscouNosDois = t.buscas().length;
    expect(buscouNosDois).toBeGreaterThanOrEqual(4); // 2 grupos × (página 1 + a 2ª que veio vazia)
    t.passar(1 * H);
    await t.rodar(id);
    expect(t.buscas().length).toBe(buscouNosDois);
  });

  it('sessão vencida na coleta não conta como coleta: ao renovar o cookie, a próxima rodada já coleta', async () => {
    const t = montar();
    await t.salvar();
    const id = await t.automacao(await t.grupo());
    t.f.estado.sessao = 'http_401';
    await t.rodar(id);
    t.passar(60_000);
    t.f.estado.sessao = 'valida';
    await t.salvar();
    t.passar(11_000);
    t.zerar();
    await t.rodar(id);
    expect(t.buscas().length).toBeGreaterThan(0);
  });
});

describe('rodada: catálogo do ML (02/11)', () => {
  const descartes = (t: ReturnType<typeof montar>, runId: string) =>
    (t.banco.linhas('automation_runs').find((x) => x.id === runId)!.discards as { chave: string; total: number }[]) ?? [];

  it('17/11 (7A.7): ML no automático — o catálogo ENTRA na fila (sem descarte ml_catalogo na coleta); o preço é conferido no envio', async () => {
    const t = montar();
    await t.salvar();
    const id = await t.automacao(await t.grupo({ ml_require_approval: false, min_discount: 0 }));
    const r = (await t.rodar(id)) as { runId: string };
    const coletados = t.fila().filter((i) => i.source === 'automacao');
    expect(coletados.some((i) => i.ml_catalog === true)).toBe(true);
    expect(descartes(t, r.runId).find((d) => d.chave === 'ml_catalogo')).toBeUndefined();
  });

  it('ML no semi-automático: catálogo continua entrando (vai para aprovação)', async () => {
    const t = montar();
    await t.salvar();
    const id = await t.automacao(await t.grupo({ ml_require_approval: true, min_discount: 0 }));
    const r = (await t.rodar(id)) as { runId: string };
    expect(t.fila().some((i) => i.ml_catalog === true)).toBe(true);
    expect(descartes(t, r.runId).find((d) => d.chave === 'ml_catalogo')).toBeUndefined();
  });
});

describe('rodada: nota do Mercado Livre quando nenhum ML sai (02/11)', () => {
  it('semi-automático: a coleta diz quantos entraram; a rodada seguinte diz quantos aguardam aprovação', async () => {
    const t = montar();
    await t.salvar();
    const id = await t.automacao(await t.grupo({ ml_require_approval: true, min_discount: 0 }));
    const r1 = (await t.rodar(id)) as { runId: string };
    expect(t.notas(r1.runId)).toMatch(/Mercado Livre: \d+ entraram na fila nesta coleta/);
    t.passar(3 * H);
    const r2 = (await t.rodar(id)) as { runId: string };
    expect(t.notas(r2.runId)).toMatch(/coleta espaçada, próxima (às|em)/);
    expect(t.notas(r2.runId)).toMatch(/aguardando aprovação na Fila/);
  });

  it('coleta vazia e fila vazia: diz as duas coisas (antes a rodada ficava com notes = [])', async () => {
    const t = montar();
    await t.salvar();
    t.f.estado.hubVazio = true;
    const id = await t.automacao(await t.grupo({ ml_require_approval: false }));
    const r = (await t.rodar(id)) as { runId: string };
    expect(t.notas(r.runId)).toMatch(/a coleta não trouxe nenhum produto/);
    expect(t.notas(r.runId)).toMatch(/nenhum item na fila para enviar/);
  });

  it('quando sai ML não há nota de ML', async () => {
    const t = montar();
    await t.salvar();
    const id = await t.automacao(await t.grupo({ ml_require_approval: false, min_discount: 0 }));
    await t.rodar(id);
    t.passar(3 * H);
    const r = (await t.rodar(id)) as { runId: string };
    expect(t.banco.linhas('dispatches').length).toBeGreaterThan(0);
    expect(t.notas(r.runId)).not.toMatch(/Mercado Livre: (\d+ prontos|nenhum item|.*catálogo)/);
  });
});
