// Fase 4A: rodadas da automação, agendador e anti-ban, ponta a ponta no worker (banco em memória SEM RLS,
// Telegram e Evolution falsos, lojas falsas, relógio controlado).
//
// Cobre: itens por rodada por canal (o 4º só no Telegram), teto por destino somando duas automações, dedupe por
// destino entre grupos diferentes, pausa após 3 falhas seguidas, "Pausar todas" interrompendo a rodada,
// WhatsApp desconectado não trava o Telegram (+ aviso crítico), fim da janela, máx./dia do grupo, tick com
// next_cycle_at ancorado, recuperação no boot, Rodar agora e isolamento conta A × B nas rotas novas.

import type { Offer } from '@intelligentflow/core';
import { describe, expect, it, vi } from 'vitest';
import { segundoPlanoQueRegistra } from '../src/app';
import { Paradas } from '../src/automacoes/paradas';
import { atrasoJitterMs } from '../src/automacoes/parametros';
import { log } from '../src/log';
import { comPrazo, comTimeout, ErroTempoEsgotado } from '../src/marketplaces/comTimeout';
import { ErroTelegram } from '../src/telegram/api';
import { A, B, DESTINO_A, DESTINO_B, GRUPO_WA_A, INSTANCIA_A, cenario } from './cenario';
import { adaptadorFalso, conectarLoja, corpoGrupo, oferta } from './ajudas';

/** 07/10/2026 10:00 em Brasília (dentro da janela 08:00–22:00). */
const T0 = Date.parse('2026-10-07T10:00:00-03:00');
const MIN = 60_000;

type Corpo = Record<string, any>;
const json = async (r: Response) => (await r.json()) as Corpo;

interface Opcoes {
  ofertas?: (b: { keyword: string }) => Offer[];
  wa?: 'conectado' | 'desconectado';
  respostasTg?: Record<string, unknown>;
  aliexpress?: ReturnType<typeof adaptadorFalso>;
  /** Chamado a cada espera entre posts (antes de o relógio andar). */
  aoEsperar?: (ms: number) => Promise<void> | void;
  /** Prazo por chamada à loja dentro da rodada (Fase 4B); o teste encurta para não esperar 35 s. */
  timeoutMarketplaceMs?: number;
  /** Jitter no início das rodadas agendadas (JITTER_MAX_SEGUNDOS). Padrão dos testes: sem jitter. */
  jitterMaxSeg?: number;
}

async function montar(o: Opcoes = {}) {
  let relogio = T0;
  const esperasRodada: number[] = [];
  let n = 0;
  const loja = adaptadorFalso('shopee', (b) => (o.ofertas ? o.ofertas(b) : Array.from({ length: 12 }, () => oferta(`p${++n}`))));
  const c = cenario({ sendPhoto: () => ({ message_id: 11 }), sendMessage: () => ({ message_id: 12 }), ...(o.respostasTg as object) } as never, {
    agora: () => relogio,
    gruposWa: true,
    adaptadores: { shopee: loja, ...(o.aliexpress ? { aliexpress: o.aliexpress } : {}) },
    timeoutMarketplaceMs: o.timeoutMarketplaceMs,
    jitterMaxSeg: o.jitterMaxSeg,
    esperarRodada: async (ms) => {
      esperasRodada.push(ms);
      await o.aoEsperar?.(ms);
      relogio += ms;
    },
  });
  await conectarLoja(c.pedir, A, 'shopee');
  await conectarLoja(c.pedir, B, 'shopee');
  if (o.aliexpress) await conectarLoja(c.pedir, A, 'aliexpress');
  if ((o.wa ?? 'conectado') === 'conectado') {
    c.canalWa(A.conta)!.status = 'conectado';
    c.evo.criar(INSTANCIA_A, 'open');
  }

  const grupo = async (extra: Record<string, unknown> = {}, quem: 'A' | 'B' = 'A') => {
    const r = await c.pedir(quem === 'A' ? A : B, 'POST', '/groups', corpoGrupo(quem, { destination_ids: quem === 'A' ? [DESTINO_A, GRUPO_WA_A] : [DESTINO_B], max_offers_day: 50, ...extra }));
    if (r.status !== 201) throw new Error(`grupo: ${await r.text()}`);
    return ((await r.json()) as { grupo: { id: string } }).grupo.id;
  };
  const automacao = async (groupId: string, extra: Record<string, unknown> = {}, quem = A) => {
    const r = await c.pedir(quem, 'POST', '/automations', { kind: 'grupo', group_id: groupId, dispatch_enabled: true, send_whatsapp: true, ...extra });
    if (r.status !== 201) throw new Error(`automação: ${await r.text()}`);
    return ((await r.json()) as { automacao: { id: string } }).automacao.id;
  };
  const rodar = (id: string, gatilho: 'agenda' | 'manual' = 'agenda', conta = A.conta) => c.automacoes.rodar(conta, id, gatilho, relogio);
  const postsTg = () => c.tg.chamadas.filter((x) => ['sendPhoto', 'sendMessage'].includes(x.metodo));
  const postsWa = () => c.evo.chamadas.filter((x) => x.caminho.startsWith('/message/send'));
  const enviados = (destino: string) => c.banco.linhas('dispatches').filter((d) => d.destination_id === destino && d.status === 'enviado');
  const rodada = (runId: string) => c.banco.linhas('automation_runs').find((r) => r.id === runId)!;
  return { ...c, loja, grupo, automacao, rodar, postsTg, postsWa, enviados, rodada, esperasRodada, agora: () => relogio, passar: (ms: number) => (relogio += ms) };
}

describe('rodada: itens por rodada POR CANAL e intervalo entre posts', () => {
  it('TG 4 / WA 3: o 4º item vai só para o Telegram; intervalos TG 60–180 s e WA 120–300 s', async () => {
    const t = await montar();
    const g = await t.grupo();
    const id = await t.automacao(g, { items_per_round_tg: 4, items_per_round_wa: 3 });
    const r = await t.rodar(id);
    expect(r).toMatchObject({ iniciada: true, status: 'concluida', enviadosTg: 4, enviadosWa: 3 });
    expect(t.enviados(DESTINO_A)).toHaveLength(4);
    expect(t.enviados(GRUPO_WA_A)).toHaveLength(3);
    // os 3 do WhatsApp são os 3 primeiros do Telegram (mesma ordem)
    const tg = t.enviados(DESTINO_A).map((d) => d.queue_item_id);
    expect(t.enviados(GRUPO_WA_A).map((d) => d.queue_item_id)).toEqual(tg.slice(0, 3));
    // aleatorio fixo em 0.5 → TG 120 s (3 esperas) e WA 210 s (2 esperas)
    expect(t.esperasRodada.filter((ms) => ms === 120_000)).toHaveLength(3);
    expect(t.esperasRodada.filter((ms) => ms === 210_000)).toHaveLength(2);
    // dispatches carregam a automação e a rodada
    expect(t.enviados(DESTINO_A).every((d) => d.automation_id === id && d.run_id === (r as { runId: string }).runId)).toBe(true);
    // itens que saíram: 'enviado'; os reservados que sobraram voltaram para a fila
    const fila = t.banco.linhas('queue_items').filter((i) => i.group_id === g);
    expect(fila.filter((i) => i.status === 'enviado')).toHaveLength(4);
    expect(fila.filter((i) => i.status === 'enviando')).toHaveLength(0);
    expect(fila.every((i) => i.source === 'automacao')).toBe(true);
  });

  it('"Enviar no WhatsApp" desligado (padrão): nada vai para o WhatsApp', async () => {
    const t = await montar();
    const g = await t.grupo();
    const id = await t.automacao(g, { send_whatsapp: undefined, items_per_round_tg: 2 });
    await t.rodar(id);
    expect(t.postsWa()).toHaveLength(0);
    expect(t.postsTg()).toHaveLength(2);
  });

  it('uma rodada por automação por vez (a segunda não começa)', async () => {
    let segunda: unknown;
    const t = await montar({ aoEsperar: async () => void (segunda ??= await t.rodar(id)) });
    const g = await t.grupo();
    const id = await t.automacao(g, { items_per_round_tg: 2 });
    await t.rodar(id);
    expect(segunda).toEqual({ iniciada: false, motivo: 'Já há uma rodada desta automação em andamento.' });
  });
});

describe('anti-ban: tetos por destino somando automações', () => {
  it('duas automações no mesmo canal: o teto por hora do destino soma as duas e o resto fica para a próxima', async () => {
    const t = await montar();
    await t.pedir(A, 'POST', '/automations/caps', { cap_hour_tg: 5 });
    const tecnologia = await t.automacao(await t.grupo({ name: 'Tecnologia' }), { items_per_round_tg: 3, send_whatsapp: false });
    const achados = await t.automacao(await t.grupo({ name: 'Achados do dia' }), { items_per_round_tg: 10, send_whatsapp: false });
    await t.rodar(tecnologia);
    const r = await t.rodar(achados);
    expect(t.enviados(DESTINO_A)).toHaveLength(5);
    expect(r).toMatchObject({ enviadosTg: 2 });
    expect(JSON.stringify(t.rodada((r as { runId: string }).runId).notes)).toMatch(/teto por hora do destino/);
    // a próxima hora libera de novo
    t.passar(61 * MIN);
    await t.rodar(achados);
    expect(t.enviados(DESTINO_A).length).toBeGreaterThan(5);
  });

  it('teto do dia por destino (Telegram) e teto por instância do WhatsApp', async () => {
    const t = await montar();
    await t.pedir(A, 'POST', '/automations/caps', { cap_day_tg: 2, cap_hour_wa_instance: 1 });
    const id = await t.automacao(await t.grupo(), { items_per_round_tg: 5, items_per_round_wa: 3 });
    await t.rodar(id);
    expect(t.enviados(DESTINO_A)).toHaveLength(2);
    expect(t.enviados(GRUPO_WA_A)).toHaveLength(1);
  });

  it('máx./dia do grupo vale na automação', async () => {
    const t = await montar();
    const id = await t.automacao(await t.grupo({ max_offers_day: 3 }), { items_per_round_tg: 10, send_whatsapp: false });
    await t.rodar(id);
    t.passar(3 * 60 * MIN);
    const r = await t.rodar(id);
    expect(t.enviados(DESTINO_A)).toHaveLength(3);
    expect(JSON.stringify(t.rodada((r as { runId: string }).runId).notes)).toMatch(/máx\.\/dia do grupo atingido/);
  });
});

describe('dedupe por destino entre grupos diferentes', () => {
  it('o mesmo produto (mesmo id ou título parecido) não volta ao canal vindo de outro grupo', async () => {
    const t = await montar({
      ofertas: () => [oferta('fone-i12', { title: 'Fone Bluetooth TWS i12 Sem Fio' }), oferta('mouse', { title: 'Mouse Gamer M711' })],
    });
    const g1 = await t.automacao(await t.grupo({ name: 'Tecnologia', keywords_required: ['fone', 'mouse'] }), { send_whatsapp: false });
    await t.rodar(g1);
    expect(t.enviados(DESTINO_A)).toHaveLength(2);
    // outro grupo, mesmo canal; a loja agora traz o mesmo fone com outro id (outra loja/relistado)
    t.loja.search = async () => [oferta('fone-outro-id', { title: 'Fones de Ouvido Bluetooth i12 TWS sem fio' }), oferta('mouse')];
    const g2 = await t.automacao(await t.grupo({ name: 'Achados do dia', keywords_required: ['fone', 'mouse'] }), { send_whatsapp: false });
    t.passar(30 * MIN);
    await t.rodar(g2);
    expect(t.enviados(DESTINO_A)).toHaveLength(2);
  });
});

describe('reconferências antes de CADA post', () => {
  it('dedupe: outra automação mandou o próximo produto no canal durante a rodada → esse post é pulado', async () => {
    let feito = false;
    const t = await montar({
      aoEsperar: () => {
        if (feito) return;
        feito = true;
        // enquanto esta rodada espera, outro grupo manda no mesmo canal o produto que viria a seguir
        const proximo = t.banco.linhas('queue_items').find((i) => i.status === 'enviando' && !t.enviados(DESTINO_A).some((d) => d.queue_item_id === i.id))!;
        t.banco.linhas('dispatches').push({ id: crypto.randomUUID(), account_id: A.conta, destination_id: DESTINO_A, marketplace: proximo.marketplace, external_id: proximo.external_id, title: proximo.title, status: 'enviado', channel: 'telegram', created_at: new Date(t.agora()).toISOString() });
      },
    });
    const id = await t.automacao(await t.grupo(), { items_per_round_tg: 3, send_whatsapp: false });
    await t.rodar(id);
    const ids = t.enviados(DESTINO_A).map((d) => d.external_id);
    expect(new Set(ids).size).toBe(ids.length); // nenhum produto duas vezes no canal
    expect(t.postsTg()).toHaveLength(2);
  });

  it('"Pausar todas" gravado no banco por OUTRO processo (sem o sinal em memória) também para a rodada', async () => {
    let feito = false;
    const t = await montar({
      aoEsperar: () => {
        if (feito) return;
        feito = true;
        t.banco.linhas('automation_settings').push({ account_id: A.conta, paused_all: true });
      },
    });
    const id = await t.automacao(await t.grupo(), { items_per_round_tg: 4, send_whatsapp: false });
    expect(await t.rodar(id)).toMatchObject({ status: 'pausada', enviadosTg: 1 });
  });

  it('automação desligada no banco durante a rodada agendada → para no ponto', async () => {
    let feito = false;
    const t = await montar({
      aoEsperar: () => {
        if (feito) return;
        feito = true;
        t.banco.linhas('automations')[0]!.dispatch_enabled = false;
      },
    });
    const id = await t.automacao(await t.grupo(), { items_per_round_tg: 4, send_whatsapp: false });
    expect(await t.rodar(id)).toMatchObject({ status: 'pausada', enviadosTg: 1 });
  });
});

describe('falhas, pausas e WhatsApp', () => {
  it('3 falhas seguidas no mesmo destino: pausa a automação e abre aviso crítico', async () => {
    const t = await montar({ respostasTg: { sendPhoto: new ErroTelegram(400, 'Bad Request: chat not found'), sendMessage: new ErroTelegram(400, 'Bad Request: chat not found') } });
    const id = await t.automacao(await t.grupo(), { items_per_round_tg: 10, send_whatsapp: false });
    const r = await t.rodar(id);
    expect(r).toMatchObject({ status: 'pausada' });
    expect(t.banco.linhas('dispatches').filter((d) => d.status === 'falhou')).toHaveLength(3);
    const a = t.banco.linhas('automations').find((x) => x.id === id)!;
    expect(a.dispatch_enabled).toBe(false);
    expect(a.paused_reason).toMatch(/3 falhas seguidas/);
    expect(t.banco.linhas('alerts')).toEqual([expect.objectContaining({ account_id: A.conta, level: 'critico', code: `automacao_pausada:${id}` })]);
    // itens que não foram tentados voltaram para a fila
    expect(t.banco.linhas('queue_items').filter((i) => i.status === 'enviando')).toHaveLength(0);
  });

  it('"Pausar todas" interrompe a rodada em andamento na hora', async () => {
    let pausou = false;
    const t = await montar({
      aoEsperar: async () => {
        if (pausou) return;
        pausou = true;
        const r = await t.pedir(A, 'POST', '/automations/pause-all', { pausar: true });
        expect((await json(r)).rodadas_paradas).toBe(1);
      },
    });
    const id = await t.automacao(await t.grupo(), { items_per_round_tg: 5, send_whatsapp: false });
    const r = await t.rodar(id);
    expect(r).toMatchObject({ status: 'pausada', enviadosTg: 1, motivo: 'Todas as automações foram pausadas.' });
    expect(t.postsTg()).toHaveLength(1);
    expect(t.banco.linhas('queue_items').filter((i) => i.status === 'enviando')).toHaveLength(0);
    // com tudo pausado nada começa (agenda nem Rodar agora)
    expect(await t.rodar(id)).toMatchObject({ iniciada: false });
    expect((await t.pedir(A, 'POST', `/automations/${id}/run`)).status).toBe(409);
  });

  it('WhatsApp desconectado: a rodada segue só no Telegram, sem erro, e o tick abre aviso crítico', async () => {
    const t = await montar({ wa: 'desconectado' });
    const id = await t.automacao(await t.grupo(), { items_per_round_tg: 3, items_per_round_wa: 3 });
    const r = await t.rodar(id);
    expect(r).toMatchObject({ status: 'concluida', enviadosTg: 3, enviadosWa: 0 });
    expect(t.postsWa()).toHaveLength(0);
    expect(t.banco.linhas('dispatches').filter((d) => d.status === 'falhou')).toHaveLength(0);
    expect(JSON.stringify(t.rodada((r as { runId: string }).runId).notes)).toMatch(/WhatsApp desconectado/);
    // as regras novas da Parte B (ex.: sem_grupo_ativo da conta B, que não tem grupo) também rodam no tick; aqui só o do WhatsApp
    const avisosWa = () => t.banco.linhas('alerts').filter((a) => a.code === 'wa_desconectado');
    await t.automacoes.tick();
    expect(avisosWa()).toEqual([expect.objectContaining({ account_id: A.conta, level: 'critico', code: 'wa_desconectado' })]);
    // não duplica o aviso; reconectou → resolve
    await t.automacoes.tick();
    expect(avisosWa()).toHaveLength(1);
    t.canalWa(A.conta)!.status = 'conectado';
    await t.automacoes.tick();
    expect(avisosWa()[0]!.resolved_at).toBeTruthy();
  });

  it('a rodada para no fim da janela e registra', async () => {
    const t = await montar();
    const id = await t.automacao(await t.grupo(), { items_per_round_tg: 10, send_whatsapp: false, window_start: '08:00', window_end: '10:05' });
    const r = await t.rodar(id); // 10:00, 2 min por post → cabem 3 posts antes das 10:05
    expect(r).toMatchObject({ status: 'fim_da_janela', enviadosTg: 3 });
    expect(t.banco.linhas('queue_items').filter((i) => i.status === 'enviando')).toHaveLength(0);
  });
});

describe('modo geral na rodada', () => {
  it('AliExpress: categoria diferente a cada rodada (sem repetir a anterior); Shopee sem palavra; lojas intercaladas', async () => {
    let k = 0;
    const ali = adaptadorFalso('aliexpress', (b) =>
      Array.from({ length: 6 }, () => oferta(`ae-${++k}`, { marketplace: 'aliexpress', affiliateUrl: 'https://s.click.aliexpress.com/e/_x' })).map((o) => ({ ...o, title: `${b.keyword} produto ${o.externalId}` })),
    );
    const t = await montar({ ofertas: () => Array.from({ length: 6 }, () => oferta(`sh-${++k}`)), aliexpress: ali });
    const id = await t.automacao(await t.grupo({ keywords_required: [], marketplaces: ['shopee', 'aliexpress'] }), { items_per_round_tg: 6, send_whatsapp: false });
    await t.rodar(id);
    t.passar(3 * 60 * MIN);
    await t.rodar(id);
    const cats = ali.buscas.map((b) => b.keyword);
    expect(cats[0]).toBe('fone');
    expect(new Set(cats).size).toBe(2);
    expect(t.loja.buscas.every((b) => b.keyword === '')).toBe(true);
    // ordem do envio da 1ª rodada: lojas intercaladas
    const primeira = t.enviados(DESTINO_A).slice(0, 6).map((d) => d.marketplace);
    for (let i = 1; i < primeira.length; i++) expect(primeira[i]).not.toBe(primeira[i - 1]);
  });
});

describe('agendador (tick) e boot', () => {
  it('jitter: a rodada vencida espera o atraso estável da automação, sai UMA vez e a agenda não se mexe enquanto espera', async () => {
    const t = await montar({ jitterMaxSeg: 600 });
    const id = await t.automacao(await t.grupo(), { items_per_round_tg: 1, send_whatsapp: false });
    const auto = () => t.banco.linhas('automations').find((a) => a.id === id)!;
    const programada = Date.parse('2026-10-07T11:00:00-03:00');
    const atraso = atrasoJitterMs(id, programada, 600, 10 * MIN); // limite = 10 min, só para o teste conferir o teto
    t.passar(60 * MIN); // 11:00:00 em ponto
    const proximaAntes = auto().next_cycle_at;
    if (atraso > 0) {
      expect((await t.automacoes.tick()).enfileiradas).toHaveLength(0);
      expect(auto().next_cycle_at).toBe(proximaAntes); // nada gravado enquanto espera
    }
    t.passar(10 * MIN); // 11:10: passou de qualquer atraso possível (máx. 600 s)
    const r = await t.automacoes.tick();
    expect(r.enfileiradas).toEqual([{ contaId: A.conta, automacaoId: id, programada }]);
    expect(auto().next_cycle_at).toBe(new Date(Date.parse('2026-10-07T14:00:00-03:00')).toISOString());
    expect((await t.automacoes.tick()).enfileiradas).toHaveLength(0); // sem duplicar
    await t.aguardarEnvios();
    expect(t.postsTg()).toHaveLength(1);
  });

  it('jitter 0 (padrão): roda no primeiro tick depois do horário, como antes', async () => {
    const t = await montar({ jitterMaxSeg: 0 });
    const id = await t.automacao(await t.grupo(), { items_per_round_tg: 1, send_whatsapp: false });
    t.passar(60 * MIN);
    expect((await t.automacoes.tick()).enfileiradas).toHaveLength(1);
    expect(id).toBeTruthy();
  });

  it('next_cycle_at ancorado: ligar às 10:00 com 3h agenda 11:00; o tick só roda quando vence, uma vez', async () => {
    const t = await montar();
    const id = await t.automacao(await t.grupo(), { items_per_round_tg: 1, send_whatsapp: false });
    const auto = () => t.banco.linhas('automations').find((a) => a.id === id)!;
    expect(auto().next_cycle_at).toBe(new Date(Date.parse('2026-10-07T11:00:00-03:00')).toISOString());
    expect((await t.automacoes.tick()).enfileiradas).toHaveLength(0);
    t.passar(60 * MIN + 40 * MIN); // 11:40, atrasado
    const r = await t.automacoes.tick();
    expect(r.enfileiradas).toEqual([{ contaId: A.conta, automacaoId: id, programada: Date.parse('2026-10-07T11:00:00-03:00') }]);
    expect(auto().next_cycle_at).toBe(new Date(Date.parse('2026-10-07T14:00:00-03:00')).toISOString());
    await t.aguardarEnvios();
    expect(t.postsTg()).toHaveLength(1);
    expect((await t.automacoes.tick()).enfileiradas).toHaveLength(0);
  });

  it('horários do grupo viram os horários das rodadas', async () => {
    const t = await montar();
    const id = await t.automacao(await t.grupo({ peak_hours: [12, 18] }), { interval_min: 30 });
    expect(t.banco.linhas('automations').find((a) => a.id === id)!.next_cycle_at).toBe(new Date(Date.parse('2026-10-07T12:00:00-03:00')).toISOString());
    const painel = await json(await t.pedir(A, 'POST', '/automations/painel'));
    expect(painel.automacoes[0].previa).toBe('Próximas rodadas: 12h, 18h, 12h, 18h…');
    expect(painel.automacoes[0].aviso_horarios).toBe('Marcado: o grupo posta nestas horas. Vazio: posta no intervalo da automação.');
  });

  it('boot: rodada presa vira "interrompida"; item que já saiu fica enviado, o resto volta para a fila', async () => {
    const t = await montar();
    const g = await t.grupo();
    const id = await t.automacao(g);
    const run = { id: crypto.randomUUID(), account_id: A.conta, automation_id: id, status: 'rodando', started_at: new Date(T0).toISOString() };
    t.banco.linhas('automation_runs').push(run);
    const item = (eid: string) => ({ id: crypto.randomUUID(), account_id: A.conta, group_id: g, marketplace: 'shopee', external_id: eid, title: eid, status: 'enviando', run_id: run.id, created_at: new Date(T0).toISOString() });
    const saiu = item('saiu');
    const naoSaiu = item('nao-saiu');
    t.banco.linhas('queue_items').push(saiu, naoSaiu);
    t.banco.linhas('dispatches').push({ id: crypto.randomUUID(), account_id: A.conta, queue_item_id: saiu.id, run_id: run.id, status: 'enviado', created_at: new Date(T0).toISOString() });
    expect(await t.automacoes.recuperar()).toBe(1);
    expect(t.rodada(run.id)).toMatchObject({ status: 'interrompida' });
    expect(t.banco.linhas('queue_items').find((i) => i.id === saiu.id)).toMatchObject({ status: 'enviado' });
    expect(t.banco.linhas('queue_items').find((i) => i.id === naoSaiu.id)).toMatchObject({ status: 'pendente', run_id: null });
    // depois da recuperação a automação roda de novo
    expect(await t.rodar(id)).toMatchObject({ iniciada: true });
  });
});

describe('rotas /automations', () => {
  it('validação: mínimo 15 min, um por grupo, padrões do dono', async () => {
    const t = await montar();
    const g = await t.grupo();
    expect((await t.pedir(A, 'POST', '/automations', { group_id: g, interval_min: 10 })).status).toBe(400);
    const r = await t.pedir(A, 'POST', '/automations', { group_id: g });
    expect(r.status).toBe(201);
    expect((await json(r)).automacao).toMatchObject({ interval_min: 180, window_start: '08:00', window_end: '22:00', items_per_round_tg: 10, items_per_round_wa: 3, send_whatsapp: false, dispatch_enabled: false });
    expect((await t.pedir(A, 'POST', '/automations', { group_id: g })).status).toBe(409);
  });

  it('Rodar agora: 202 e uma rodada em segundo plano', async () => {
    const t = await montar();
    const id = await t.automacao(await t.grupo(), { items_per_round_tg: 2, send_whatsapp: false, dispatch_enabled: false });
    const r = await t.pedir(A, 'POST', `/automations/${id}/run`);
    expect(r.status).toBe(202);
    await t.aguardarEnvios();
    expect(t.postsTg()).toHaveLength(2);
  });

  it('painel: cards, "x / teto hoje" por destino, aviso fixo do WhatsApp e conflito Mix × automação da mesma loja', async () => {
    const t = await montar();
    const g = await t.grupo();
    const id = await t.automacao(g, { items_per_round_tg: 2, send_whatsapp: false });
    await t.rodar(id);
    await t.pedir(A, 'POST', '/automations', { kind: 'mix', group_ids: [g], mix_marketplaces: ['shopee'], dispatch_enabled: true });
    const p = await json(await t.pedir(A, 'POST', '/automations/painel'));
    expect(p.aviso_whatsapp).toBe('Comece com poucos posts por rodada no WhatsApp. Número novo que dispara muito é banido.');
    expect(p.destinos.find((d: Corpo) => d.id === DESTINO_A)).toMatchObject({ hoje: 2, teto_dia: 60 });
    expect(p.cards.ultimo_disparo).toBeTruthy();
    expect(p.cards.buscados_hoje).toBeGreaterThan(0);
    expect(p.automacoes.every((a: Corpo) => a.conflitos.length === 1)).toBe(true);
    expect(p.automacoes[0].ultima_rodada).toMatchObject({ sent_tg: 2, status: 'concluida' });
  });

  it('isolamento A × B: B não vê, não edita, não roda, não exclui e não usa grupo da A; Pausar todas da B não para a A', async () => {
    const t = await montar();
    const gA = await t.grupo();
    const idA = await t.automacao(gA, { items_per_round_tg: 1, send_whatsapp: false });
    const gB = await t.grupo({}, 'B');
    expect((await t.pedir(B, 'POST', '/automations', { group_id: gA })).status).toBe(404);
    expect((await t.pedir(B, 'POST', `/automations/${idA}`, { group_id: gB })).status).toBe(404);
    expect((await t.pedir(B, 'POST', `/automations/${idA}/active`, { ativo: false })).status).toBe(404);
    expect((await t.pedir(B, 'POST', `/automations/${idA}/run`)).status).toBe(404);
    expect((await t.pedir(B, 'DELETE', `/automations/${idA}`)).status).toBe(404);
    expect((await t.pedir(B, 'POST', '/automations', { kind: 'mix', group_ids: [gA] })).status).toBe(404);
    const pB = await json(await t.pedir(B, 'POST', '/automations/painel'));
    expect(pB.automacoes).toEqual([]);
    expect(pB.destinos).toEqual([]);
    await t.pedir(B, 'POST', '/automations/pause-all', { pausar: true });
    await t.pedir(B, 'POST', '/automations/caps', { cap_day_tg: 1 });
    expect(await t.rodar(idA)).toMatchObject({ iniciada: true, enviadosTg: 1 });
    expect(t.banco.linhas('automations').find((a) => a.id === idA)!.dispatch_enabled).toBe(true);
    // o executor também não roda automação da A pela conta B
    expect(await t.automacoes.rodar(B.conta, idA, 'manual')).toEqual({ iniciada: false, motivo: 'Automação não encontrada.' });
  });
});

// ===== Fase 4B =====

const PENDURADA = Symbol('rodada pendurada');
/** Espera a promessa, mas desiste depois de `ms` (a rodada pendurada NÃO pode travar o teste). */
const ateOuPendurada = <T>(p: Promise<T>, ms = 3000) => Promise.race([p, new Promise<typeof PENDURADA>((r) => setTimeout(() => r(PENDURADA), ms))]);
const nuncaResponde = () => new Promise<never>(() => undefined);

describe('4B/1: marketplace pendurado não trava a rodada', () => {
  const aliexpressOk = () => {
    let k = 0;
    return adaptadorFalso('aliexpress', () => Array.from({ length: 6 }, () => oferta(`ae-${++k}`, { marketplace: 'aliexpress', affiliateUrl: 'https://s.click.aliexpress.com/e/_x' })));
  };

  it('a busca da Shopee pendura: a rodada termina, o motivo próprio aparece e a AliExpress é processada normalmente', async () => {
    const ali = aliexpressOk();
    const t = await montar({ aliexpress: ali, timeoutMarketplaceMs: 40 });
    t.loja.search = nuncaResponde;
    const id = await t.automacao(await t.grupo({ marketplaces: ['shopee', 'aliexpress'] }), { items_per_round_tg: 3, send_whatsapp: false });
    const r = await ateOuPendurada(t.rodar(id));
    expect(r).not.toBe(PENDURADA);
    // Em "Todos" a quantidade da rodada se divide entre as lojas (3 → 2 por loja): a que pendurou não rende nada.
    expect(r).toMatchObject({ iniciada: true, status: 'concluida', enviadosTg: 2 });
    const run = t.rodada((r as { runId: string }).runId);
    expect(run.status).toBe('concluida');
    expect(run.finished_at).toBeTruthy();
    expect(run.discards).toContainEqual(expect.objectContaining({ chave: 'loja_sem_resposta', rotulo: expect.stringContaining('não respondeu a tempo'), total: 1 }));
    expect(JSON.stringify(run.notes)).toMatch(/Shopee: A Shopee não respondeu a tempo/);
    // O motivo de loja que não respondeu não é descarte de produto: não entra no total de descartados.
    expect(run.discarded).toBe(0);
    // A outra loja foi buscada e postada normalmente; a que pendurou não postou nada.
    expect(ali.buscas.length).toBeGreaterThan(0);
    const postados = t.banco.linhas('dispatches').filter((d) => d.status === 'enviado');
    expect(postados).toHaveLength(2);
    expect(postados.every((d) => d.marketplace === 'aliexpress')).toBe(true);
    expect(t.banco.linhas('automation_runs').filter((x) => x.status === 'rodando')).toHaveLength(0);
  });

  it('o link curto da Shopee pendura: o lote fica sem link curto, a rodada termina e a AliExpress segue', async () => {
    const ali = aliexpressOk();
    const t = await montar({ aliexpress: ali, timeoutMarketplaceMs: 40 });
    t.loja.linksCurtos = nuncaResponde;
    const id = await t.automacao(await t.grupo({ marketplaces: ['shopee', 'aliexpress'] }), { items_per_round_tg: 3, send_whatsapp: false });
    const r = await ateOuPendurada(t.rodar(id));
    expect(r).not.toBe(PENDURADA);
    expect(r).toMatchObject({ iniciada: true, status: 'concluida' });
    const run = t.rodada((r as { runId: string }).runId);
    expect(run.discards).toContainEqual(expect.objectContaining({ chave: 'loja_sem_resposta' }));
    expect(t.banco.linhas('dispatches').filter((d) => d.status === 'enviado' && d.marketplace === 'aliexpress').length).toBeGreaterThan(0);
  });

  it('depois de uma rodada com loja pendurada a automação roda de novo (a trava foi solta)', async () => {
    const t = await montar({ aliexpress: aliexpressOk(), timeoutMarketplaceMs: 40 });
    const original = t.loja.search;
    t.loja.search = nuncaResponde;
    const id = await t.automacao(await t.grupo({ marketplaces: ['shopee', 'aliexpress'] }), { items_per_round_tg: 2, send_whatsapp: false });
    await ateOuPendurada(t.rodar(id));
    t.loja.search = original;
    t.passar(3 * 60 * MIN);
    expect(await ateOuPendurada(t.rodar(id))).toMatchObject({ iniciada: true, status: 'concluida' });
  });

  it('comTimeout: cada chamada à loja tem prazo (busca, link curto, rebusca, link); chamada rápida passa intacta', async () => {
    const lenta = { ...adaptadorFalso('shopee', []), search: nuncaResponde, linksCurtos: nuncaResponde, buscarPorId: nuncaResponde, affiliateLink: nuncaResponde };
    const a = comTimeout(lenta, 20, 'Shopee');
    for (const chamada of [() => a.search({}, { keyword: 'x', limite: 1 }), () => a.linksCurtos!({}, []), () => a.buscarPorId!({}, '1'), () => a.affiliateLink({}, oferta(1))]) {
      const e = await chamada().catch((x) => x);
      expect(e).toBeInstanceOf(ErroTempoEsgotado);
      expect(e).toMatchObject({ tipo: 'temporario', codigo: 'timeout_rodada' });
      expect(e.mensagem).toMatch(/Shopee não respondeu a tempo/);
    }
    const rapida = comTimeout(adaptadorFalso('shopee', [[oferta(1)]]), 1000, 'Shopee');
    expect(await rapida.search({}, { keyword: 'x', limite: 1 })).toHaveLength(1);
    // erro da própria loja passa como estava (não vira "tempo esgotado")
    await expect(comPrazo('Shopee', 1000, () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
  });
});

describe('4B/3: progresso parcial gravado durante a rodada', () => {
  it('a tela vê buscados, na fila e enviados crescendo enquanto a rodada está "rodando"', async () => {
    const vistos: { status: unknown; fetched: unknown; queued: unknown; sent_tg: unknown }[] = [];
    let runAtual = '';
    const t = await montar({
      aoEsperar: () => {
        const l = t.banco.linhas('automation_runs').find((x) => x.status === 'rodando')!;
        runAtual = String(l.id);
        vistos.push({ status: l.status, fetched: l.fetched, queued: l.queued, sent_tg: l.sent_tg });
      },
    });
    const id = await t.automacao(await t.grupo(), { items_per_round_tg: 4, send_whatsapp: false });
    const r = await t.rodar(id);
    // 3 esperas (antes do 2º, 3º e 4º post): em cada uma a linha já mostra o que saiu até ali
    expect(vistos.map((v) => v.sent_tg)).toEqual([1, 2, 3]);
    expect(vistos.every((v) => v.status === 'rodando' && Number(v.fetched) > 0 && Number(v.queued) > 0)).toBe(true);
    expect(runAtual).toBe((r as { runId: string }).runId);
    // o fechamento confirma os mesmos números finais
    expect(t.rodada(runAtual)).toMatchObject({ status: 'concluida', sent_tg: 4 });
  });

  it('logo depois da busca, ANTES do primeiro post, a linha já mostra buscados e na fila', async () => {
    let antesDoPrimeiroPost: Record<string, unknown> | null = null;
    const t = await montar({
      respostasTg: {
        sendPhoto: () => {
          antesDoPrimeiroPost ??= { ...t.banco.linhas('automation_runs').find((x) => x.status === 'rodando')! };
          return { message_id: 11 };
        },
      },
    });
    const id = await t.automacao(await t.grupo(), { items_per_round_tg: 2, send_whatsapp: false });
    await t.rodar(id);
    expect(antesDoPrimeiroPost).toMatchObject({ status: 'rodando', sent_tg: 0 });
    expect(Number(antesDoPrimeiroPost!.fetched)).toBeGreaterThan(0);
    expect(Number(antesDoPrimeiroPost!.queued)).toBeGreaterThan(0);
  });

  it('falha ao gravar o progresso não derruba a rodada', async () => {
    const t = await montar();
    const id = await t.automacao(await t.grupo(), { items_per_round_tg: 2, send_whatsapp: false });
    const from = t.banco.from.bind(t.banco);
    let falhas = 0;
    t.banco.from = (tabela: string) => {
      const q = from(tabela);
      if (tabela !== 'automation_runs') return q;
      const upd = q.update.bind(q);
      q.update = ((campos: Record<string, unknown>) => {
        if ('sent_tg' in campos && !('status' in campos)) {
          falhas++;
          throw new Error('banco fora do ar (só no progresso)');
        }
        return upd(campos);
      }) as typeof q.update;
      return q;
    };
    const r = await t.rodar(id);
    expect(falhas).toBeGreaterThan(0);
    expect(r).toMatchObject({ iniciada: true, status: 'concluida', enviadosTg: 2 });
    expect(t.rodada((r as { runId: string }).runId)).toMatchObject({ status: 'concluida', sent_tg: 2 });
  });
});

describe('4B/4: exceção no prólogo da rodada fecha como erro', () => {
  it('registrar o sinal de parada estoura: erro registrado, rodada "erro", e a automação roda de novo sem reiniciar', async () => {
    const t = await montar();
    const id = await t.automacao(await t.grupo(), { items_per_round_tg: 2, send_whatsapp: false });
    const erro = vi.spyOn(log, 'erro').mockImplementation(() => undefined);
    const registrar = vi.spyOn(Paradas.prototype, 'registrar').mockImplementationOnce(() => {
      throw new Error('falha no prólogo');
    });
    try {
      const r = await ateOuPendurada(t.rodar(id));
      expect(r).not.toBe(PENDURADA);
      expect(r).toMatchObject({ iniciada: true, status: 'erro', enviadosTg: 0 });
      const run = t.rodada((r as { runId: string }).runId);
      // (a) o erro foi registrado no log
      expect(erro.mock.calls.map((c) => String(c[0])).join('\n')).toMatch(/rodada falhou.*falha no prólogo/);
      // (b) a rodada fechou como erro, com motivo e hora de fim — nada ficou "rodando"
      expect(run).toMatchObject({ status: 'erro' });
      expect(run.reason).toMatch(/Erro inesperado/);
      expect(run.finished_at).toBeTruthy();
      expect(t.banco.linhas('automation_runs').filter((x) => x.status === 'rodando')).toHaveLength(0);
      // (c) a mesma automação roda de novo em seguida (o índice único não ficou preso)
      expect(registrar).toHaveBeenCalledTimes(1);
      t.passar(MIN);
      expect(await t.rodar(id)).toMatchObject({ iniciada: true, status: 'concluida', enviadosTg: 2 });
    } finally {
      registrar.mockRestore();
      erro.mockRestore();
    }
  });

  it('o segundo plano sempre registra o que escapar (Rodar agora / Enviar agora)', async () => {
    const erro = vi.spyOn(log, 'erro').mockImplementation(() => undefined);
    try {
      const recebidas: Promise<unknown>[] = [];
      const bg = segundoPlanoQueRegistra((p) => void recebidas.push(p));
      bg(Promise.reject(new Error('estourou lá no fundo')));
      await Promise.all(recebidas); // a promessa entregue já está protegida: não rejeita
      expect(erro).toHaveBeenCalledTimes(1);
      expect(String(erro.mock.calls[0]![0])).toMatch(/segundo-plano.*estourou lá no fundo/);
      // sem destino (produção) também registra, e não deixa rejeição sem tratamento
      segundoPlanoQueRegistra()(Promise.reject(new Error('sem destino')));
      await new Promise((r) => setTimeout(r, 0));
      expect(erro).toHaveBeenCalledTimes(2);
    } finally {
      erro.mockRestore();
    }
  });
});

describe('4B/2: /automations/painel sem N+1', () => {
  /** Banco com ida e volta de `ms` por consulta (VPS → Supabase ≈ 50 ms em produção). */
  function comLatencia(banco: { from: (t: string) => any }, ms: number) {
    const from = banco.from.bind(banco);
    banco.from = (tabela: string) => {
      const q = from(tabela);
      const entao = q.then.bind(q);
      q.then = (a: any, b: any) => new Promise<void>((r) => setTimeout(r, ms)).then(() => entao(a, b));
      return q;
    };
  }
  async function montarCom(n: number) {
    const t = await montar();
    for (let i = 0; i < n; i++) {
      const extra = `0000000${i}-0000-4000-a000-0000000000e${i}`;
      t.banco.linhas('destinations').push({ id: extra, account_id: A.conta, channel: 'telegram', external_id: `-1009${i}`, name: `Extra ${i}`, active: true, is_admin: true });
      const g = await t.grupo({ name: `Grupo ${i}`, destination_ids: [DESTINO_A, extra] });
      await t.automacao(g, { send_whatsapp: false });
    }
    return t;
  }
  const consultasDoPainel = async (t: Awaited<ReturnType<typeof montarCom>>) => {
    const antes = t.banco.consultas.length;
    const r = await t.pedir(A, 'POST', '/automations/painel');
    expect(r.status).toBe(200);
    const tabelas = t.banco.consultas.slice(antes).map((c) => c.tabela);
    return { tabelas, corpo: await json(r) };
  };

  it('grupos, ligações e destinos saem em UMA consulta cada, não importa quantas automações/grupos há', async () => {
    const um = await consultasDoPainel(await montarCom(1));
    const seis = await consultasDoPainel(await montarCom(6));
    for (const tabela of ['automation_groups', 'dispatch_groups', 'dispatch_group_destinations', 'automations', 'destinations']) {
      expect(um.tabelas.filter((x) => x === tabela), `${tabela} com 1 automação`).toHaveLength(1);
      expect(seis.tabelas.filter((x) => x === tabela), `${tabela} com 6 automações`).toHaveLength(1);
    }
    // a tela recebe a mesma estrutura de sempre
    expect(seis.corpo.automacoes).toHaveLength(6);
    expect(seis.corpo.automacoes.every((a: Corpo) => a.grupos.length === 1 && a.lojas.includes('shopee'))).toBe(true);
    expect(seis.corpo.destinos).toHaveLength(7); // DESTINO_A + 6 extras
    expect(Object.keys(seis.corpo).sort()).toEqual(['agora', 'automacoes', 'aviso_whatsapp', 'cards', 'configuracoes', 'destinos', 'ok']);
  });

  it('com 50 ms por consulta e 6 automações, o painel responde em menos de 1/2 do tempo de uma fila sequencial', async () => {
    const t = await montarCom(6);
    comLatencia(t.banco, 50);
    const ini = Date.now();
    await consultasDoPainel(t);
    const ms = Date.now() - ini;
    // ~5 idas e voltas em sequência (≈ 250 ms). O laço antigo fazia mais de 40 (≈ 2 s).
    expect(ms).toBeLessThan(900);
  });
});
