// Mercado Livre no worker inteiro (banco em memória, adaptador REAL + Mercado Livre falso no nível HTTP):
// credencial cifrada, sessão expirada (status, aviso, renovação), teste diário, busca manual com link só para
// quem passou no filtro, e rodada que descarta só o Mercado Livre quando a sessão cai.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATEGORIAS_ML_AUTOMATICAS } from '@intelligentflow/core';
import { criarAdaptadorMercadoLivre } from '../src/marketplaces/mercadolivre';
import { CODIGO_ALERTA_ML_SESSAO, REPETIR_APOS_FALHA_TEMPORARIA_MS, UM_DIA_MS, VARREDURA_MS, criarTesteDiarioMl } from '../src/marketplaces/sessaoMl';
import { abrirCredencial } from '../src/marketplaces/rotas';
import { decifrar, deBytea } from '../src/cripto';
import { contextoCredencial } from '../src/marketplaces/rotas';
import { A, B, DESTINO_A, cenario } from './cenario';
import { corpoGrupo } from './ajudas';
import { ML_CERTA, mlFalso } from './mlFalso';

type Corpo = Record<string, any>;
const json = async (r: Response) => (await r.json()) as Corpo;

const T0 = Date.parse('2026-10-17T13:00:00-03:00');
let logs: string[] = [];
beforeEach(() => {
  logs = [];
  for (const m of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' ')));
});
afterEach(() => vi.restoreAllMocks());

function preparar() {
  let relogio = T0;
  const f = mlFalso();
  const c = cenario(
    { sendPhoto: () => ({ message_id: 11 }), sendMessage: () => ({ message_id: 12 }) } as never,
    { agora: () => relogio, adaptadores: f.adaptadores },
  );
  const passar = (ms: number) => (relogio += ms);
  const linha = (conta = A.conta) => c.banco.linhas('marketplace_credentials').find((l) => l.account_id === conta && l.marketplace === 'mercadolivre');
  const alertas = (conta = A.conta) => c.banco.linhas('alerts').filter((l) => l.account_id === conta && l.code === CODIGO_ALERTA_ML_SESSAO);
  const salvar = (quem = A, campos: Record<string, string> = ML_CERTA) => c.pedir(quem, 'POST', '/credentials/mercadolivre', { campos });
  const grupo = async (extra: Record<string, unknown> = {}) => {
    const r = await c.pedir(A, 'POST', '/groups', corpoGrupo('A', { marketplaces: ['mercadolivre'], min_sales: 0, ...extra }));
    if (r.status !== 201) throw new Error(`grupo: ${await r.text()}`);
    return ((await r.json()) as { grupo: { id: string } }).grupo.id;
  };
  const diario = () => criarTesteDiarioMl({ db: c.banco as never, chave: c.chave, adaptadores: f.adaptadores, agora: () => relogio });
  return { ...c, f, passar, linha, alertas, salvar, grupo, diario, agora: () => relogio };
}

describe('credencial do Mercado Livre', () => {
  it('Testar e Salvar com cookie de 3,5 KB: cabe no bodyLimit, grava cifrado e nada secreto aparece', async () => {
    const t = preparar();
    expect(ML_CERTA.cookie.length).toBeGreaterThan(3000);
    const r = await t.salvar();
    const texto = await r.text();
    expect(r.status).toBe(200);
    expect(JSON.parse(texto)).toMatchObject({ ok: true, status: 'conectado' });
    const l = t.linha()!;
    expect(l).toMatchObject({ status: 'conectado', last_test_ok: true, public_fields: {} });
    const aberto = JSON.parse(
      decifrar({ ciphertext: deBytea(l.secret_ciphertext), iv: deBytea(l.secret_iv), tag: deBytea(l.secret_tag) }, t.chave, contextoCredencial(A.conta, 'mercadolivre')),
    );
    expect(aberto).toEqual({ cookie: ML_CERTA.cookie, csrf_token: ML_CERTA.csrf_token });
    for (const segredo of [ML_CERTA.cookie, ML_CERTA.csrf_token]) {
      expect(texto).not.toContain(segredo);
      expect(JSON.stringify(l)).not.toContain(segredo);
      expect(logs.join('\n')).not.toContain(segredo);
    }
  });

  it('sessão expirada ao salvar: não grava nada e responde 400 em português', async () => {
    const t = preparar();
    t.f.estado.sessao = 'html_de_login';
    const r = await t.salvar();
    expect(r.status).toBe(400);
    expect((await json(r)).erro).toContain('A sessão do Mercado Livre expirou');
    expect(t.linha()).toBeUndefined();
  });

  it('Testar de novo com a sessão vencida: status ERRO, mensagem salva e aviso crítico aberto; colar de novo conecta e fecha o aviso', async () => {
    const t = preparar();
    await t.salvar();
    t.passar(11_000);
    t.f.estado.sessao = 'http_401';
    const r = await t.pedir(A, 'POST', '/credentials/mercadolivre/retest');
    expect(r.status).toBe(400);
    expect(t.linha()).toMatchObject({ status: 'erro', last_test_ok: false, last_error: expect.stringContaining('A sessão do Mercado Livre expirou') });
    expect(t.alertas()).toHaveLength(1);
    expect(t.alertas()[0]).toMatchObject({ level: 'critico', action_href: '/marketplaces' });
    expect(t.alertas()[0]!.resolved_at ?? null).toBeNull();

    t.passar(11_000);
    t.f.estado.sessao = 'valida';
    expect((await t.salvar(A, { ...ML_CERTA, cookie: '' })).status).toBe(200); // em branco = mantém o salvo
    expect(t.linha()).toMatchObject({ status: 'conectado', last_error: null });
    expect(t.alertas().every((a) => a.resolved_at)).toBe(true);
  });

  it('isolamento: o aviso e o status são da conta que testou', async () => {
    const t = preparar();
    await t.salvar();
    t.passar(11_000);
    t.f.estado.sessao = 'http_401';
    await t.pedir(A, 'POST', '/credentials/mercadolivre/retest');
    expect(t.linha(B.conta)).toBeUndefined();
    expect(t.alertas(B.conta)).toHaveLength(0);
  });
});

describe('teste diário da sessão', () => {
  it('só testa depois de 24 h; com a sessão vencida marca erro e abre UM aviso crítico', async () => {
    const t = preparar();
    await t.salvar();
    const testar = t.diario();
    const antes = t.f.chamadas.length;

    t.passar(VARREDURA_MS + 1);
    await testar();
    expect(t.f.chamadas.length).toBe(antes); // ainda não fez 24 h

    t.f.estado.sessao = 'html_de_login';
    t.passar(UM_DIA_MS);
    await testar();
    expect(t.linha()).toMatchObject({ status: 'erro', last_test_ok: false, last_error: expect.stringContaining('expirou') });
    expect(t.alertas()).toHaveLength(1);

    // Já está em erro: não testa de novo nem duplica o aviso.
    t.passar(VARREDURA_MS + 1);
    await testar();
    expect(t.alertas()).toHaveLength(1);
  });

  it('403 no teste diário: o 1º só tenta de novo em 1 h; o 2º seguido marca erro e abre o aviso', async () => {
    const t = preparar();
    await t.salvar();
    const testar = t.diario();
    t.f.estado.sessao = 'http_403';
    t.passar(UM_DIA_MS + 1);
    await testar();
    expect(t.linha()).toMatchObject({ status: 'conectado' });
    expect(t.alertas()).toHaveLength(0);
    t.passar(REPETIR_APOS_FALHA_TEMPORARIA_MS + VARREDURA_MS + 1);
    await testar();
    expect(t.linha()).toMatchObject({ status: 'erro', last_error: expect.stringContaining('403') });
    expect(t.alertas()).toHaveLength(0); // o aviso de bloqueio é o de "credencial recusada", não o de sessão
    expect(t.banco.linhas('alerts').filter((a) => a.account_id === A.conta)).toHaveLength(1);
  });

  it('403 seguido de teste bom zera a contagem: um 403 depois não marca erro', async () => {
    const t = preparar();
    await t.salvar();
    const testar = t.diario();
    t.f.estado.sessao = 'http_403';
    t.passar(UM_DIA_MS + 1);
    await testar();
    t.f.estado.sessao = 'valida';
    t.passar(REPETIR_APOS_FALHA_TEMPORARIA_MS + VARREDURA_MS + 1);
    await testar();
    t.f.estado.sessao = 'http_403';
    t.passar(UM_DIA_MS + 1);
    await testar();
    expect(t.linha()).toMatchObject({ status: 'conectado' });
  });

  it('sessão boa: renova a data do último teste e não abre aviso', async () => {
    const t = preparar();
    await t.salvar();
    const testar = t.diario();
    t.passar(UM_DIA_MS + 1);
    await testar();
    expect(t.linha()).toMatchObject({ status: 'conectado', last_test_ok: true, last_test_at: new Date(t.agora()).toISOString() });
    expect(t.alertas()).toHaveLength(0);
  });

  it('falha de rede não marca a credencial como expirada e tenta de novo em 1 h', async () => {
    let relogio = T0;
    const f = mlFalso();
    let fora = false;
    const adaptadores = { mercadolivre: criarAdaptadorMercadoLivre({ fetchFn: (...a) => (fora ? Promise.reject(new TypeError('fetch failed')) : f.fetchFn(...a)), pausa: async () => undefined }) };
    const c = cenario({}, { agora: () => relogio, adaptadores });
    await c.pedir(A, 'POST', '/credentials/mercadolivre', { campos: ML_CERTA });
    const testar = criarTesteDiarioMl({ db: c.banco as never, chave: c.chave, adaptadores, agora: () => relogio });
    fora = true;
    relogio += UM_DIA_MS + 1;
    await testar();
    const l = c.banco.linhas('marketplace_credentials')[0]!;
    expect(l.status).toBe('conectado');
    expect(c.banco.linhas('alerts')).toHaveLength(0);
    fora = false;
    relogio += VARREDURA_MS + 1; // antes de 1 h: espera
    await testar();
    expect(l.last_test_at).not.toBe(new Date(relogio).toISOString());
    relogio += REPETIR_APOS_FALHA_TEMPORARIA_MS;
    await testar();
    expect(l.last_test_at).toBe(new Date(relogio).toISOString());
  });
});

describe('busca manual: link só para quem passou no filtro', () => {
  it('3 ofertas boas na busca, 1 aprovada: UM POST de link, short_url na fila, nenhum long_url', async () => {
    const t = preparar();
    await t.salvar();
    t.passar(11_000);
    const g = await t.grupo({ min_discount: 30 });
    const r = await t.pedir(A, 'POST', '/search', { group_id: g, marketplace: 'todos', quantidade: 10 });
    const c = await json(r);
    expect(r.status).toBe(200);
    expect(c.resumo.entraram).toBeGreaterThan(0);
    expect(t.f.linksPedidos()).toBe(c.resumo.entraram); // um link por item aprovado; o resto da busca não gera nada
    expect(t.f.linksPedidos()).toBeLessThan(5);
    const fila = t.banco.linhas('queue_items').filter((i) => i.account_id === A.conta);
    expect(fila.length).toBe(c.resumo.entraram);
    expect(JSON.stringify(fila)).toContain('https://meli.la/');
    expect(JSON.stringify(fila)).not.toContain('matt_');
  });

  it('sessão cai já na BUSCA (hub 401): 502 em português, credencial em ERRO e aviso aberto; nada vai para a fila', async () => {
    const t = preparar();
    await t.salvar();
    t.passar(11_000);
    t.f.estado.sessao = 'http_401';
    const g = await t.grupo({ min_discount: 30 });
    const r = await t.pedir(A, 'POST', '/search', { group_id: g, marketplace: 'todos', quantidade: 10 });
    expect(r.status).toBe(502);
    expect((await json(r)).erro).toContain('A sessão do Mercado Livre expirou');
    expect(t.linha()).toMatchObject({ status: 'erro', last_error: expect.stringContaining('expirou') });
    expect(t.alertas()).toHaveLength(1);
    expect(t.banco.linhas('queue_items').filter((i) => i.account_id === A.conta)).toHaveLength(0);
    expect(t.f.linksPedidos()).toBe(0);
  });

  it('grupo SEM palavra-chave (modo geral) busca os mais vendidos da categoria do rodízio automático no ML; no máximo 2 páginas', async () => {
    const t = preparar();
    await t.salvar();
    t.passar(11_000);
    t.f.estado.paginasCheias = true;
    t.f.chamadas.length = 0; // o "Testar e Salvar" já fez a sua busca de teste
    const g = await t.grupo({ keywords_required: [], min_discount: 0, accept_without_discount: true });
    const r = await t.pedir(A, 'POST', '/search', { group_id: g, marketplace: 'mercadolivre', quantidade: 50 });
    const c = await json(r);
    expect(r.status).toBe(200);
    expect(c.resumo.vieram).toBeGreaterThan(0);
    const corpos = t.f.chamadas.filter((x) => x.url.includes('/hub/search')).map((x) => JSON.parse(x.corpo!));
    expect(corpos.length).toBeLessThanOrEqual(2);
    expect(corpos.length).toBeGreaterThan(1);
    // 02/11: sem categoria no grupo, a categoria da hora vem de CATEGORIAS_ML_AUTOMATICAS (antes: só best_seller geral).
    expect(corpos.every((b) => b.search === '' && b.filters.length === 2 && CATEGORIAS_ML_AUTOMATICAS.includes(b.filters[0].value) && JSON.stringify(b.filters[1]) === '{"id":"best_seller","value":true}')).toBe(true);
    expect(corpos.map((b) => b.offset)).toEqual([0, 18].slice(0, corpos.length));
  });

  it('palavra-chave com várias palavras no grupo: o hub é chamado no máximo 2 vezes no total, não por palavra', async () => {
    const t = preparar();
    await t.salvar();
    t.passar(11_000);
    t.f.estado.paginasCheias = true;
    const antes = t.f.hubChamadas(); // o "Testar e Salvar" já fez a sua busca de teste
    const g = await t.grupo({ keywords_required: ['fone', 'carregador', 'cabo'], min_discount: 99 });
    await t.pedir(A, 'POST', '/search', { group_id: g, marketplace: 'mercadolivre', quantidade: 50 });
    expect(t.f.hubChamadas() - antes).toBe(2);
  });

  it('sessão cai ao gerar o link: ninguém entra na fila, motivo próprio no resumo, credencial em ERRO e aviso aberto', async () => {
    const t = preparar();
    await t.salvar();
    t.passar(11_000);
    t.f.estado.sessaoCaiNoLink = 1;
    const g = await t.grupo({ min_discount: 30 });
    const r = await t.pedir(A, 'POST', '/search', { group_id: g, marketplace: 'todos', quantidade: 10 });
    const c = await json(r);
    expect(c.resumo.entraram).toBe(0);
    expect(c.descartes).toContainEqual(expect.objectContaining({ chave: 'sessao_expirada', total: 1 }));
    // É aviso, não descarte de produto: fora do total de descartados (que só tem os descartes dos filtros).
    expect(c.resumo.descartados).toBe(c.descartes.filter((d: { chave: string }) => d.chave !== 'sessao_expirada').reduce((n: number, d: { total: number }) => n + d.total, 0));
    expect(t.linha()).toMatchObject({ status: 'erro', last_error: expect.stringContaining('expirou') });
    expect(t.alertas()).toHaveLength(1);
  });
});

describe('rodada da automação: sessão expirada descarta só o Mercado Livre', () => {
  async function comRodada(extra: Record<string, unknown> = {}) {
    const t = preparar();
    await t.salvar();
    t.passar(11_000);
    const g = await t.grupo({ destination_ids: [DESTINO_A], max_offers_day: 50, min_discount: 30, ...extra });
    const r = await t.pedir(A, 'POST', '/automations', { kind: 'grupo', group_id: g, dispatch_enabled: true, send_whatsapp: false, items_per_round_tg: 2 });
    const id = ((await r.json()) as { automacao: { id: string } }).automacao.id;
    const rodar = () => t.automacoes.rodar(A.conta, id, 'manual', t.agora());
    return { ...t, rodar, g };
  }
  const run = (t: { banco: { linhas(n: string): Record<string, any>[] } }, runId: string) => t.banco.linhas('automation_runs').find((x) => x.id === runId)!;

  it('sessão cai no meio da rodada: conclui (não aborta), motivo próprio, nota, aviso e credencial em ERRO', async () => {
    const t = await comRodada();
    t.f.estado.sessao = 'http_401';
    const r = await t.rodar();
    expect(r).toMatchObject({ iniciada: true, status: 'concluida' });
    const x = run(t, (r as { runId: string }).runId);
    expect(x.discards).toContainEqual(expect.objectContaining({ chave: 'sessao_expirada', total: 1 }));
    expect(JSON.stringify(x.notes)).toMatch(/Mercado Livre: sessão expirada durante a rodada/);
    expect(x.discarded).toBe((x.discards as { chave: string; total: number }[]).filter((d) => d.chave !== 'sessao_expirada').reduce((n, d) => n + d.total, 0));
    expect(t.linha()).toMatchObject({ status: 'erro' });
    expect(t.alertas()).toHaveLength(1);
  });

  it('403 ao gerar link na rodada: só o 2º seguido marca erro; a nota explica; a mensagem de sessão não vem de avisos[0]', async () => {
    const t = await comRodada();
    t.f.estado.sessao = 'http_403';
    const r1 = await t.rodar();
    expect(JSON.stringify(run(t, (r1 as { runId: string }).runId).notes)).toMatch(/respondeu 403/);
    expect(t.linha()).toMatchObject({ status: 'conectado' });
    t.passar(13 * 3_600_000); // a coleta do ML é espaçada (12 h): a 2ª rodada só chama o hub depois disso
    const r2 = await t.rodar();
    expect(r2).toMatchObject({ iniciada: true });
    expect(t.linha()).toMatchObject({ status: 'erro', last_error: expect.stringContaining('403') });
  });

  it('rodada seguinte, com a credencial já em ERRO: nem tenta o Mercado Livre e diz o motivo no resumo', async () => {
    const t = await comRodada();
    t.f.estado.sessao = 'http_401';
    await t.rodar();
    const chamadasAntes = t.f.chamadas.length;
    const r = await t.rodar();
    expect(r).toMatchObject({ iniciada: true });
    expect(t.f.chamadas.length).toBe(chamadasAntes);
    const x = run(t, (r as { runId: string }).runId);
    expect(x.discards).toContainEqual(expect.objectContaining({ chave: 'sessao_expirada' }));
    expect(JSON.stringify(x.notes)).toMatch(/sessão expirada/);
  });

  it('abrirCredencial segue abrindo a credencial em ERRO (dá para renovar)', async () => {
    const t = await comRodada();
    t.f.estado.sessao = 'http_401';
    await t.rodar();
    const l = t.linha()!;
    const salva = { publicos: l.public_fields as Record<string, string>, segredo: { ciphertext: deBytea(l.secret_ciphertext), iv: deBytea(l.secret_iv), tag: deBytea(l.secret_tag) }, status: 'erro', last_test_at: null, last_error: null };
    expect(abrirCredencial(t.chave, A.conta, 'mercadolivre', salva)?.cookie).toBe(ML_CERTA.cookie);
  });
});
