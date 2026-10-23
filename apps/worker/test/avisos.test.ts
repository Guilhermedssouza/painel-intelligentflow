// Fase 4B, Parte B: regras de aviso novas (sem_marketplace, sem_grupo_ativo, rodada_com_erro, fila_vazia,
// ml_aprovados_parados) avaliadas no tick do agendador, com banco em memória SEM RLS e relógio controlado.

import { describe, expect, it } from 'vitest';
import { tick } from '../src/automacoes/agendador';
import type { Db } from '../src/db';
import { A, B } from './cenario';
import { BancoFalso } from './bancoFalso';

const MIN = 60_000;
const H = 60 * MIN;
/** 22/10/2026 15:00 em Brasília (janela 08:00–22:00: aberta desde 08:00, há 7 h). */
const T0 = Date.parse('2026-10-22T15:00:00-03:00');
const iso = (ms: number) => new Date(ms).toISOString();

let n = 0;
const id = () => `00000000-0000-4000-a000-${String(++n).padStart(12, '0')}`;

function montar(agora = T0) {
  const banco = new BancoFalso();
  let relogio = agora;
  const db = banco as unknown as Db;
  const rodar = () => tick({ db, agora: () => relogio, enfileirarRodada: async () => {} });
  // sem_destino_efetivo (Parte C) tem arquivo próprio (grupoLojaDestino.test.ts): aqui os grupos de fixture não têm destino.
  const abertos = (conta = A.conta) =>
    banco.linhas('alerts').filter((a) => a.account_id === conta && a.resolved_at == null && a.code !== 'sem_destino_efetivo').map((a) => a.code as string).sort();
  const alertas = () => banco.linhas('alerts').filter((a) => a.code !== 'sem_destino_efetivo');
  const conta = (c: string) => banco.linhas('accounts').push({ id: c });
  const loja = (c: string, status = 'conectado') => banco.linhas('marketplace_credentials').push({ account_id: c, marketplace: 'shopee', status });
  const grupo = (c: string, extra: Record<string, unknown> = {}) => {
    const g = { id: id(), account_id: c, active: true, ml_require_approval: true, ...extra };
    banco.linhas('dispatch_groups').push(g);
    return g.id as string;
  };
  const automacao = (c: string, extra: Record<string, unknown> = {}) => {
    const a = {
      id: id(), account_id: c, kind: 'grupo', group_id: null, dispatch_enabled: true, interval_min: 180, window_start: '08:00', window_end: '22:00',
      next_cycle_at: iso(agora + 99 * H), // não deixa o tick enfileirar nada
      ...extra,
    };
    banco.linhas('automations').push(a);
    return a.id as string;
  };
  const rodada = (c: string, automationId: string, status: string, startedMs: number) =>
    banco.linhas('automation_runs').push({ id: id(), account_id: c, automation_id: automationId, status, started_at: iso(startedMs) });
  const envio = (c: string, extra: Record<string, unknown>) =>
    banco.linhas('dispatches').push({ id: id(), account_id: c, status: 'enviado', created_at: iso(relogio - MIN), ...extra });
  const item = (c: string, extra: Record<string, unknown>) =>
    banco.linhas('queue_items').push({ id: id(), account_id: c, marketplace: 'mercadolivre', status: 'aprovado', created_at: iso(relogio - 4 * H), ...extra });
  return { banco, alertas, rodar, abertos, conta, loja, grupo, automacao, rodada, envio, item, passar: (ms: number) => (relogio += ms), agora: () => relogio };
}

describe('sem_marketplace e sem_grupo_ativo', () => {
  it('conta nova sem loja e sem grupo: abre os dois (crítico e info), com ação interna; uma vez só', async () => {
    const t = montar();
    t.conta(A.conta);
    await t.rodar();
    await t.rodar();
    expect(t.abertos()).toEqual(['sem_grupo_ativo', 'sem_marketplace']);
    expect(t.banco.linhas('alerts')).toHaveLength(2);
    const mk = t.banco.linhas('alerts').find((a) => a.code === 'sem_marketplace')!;
    expect(mk).toMatchObject({ level: 'critico', action_label: 'Conectar marketplace', action_href: '/marketplaces' });
    expect(t.banco.linhas('alerts').find((a) => a.code === 'sem_grupo_ativo')).toMatchObject({ level: 'info', action_href: '/grupos' });
  });

  it('resolve sozinho quando a loja conecta e o grupo ativa; loja com erro não conta como conectada', async () => {
    const t = montar();
    t.conta(A.conta);
    t.loja(A.conta, 'erro');
    const g = t.grupo(A.conta, { active: false });
    await t.rodar();
    expect(t.abertos()).toEqual(['sem_grupo_ativo', 'sem_marketplace']);
    t.banco.linhas('marketplace_credentials')[0]!.status = 'conectado';
    t.banco.linhas('dispatch_groups').find((x) => x.id === g)!.active = true;
    await t.rodar();
    expect(t.abertos()).toEqual([]);
    expect(t.banco.linhas('alerts').every((a) => a.resolved_at)).toBe(true);
  });

  it('uma conta nunca vê nem abre aviso da outra (account_id)', async () => {
    const t = montar();
    t.conta(A.conta);
    t.conta(B.conta);
    t.loja(B.conta);
    t.grupo(B.conta);
    await t.rodar();
    expect(t.abertos(A.conta)).toEqual(['sem_grupo_ativo', 'sem_marketplace']);
    expect(t.abertos(B.conta)).toEqual([]);
    // a loja e o grupo da B não "salvam" a A
    expect(t.banco.linhas('alerts').every((a) => a.account_id === A.conta)).toBe(true);
  });
});

describe('rodada_com_erro', () => {
  const base = () => {
    const t = montar();
    t.conta(A.conta);
    t.loja(A.conta);
    const g = t.grupo(A.conta);
    const a = t.automacao(A.conta, { group_id: g });
    t.envio(A.conta, { automation_id: a }); // evita fila_vazia no cenário
    return { t, a };
  };

  it('abre (crítico) quando a última rodada terminou em erro; não duplica; resolve quando a seguinte termina sem erro', async () => {
    const { t, a } = base();
    t.rodada(A.conta, a, 'concluida', T0 - 5 * H);
    t.rodada(A.conta, a, 'erro', T0 - 2 * H);
    await t.rodar();
    await t.rodar();
    expect(t.abertos()).toEqual(['rodada_com_erro']);
    expect(t.alertas()).toHaveLength(1);
    expect(t.alertas()[0]).toMatchObject({ level: 'critico', action_label: 'Ver automações', action_href: '/automacoes' });
    t.rodada(A.conta, a, 'rodando', T0 - 1 * H); // rodando não decide: o erro continua valendo
    await t.rodar();
    expect(t.abertos()).toEqual(['rodada_com_erro']);
    t.banco.linhas('automation_runs').find((r) => r.status === 'rodando')!.status = 'concluida';
    await t.rodar();
    expect(t.abertos()).toEqual([]);
  });

  it('erro antigo seguido de rodada boa não abre; erro de automação da outra conta não aparece na minha', async () => {
    const { t, a } = base();
    t.rodada(A.conta, a, 'erro', T0 - 5 * H);
    t.rodada(A.conta, a, 'fim_da_janela', T0 - 2 * H);
    t.conta(B.conta);
    t.loja(B.conta);
    const gb = t.grupo(B.conta);
    const ab = t.automacao(B.conta, { group_id: gb });
    t.envio(B.conta, { automation_id: ab });
    t.rodada(B.conta, ab, 'erro', T0 - 1 * H);
    await t.rodar();
    expect(t.abertos(A.conta)).toEqual([]);
    expect(t.abertos(B.conta)).toEqual(['rodada_com_erro']);
  });
});

describe('fila_vazia', () => {
  const base = (extra: Record<string, unknown> = {}) => {
    const t = montar();
    t.conta(A.conta);
    t.loja(A.conta);
    const g = t.grupo(A.conta);
    const a = t.automacao(A.conta, { group_id: g, ...extra });
    return { t, a };
  };

  it('abre (atenção) com 6 h sem envio dentro da janela; não duplica; resolve quando volta a enviar', async () => {
    const { t, a } = base();
    t.envio(t.banco.linhas('accounts')[0]!.id as string, { automation_id: a, created_at: iso(T0 - 6 * H - MIN) });
    await t.rodar();
    await t.rodar();
    expect(t.abertos()).toEqual(['fila_vazia']);
    expect(t.alertas()).toHaveLength(1);
    expect(t.alertas()[0]).toMatchObject({ level: 'atencao', action_href: '/automacoes' });
    t.envio(A.conta, { automation_id: a, created_at: iso(T0 - 5 * MIN) });
    await t.rodar();
    expect(t.abertos()).toEqual([]);
  });

  it('não abre com envio nas últimas 6 h', async () => {
    const { t, a } = base();
    t.envio(A.conta, { automation_id: a, created_at: iso(T0 - 5 * H) });
    await t.rodar();
    expect(t.abertos()).toEqual([]);
  });

  it('não abre fora da janela da automação', async () => {
    const { t } = base({ window_start: '08:00', window_end: '12:00' }); // 15:00 está fora
    await t.rodar();
    expect(t.abertos()).toEqual([]);
  });

  it('não abre logo depois que a janela abriu (o silêncio da noite não conta)', async () => {
    const { t } = base({ window_start: '14:30', window_end: '22:00' }); // abriu há 30 min
    await t.rodar();
    expect(t.abertos()).toEqual([]);
  });

  it('não abre com a automação pausada/desligada, nem com "Pausar todas"', async () => {
    const { t, a } = base();
    t.banco.linhas('automation_settings').push({ account_id: A.conta, paused_all: true });
    await t.rodar();
    expect(t.abertos()).toEqual([]);
    t.banco.linhas('automation_settings')[0]!.paused_all = false;
    Object.assign(t.banco.linhas('automations').find((x) => x.id === a)!, { dispatch_enabled: false, paused_reason: '3 falhas seguidas' });
    await t.rodar();
    expect(t.abertos()).toEqual([]);
  });

  it('só olha os envios da PRÓPRIA conta: envio recente da outra conta não esconde a fila vazia', async () => {
    const { t, a } = base();
    t.envio(B.conta, { automation_id: a, created_at: iso(T0 - MIN) });
    await t.rodar();
    expect(t.abertos()).toEqual(['fila_vazia']);
  });
});

describe('ml_aprovados_parados', () => {
  const base = (grupoExtra: Record<string, unknown> = {}) => {
    const t = montar();
    t.conta(A.conta);
    t.loja(A.conta);
    const g = t.grupo(A.conta, grupoExtra);
    const a = t.automacao(A.conta, { group_id: g });
    t.envio(A.conta, { automation_id: a, marketplace: 'shopee', group_id: g }); // não é fila_vazia
    return { t, g, a };
  };

  it('abre (atenção) com ML aprovado há mais de 3 h e nenhum ML saindo; não duplica; resolve quando o ML sai', async () => {
    const { t, g } = base();
    t.item(A.conta, { group_id: g });
    await t.rodar();
    await t.rodar();
    expect(t.abertos()).toEqual(['ml_aprovados_parados']);
    expect(t.alertas()).toHaveLength(1);
    expect(t.alertas()[0]).toMatchObject({ level: 'atencao', action_label: 'Ver produção', action_href: '/producao' });
    t.envio(A.conta, { marketplace: 'mercadolivre', group_id: g });
    await t.rodar();
    expect(t.abertos()).toEqual([]);
  });

  it('não abre: aprovado há menos de 3 h, só pendente, grupo sem exigir aprovação, ou fora da janela', async () => {
    const { t, g } = base();
    t.item(A.conta, { group_id: g, created_at: iso(T0 - 2 * H) });
    t.item(A.conta, { group_id: g, status: 'pendente' });
    await t.rodar();
    expect(t.abertos()).toEqual([]);

    const semExigir = base({ ml_require_approval: false });
    semExigir.t.item(A.conta, { group_id: semExigir.g });
    await semExigir.t.rodar();
    expect(semExigir.t.abertos()).toEqual([]);

    const fora = base();
    fora.t.item(A.conta, { group_id: fora.g });
    Object.assign(fora.t.banco.linhas('automations')[0]!, { window_start: '08:00', window_end: '12:00' });
    await fora.t.rodar();
    expect(fora.t.abertos()).toEqual([]);
  });

  it('item da outra conta não abre aviso na minha', async () => {
    const { t, g } = base();
    t.conta(B.conta);
    t.item(B.conta, { group_id: g });
    await t.rodar();
    expect(t.abertos(A.conta)).toEqual([]);
  });
});
