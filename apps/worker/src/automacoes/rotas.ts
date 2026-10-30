// Rotas da tela Automações (JWT → conta pelo middleware; NADA do corpo escolhe a conta).
//
// POST   /automations/painel           tudo o que a tela mostra (automações, cards, tetos, uso por destino, avisos)
// POST   /automations                  criar (uma por grupo de disparo, ou Mix)
// POST   /automations/:id              salvar
// POST   /automations/:id/active       { ativo } liga/desliga (desligar para a rodada em andamento)
// DELETE /automations/:id              excluir
// POST   /automations/:id/run          "Rodar agora": uma rodada imediata, respeitando os tetos (202, segundo plano)
// POST   /automations/pause-all        { pausar } "Pausar todas" (efeito imediato, inclusive na rodada em andamento)
// POST   /automations/caps             tetos por destino (hora/dia por canal) e por instância do WhatsApp

import {
  ehGrupoGeral,
  marketplaceInfo,
  modoAgenda,
  podeUsarIntervalo,
  previaRodadas,
  proximaRodada,
  validarAutomacao,
  validarTetos,
  type ConfigAgenda,
  type LinhaGrupo,
  type Marketplace,
} from '@intelligentflow/core';
import { Hono } from 'hono';
import { contaDaRequisicao, type ComConta } from '../conta';
import { checar, type Db } from '../db';
import { planoDaConta } from '../plano';
import { enviadosNoDestino } from '../dbFila';
import { grupoDaConta, marketplacesConectados } from '../dbGrupos';
import { inicioDoDiaBrasilia } from '../tempo';
import { ehUuid } from '../uuid';
import {
  atualizarAutomacao,
  automacaoDaConta,
  automacaoDoGrupo,
  configuracoes,
  criarAutomacao,
  excluirAutomacao,
  listarAutomacoes,
  salvarConfiguracoes,
  ultimasRodadas,
  type LinhaAutomacao,
} from './db';
import type { ServicoAutomacoes } from './servico';

export interface DepsRotasAutomacoes {
  db: Db;
  agora: () => number;
  servico: ServicoAutomacoes;
  segundoPlano: (p: Promise<unknown>) => void;
}

const AVISO_WHATSAPP = 'Comece com poucos posts por rodada no WhatsApp. Número novo que dispara muito é banido.';
const AVISO_HORARIOS = 'Marcado: o grupo posta nestas horas. Vazio: posta no intervalo da automação.';

function configAgenda(a: Pick<LinhaAutomacao, 'kind' | 'interval_min' | 'window_start' | 'window_end'>, grupo: LinhaGrupo | null): ConfigAgenda {
  return {
    intervaloMin: a.interval_min,
    janelaInicio: a.window_start,
    janelaFim: a.window_end,
    horasGrupo: a.kind === 'grupo' ? (grupo?.peak_hours ?? []) : [],
  };
}

export function rotasAutomacoes(deps: DepsRotasAutomacoes): Hono<ComConta> {
  const app = new Hono<ComConta>();
  const iso = () => new Date(deps.agora()).toISOString();

  async function gruposDaConta(contaId: string, ids: string[]): Promise<LinhaGrupo[] | null> {
    const grupos: LinhaGrupo[] = [];
    for (const id of ids) {
      const g = await grupoDaConta(deps.db, contaId, id);
      if (!g) return null;
      grupos.push(g);
    }
    return grupos;
  }

  /** Corpo validado → campos + grupos (todos da conta). */
  async function prepararCorpo(contaId: string, corpo: unknown, idAtual: string | null) {
    const v = validarAutomacao(corpo);
    if (!v.ok) return { erro: v.erros.join(' '), status: 400 as const };
    const d = v.dados;
    // Intervalo mínimo do plano (servidor, 30/10/2026).
    const intervalo = podeUsarIntervalo(await planoDaConta(deps.db, contaId), d.interval_min);
    if (!intervalo.ok) return { erro: intervalo.erro, status: 403 as const };
    const ids = d.kind === 'grupo' ? [d.group_id!] : d.group_ids;
    const grupos = await gruposDaConta(contaId, ids);
    if (!grupos) return { erro: 'Grupo de disparo não encontrado.', status: 404 as const };
    if (d.kind === 'grupo') {
      const existente = await automacaoDoGrupo(deps.db, contaId, d.group_id!);
      if (existente && existente.id !== idAtual) return { erro: 'Esse grupo já tem uma automação. Edite a que já existe.', status: 409 as const };
    }
    const config = configAgenda(d, grupos[0] ?? null);
    const proxima = d.dispatch_enabled ? new Date(proximaRodada(config, deps.agora() - 1)).toISOString() : null;
    const { group_ids: _, ...campos } = d;
    return { campos: { ...campos, next_cycle_at: proxima }, grupos: grupos.map((g) => g.id) };
  }

  app.post('/automations/painel', async (c) => {
    const contaId = contaDaRequisicao(c);
    const agora = deps.agora();
    const hoje = inicioDoDiaBrasilia(agora);
    // Latência VPS → Supabase ≈ 50 ms por ida e volta: nada de consulta dentro de laço. Tudo o que não depende de
    // outra consulta sai junto, e o que depende vem em lote (`in`) para todas as automações/grupos de uma vez.
    const [autos, cfg, rodadas, conectadas, frescos, ultimo] = await Promise.all([
      listarAutomacoes(deps.db, contaId),
      configuracoes(deps.db, contaId),
      ultimasRodadas(deps.db, contaId, new Date(agora - 7 * 86_400_000).toISOString()),
      marketplacesConectados(deps.db, contaId),
      deps.db.from('queue_items').select('id', { count: 'exact', head: true }).eq('account_id', contaId).in('status', ['pendente', 'aprovado']),
      deps.db.from('dispatches').select('created_at').eq('account_id', contaId).eq('status', 'enviado').order('created_at', { ascending: false }).limit(1),
    ]);
    checar(frescos);
    const emAndamento = new Set(deps.servico.paradas.emAndamento(contaId));

    // Automação → grupos (só os da conta) → destinos de cada grupo: uma consulta por nível, não por automação/grupo.
    const ligacoesGrupos = autos.length
      ? (checar(await deps.db.from('automation_groups').select('automation_id, group_id').in('automation_id', autos.map((a) => a.id))) as { automation_id: string; group_id: string }[])
      : [];
    const idsGrupos = [...new Set(ligacoesGrupos.map((l) => l.group_id))];
    const buscarGrupos = async () => checar(await deps.db.from('dispatch_groups').select('*').eq('account_id', contaId).in('id', idsGrupos)) as LinhaGrupo[];
    const buscarDestinosDosGrupos = async () =>
      checar(await deps.db.from('dispatch_group_destinations').select('group_id, destination_id').in('group_id', idsGrupos)) as { group_id: string; destination_id: string }[];
    const [gruposDaContaTodos, ligacoesDestinos] = idsGrupos.length ? await Promise.all([buscarGrupos(), buscarDestinosDosGrupos()]) : [[], []];
    const destinosDoGrupo = new Map<string, string[]>();
    for (const l of ligacoesDestinos) destinosDoGrupo.set(l.group_id, [...(destinosDoGrupo.get(l.group_id) ?? []), l.destination_id]);

    const lista = [];
    const destinosPorAuto = new Map<string, Set<string>>();
    const lojasPorAuto = new Map<string, Marketplace[]>();
    for (const a of autos) {
      const meus = new Set(ligacoesGrupos.filter((l) => l.automation_id === a.id).map((l) => l.group_id));
      const grupos = gruposDaContaTodos.filter((g) => meus.has(g.id));
      const destinos = new Set<string>(grupos.flatMap((g) => destinosDoGrupo.get(g.id) ?? []));
      destinosPorAuto.set(a.id, destinos);
      const lojas = a.kind === 'mix' ? (a.mix_marketplaces.length ? a.mix_marketplaces : conectadas) : [...new Set(grupos.flatMap((g) => g.marketplaces))];
      lojasPorAuto.set(a.id, lojas);
      const config = configAgenda(a, grupos[0] ?? null);
      const modo = modoAgenda(config);
      const ultima = rodadas.find((r) => r.automation_id === a.id) ?? null;
      lista.push({
        ...a,
        grupos: grupos.map((g) => ({ id: g.id, name: g.name, marketplaces: g.marketplaces, peak_hours: g.peak_hours, geral: ehGrupoGeral(g), active: g.active })),
        lojas,
        previa: previaRodadas(config, agora, 4),
        modo_agenda: modo,
        aviso_horarios: a.kind === 'grupo' ? AVISO_HORARIOS : 'No Mix os horários de cada grupo não valem: o Mix segue o intervalo.',
        em_andamento: emAndamento.has(a.id),
        ultima_rodada: ultima,
        conflitos: [] as string[],
      });
    }

    // Mix + automação individual da mesma loja no mesmo destino = post duplicado.
    for (const mix of lista.filter((a) => a.kind === 'mix' && a.dispatch_enabled)) {
      for (const outra of lista.filter((a) => a.kind === 'grupo' && a.dispatch_enabled)) {
        const lojas = lojasPorAuto.get(mix.id)!.filter((m) => lojasPorAuto.get(outra.id)!.includes(m));
        const destinos = [...destinosPorAuto.get(mix.id)!].filter((d) => destinosPorAuto.get(outra.id)!.has(d));
        if (lojas.length && destinos.length) {
          const t = `O Mix e a automação de "${outra.grupos[0]?.name ?? 'grupo'}" mandam ${lojas.map((m) => marketplaceInfo(m).nome).join(', ')} para o mesmo destino. Desligue uma das duas para não duplicar.`;
          mix.conflitos.push(t);
          outra.conflitos.push(t);
        }
      }
    }

    // Uso de hoje por destino ("x / teto hoje"), somando todas as automações e o manual.
    const idsDestinos = [...new Set(lista.flatMap((a) => [...destinosPorAuto.get(a.id)!]))];
    const destinos = idsDestinos.length
      ? (checar(await deps.db.from('destinations').select('id, name, channel, external_id, active').eq('account_id', contaId).in('id', idsDestinos)) as {
          id: string;
          name: string | null;
          channel: 'telegram' | 'whatsapp';
          external_id: string;
          active: boolean;
        }[])
      : [];
    const usoDestinos = await Promise.all(
      destinos.map(async (d) => {
        const [hojeN, ultimaHoraN] = await Promise.all([
          enviadosNoDestino(deps.db, contaId, d.id, hoje),
          enviadosNoDestino(deps.db, contaId, d.id, new Date(agora - 3_600_000).toISOString()),
        ]);
        return {
          id: d.id,
          name: d.name ?? d.external_id,
          channel: d.channel,
          active: d.active,
          hoje: hojeN,
          teto_dia: d.channel === 'telegram' ? cfg.cap_day_tg : cfg.cap_day_wa,
          ultima_hora: ultimaHoraN,
          teto_hora: d.channel === 'telegram' ? cfg.cap_hour_tg : cfg.cap_hour_wa,
        };
      }),
    );

    // Cards do topo.
    const buscadosHoje = rodadas.filter((r) => r.started_at >= hoje).reduce((n, r) => n + (r.fetched ?? 0), 0);
    const ultimoDisparo = checar(ultimo) as { created_at: string }[];

    return c.json({
      ok: true,
      agora: new Date(agora).toISOString(),
      configuracoes: cfg,
      automacoes: lista,
      destinos: usoDestinos,
      cards: { frescos: (frescos as { count?: number | null }).count ?? 0, buscados_hoje: buscadosHoje, ultimo_disparo: ultimoDisparo[0]?.created_at ?? null },
      aviso_whatsapp: AVISO_WHATSAPP,
    });
  });

  app.post('/automations', async (c) => {
    const contaId = contaDaRequisicao(c);
    const p = await prepararCorpo(contaId, await c.req.json().catch(() => null), null);
    if ('erro' in p) return c.json({ ok: false, erro: p.erro }, p.status);
    const a = await criarAutomacao(deps.db, contaId, p.campos, p.grupos, iso());
    return c.json({ ok: true, automacao: a }, 201);
  });

  app.post('/automations/caps', async (c) => {
    const contaId = contaDaRequisicao(c);
    const v = validarTetos(await c.req.json().catch(() => null));
    if (!v.ok) return c.json({ ok: false, erro: v.erros.join(' ') }, 400);
    await salvarConfiguracoes(deps.db, contaId, v.dados, iso());
    return c.json({ ok: true, configuracoes: await configuracoes(deps.db, contaId) });
  });

  app.post('/automations/pause-all', async (c) => {
    const contaId = contaDaRequisicao(c);
    const b = (await c.req.json().catch(() => ({}))) as { pausar?: unknown };
    if (typeof b.pausar !== 'boolean') return c.json({ ok: false, erro: 'Informe pausar: true ou false.' }, 400);
    await salvarConfiguracoes(deps.db, contaId, { paused_all: b.pausar, paused_all_at: b.pausar ? iso() : null }, iso());
    const paradas = b.pausar ? deps.servico.paradas.pararConta(contaId, 'Todas as automações foram pausadas.') : 0;
    return c.json({ ok: true, pausadas: b.pausar, rodadas_paradas: paradas });
  });

  app.post('/automations/:id', async (c) => {
    const contaId = contaDaRequisicao(c);
    const id = c.req.param('id');
    if (!ehUuid(id) || !(await automacaoDaConta(deps.db, contaId, id))) return c.json({ ok: false, erro: 'Automação não encontrada.' }, 404);
    const p = await prepararCorpo(contaId, await c.req.json().catch(() => null), id);
    if ('erro' in p) return c.json({ ok: false, erro: p.erro }, p.status);
    const a = await atualizarAutomacao(deps.db, contaId, id, { ...p.campos, ...(p.campos.dispatch_enabled ? { paused_reason: null, paused_at: null } : {}) }, p.grupos, iso());
    if (!p.campos.dispatch_enabled) deps.servico.paradas.parar(contaId, id, 'A automação foi desligada.');
    return c.json({ ok: true, automacao: a });
  });

  app.post('/automations/:id/active', async (c) => {
    const contaId = contaDaRequisicao(c);
    const id = c.req.param('id');
    const b = (await c.req.json().catch(() => ({}))) as { ativo?: unknown };
    if (typeof b.ativo !== 'boolean') return c.json({ ok: false, erro: 'Informe ativo: true ou false.' }, 400);
    const atual = ehUuid(id) ? await automacaoDaConta(deps.db, contaId, id) : null;
    if (!atual) return c.json({ ok: false, erro: 'Automação não encontrada.' }, 404);
    let proxima: string | null = null;
    if (b.ativo) {
      const grupo = atual.kind === 'grupo' && atual.group_id ? await grupoDaConta(deps.db, contaId, atual.group_id) : null;
      proxima = new Date(proximaRodada(configAgenda(atual, grupo), deps.agora() - 1)).toISOString();
    }
    const a = await atualizarAutomacao(
      deps.db,
      contaId,
      id,
      { dispatch_enabled: b.ativo, next_cycle_at: proxima, ...(b.ativo ? { paused_reason: null, paused_at: null } : {}) },
      null,
      iso(),
    );
    if (!b.ativo) deps.servico.paradas.parar(contaId, id, 'A automação foi desligada.');
    return c.json({ ok: true, automacao: a });
  });

  app.delete('/automations/:id', async (c) => {
    const contaId = contaDaRequisicao(c);
    const id = c.req.param('id');
    if (!ehUuid(id)) return c.json({ ok: false, erro: 'Automação não encontrada.' }, 404);
    deps.servico.paradas.parar(contaId, id, 'A automação foi excluída.');
    return (await excluirAutomacao(deps.db, contaId, id)) ? c.json({ ok: true }) : c.json({ ok: false, erro: 'Automação não encontrada.' }, 404);
  });

  app.post('/automations/:id/run', async (c) => {
    const contaId = contaDaRequisicao(c);
    const id = c.req.param('id');
    const a = ehUuid(id) ? await automacaoDaConta(deps.db, contaId, id) : null;
    if (!a) return c.json({ ok: false, erro: 'Automação não encontrada.' }, 404);
    if ((await configuracoes(deps.db, contaId)).paused_all) {
      return c.json({ ok: false, erro: 'Todas as automações estão pausadas. Retome no topo da tela para rodar.' }, 409);
    }
    const rodando = checar(await deps.db.from('automation_runs').select('id').eq('account_id', contaId).eq('automation_id', id).eq('status', 'rodando').limit(1)) as unknown[];
    if (rodando.length || deps.servico.paradas.emAndamento(contaId).includes(id)) {
      return c.json({ ok: false, erro: 'Já há uma rodada desta automação em andamento.' }, 409);
    }
    deps.segundoPlano(deps.servico.rodar(contaId, id, 'manual'));
    return c.json({ ok: true, status: 'rodando' }, 202);
  });

  return app;
}
