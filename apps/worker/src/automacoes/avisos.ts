// Regras de aviso avaliadas no tick do agendador (Fase 4B, Parte B). As decisões são funções puras de
// @intelligentflow/core (avisos.ts); aqui só se buscam os números, POR CONTA (todo filtro leva account_id), e se chama
// abrirAlerta / resolverAlerta (um aviso aberto por conta+código; some sozinho quando a causa some).
// Já existem e NÃO passam por aqui: wa_desconectado, ml_sessao_expirada, ml_credencial_recusada, automacao_pausada:<id>.

import { APROVACAO_PENDENTE_MS, aprovacaoPendente, CODIGOS_AVISO, filaVazia, mensagemAprovacaoPendente, janelaAtual, mensagemSemDestinoEfetivo, mlAprovadosParados, ML_APROVADO_PARADO_MS, rodadaComErro, semDestinoEfetivo, semGrupoAtivo, semMarketplace, type AutomacaoParaDestino } from '@intelligentflow/core';
import { abrirAlerta, alertasAbertos, resolverAlerta, type NovoAlerta } from '../alertas';
import { checar, type Db } from '../db';
import { log } from '../log';
import { configuracoes, idsGruposDaAutomacao, type LinhaAutomacao } from './db';

// ===== Lote (CORTE_LEITURA_POR_TICK) =====

/** Último status terminado de cada automação da conta, em lote. Automação ausente no resultado → fallback individual. */
async function ultimosStatusEmLote(db: Db, contaId: string, automacaoIds: string[]): Promise<Map<string, string | null>> {
  const mapa = new Map<string, string | null>();
  if (!automacaoIds.length) return mapa;
  const r = checar(
    await db.from('automation_runs').select('automation_id, status, started_at').eq('account_id', contaId).neq('status', 'rodando').in('automation_id', automacaoIds).order('started_at', { ascending: false }).limit(500),
  ) as { automation_id: string; status: string; started_at: string }[];
  for (const l of r) {
    if (!mapa.has(l.automation_id)) mapa.set(l.automation_id, l.status);
  }
  // Automações que não aparecem no lote: fallback individual (não confiar no LIMIT)
  for (const id of automacaoIds) {
    if (mapa.has(id)) continue;
    const s = await ultimoStatusDeRodadaIndividual(db, contaId, id);
    mapa.set(id, s);
  }
  return mapa;
}

/** Último envio (ms) de cada automação da conta, em lote. Automação ausente → fallback individual. */
async function ultimosEnviosMsEmLote(db: Db, contaId: string, automacaoIds: string[]): Promise<Map<string, number | null>> {
  const mapa = new Map<string, number | null>();
  if (!automacaoIds.length) return mapa;
  const r = checar(
    await db.from('dispatches').select('automation_id, created_at').eq('account_id', contaId).eq('status', 'enviado').in('automation_id', automacaoIds).order('created_at', { ascending: false }).limit(500),
  ) as { automation_id: string; created_at: string }[];
  for (const l of r) {
    if (!mapa.has(l.automation_id)) mapa.set(l.automation_id, Date.parse(l.created_at));
  }
  // Automações ausentes: fallback individual (não confiar no LIMIT)
  for (const id of automacaoIds) {
    if (mapa.has(id)) continue;
    const ms = await ultimoEnvioMsIndividual(db, contaId, id);
    mapa.set(id, ms);
  }
  return mapa;
}

/** Ligações automation_groups em lote (sem filtrar por conta: será filtrado em memória em avaliarAvisosDaConta). */
async function ligacoesGruposEmLote(db: Db, automacaoIds: string[]): Promise<{ automation_id: string; group_id: string }[]> {
  if (!automacaoIds.length) return [];
  return checar(
    await db.from('automation_groups').select('automation_id, group_id').in('automation_id', automacaoIds).limit(5000),
  ) as { automation_id: string; group_id: string }[];
}

const SEIS_HORAS_MS = 6 * 60 * 60_000;

/** Conjunto fixo dos códigos avaliados por avaliarAvisosDaConta. Outros códigos (automacao_pausada:*, ml_sessao_expirada, etc.) NÃO são tocados. */
const CODIGOS_AVALIADOS: Set<string> = new Set(Object.values(CODIGOS_AVISO));

async function aplicar(db: Db, contaId: string, code: string, abrir: boolean, aviso: Omit<NovoAlerta, 'code'>, iso: string): Promise<void> {
  if (!abrir) return resolverAlerta(db, contaId, code, iso);
  if (await abrirAlerta(db, contaId, { ...aviso, code }, iso)) log.aviso(`[avisos] ${code} aberto: conta=${contaId}`);
}

/** Variante que só chama o banco quando há divergência entre o estado desejado e os alertas já abertos. */
async function aplicarComDiferenca(db: Db, contaId: string, code: string, abrir: boolean, aviso: Omit<NovoAlerta, 'code'>, iso: string, abertos: Set<string>): Promise<void> {
  const jaAberto = abertos.has(code);
  if (abrir && jaAberto) return;
  if (!abrir && !jaAberto) return;
  return aplicar(db, contaId, code, abrir, aviso, iso);
}

async function contasDoSistema(db: Db, ligadas: LinhaAutomacao[]): Promise<string[]> {
  const contas = checar(await db.from('accounts').select('id').limit(5000)) as { id: string }[];
  return [...new Set([...contas.map((c) => c.id), ...ligadas.map((a) => a.account_id)])];
}

async function ultimoStatusDeRodadaIndividual(db: Db, contaId: string, automacaoId: string): Promise<string | null> {
  const r = checar(
    await db.from('automation_runs').select('status').eq('account_id', contaId).eq('automation_id', automacaoId).neq('status', 'rodando').order('started_at', { ascending: false }).limit(1),
  ) as { status: string }[];
  return r[0]?.status ?? null;
}

async function ultimoEnvioMsIndividual(db: Db, contaId: string, automacaoId: string): Promise<number | null> {
  const r = checar(
    await db.from('dispatches').select('created_at').eq('account_id', contaId).eq('automation_id', automacaoId).eq('status', 'enviado').order('created_at', { ascending: false }).limit(1),
  ) as { created_at: string }[];
  return r[0] ? Date.parse(r[0].created_at) : null;
}

/** Destinos ativos (por canal) de cada grupo da lista, sempre dentro da conta. */
async function destinosAtivosPorGrupo(db: Db, contaId: string, grupoIds: string[]): Promise<Map<string, { tg: boolean; wa: boolean }>> {
  const mapa = new Map<string, { tg: boolean; wa: boolean }>(grupoIds.map((g) => [g, { tg: false, wa: false }]));
  if (!grupoIds.length) return mapa;
  const ligacoes = checar(await db.from('dispatch_group_destinations').select('group_id, destination_id').in('group_id', grupoIds)) as { group_id: string; destination_id: string }[];
  if (!ligacoes.length) return mapa;
  const destinos = checar(
    await db.from('destinations').select('id, channel').eq('account_id', contaId).eq('active', true).in('id', ligacoes.map((l) => l.destination_id)),
  ) as { id: string; channel: string }[];
  const canal = new Map(destinos.map((d) => [d.id, d.channel]));
  for (const l of ligacoes) {
    const c = canal.get(l.destination_id);
    const m = mapa.get(l.group_id);
    if (!m || !c) continue;
    if (c === 'telegram') m.tg = true;
    else if (c === 'whatsapp') m.wa = true;
  }
  return mapa;
}

/** Dados pré-lidos em lote (CORTE_LEITURA_POR_TICK). Quando presente, evita consultas individuais. */
export interface DadosEmLote {
  statusRodadas: Map<string, string | null>;
  enviosMs: Map<string, number | null>;
  /** Ligações automation_groups em lote (bruto: filtrar contra dispatch_groups da conta em memória). */
  ligacoesGrupos: { automation_id: string; group_id: string }[];
}

interface GrupoComActive { id: string; name: string; ml_require_approval: boolean | null; require_approval: boolean | null; active: boolean }

/** Avalia as regras novas de UMA conta. `ligadas` = automações ligadas (dispatch_enabled) dessa conta. */
export async function avaliarAvisosDaConta(db: Db, contaId: string, ligadas: LinhaAutomacao[], agora: number, abertos?: Set<string>, lote?: DadosEmLote): Promise<void> {
  const iso = new Date(agora).toISOString();
  const ap = abertos
    ? (code: string, abrir: boolean, aviso: Omit<NovoAlerta, 'code'>) => aplicarComDiferenca(db, contaId, code, abrir, aviso, iso, abertos)
    : (code: string, abrir: boolean, aviso: Omit<NovoAlerta, 'code'>) => aplicar(db, contaId, code, abrir, aviso, iso);

  // sem_marketplace / sem_grupo_ativo
  const lojas = checar(await db.from('marketplace_credentials').select('marketplace').eq('account_id', contaId).eq('status', 'conectado').limit(50)) as unknown[];
  await ap(CODIGOS_AVISO.semMarketplace, semMarketplace(lojas.length), {
    level: 'critico',
    message: 'Nenhuma loja conectada: sem marketplace o sistema não busca ofertas. Conecte ao menos uma loja.',
    action_label: 'Conectar marketplace',
    action_href: '/marketplaces',
  });

  // B-2: leitura única de dispatch_groups SEM filtro active, trazendo a coluna active.
  //   main lê: .eq('active', true) para `grupos` (semGrupoAtivo, exigem, exigemTodas);
  //            SEM active em idsGruposDaAutomacao (gruposPorAutoLote) e nomes.
  //   Em lote: leitura única sem active; active=true aplicado em memória nos mesmos usos da main.
  //   Sem lote: query idêntica à main (active=true), sem a coluna extra.
  const gruposTodos: GrupoComActive[] = lote
    ? checar(await db.from('dispatch_groups').select('id, name, ml_require_approval, require_approval, active').eq('account_id', contaId).limit(500)) as GrupoComActive[]
    : [];
  const grupos = lote
    ? gruposTodos.filter((g) => g.active)
    : checar(await db.from('dispatch_groups').select('id, name, ml_require_approval, require_approval').eq('account_id', contaId).eq('active', true).limit(500)) as { id: string; name: string; ml_require_approval: boolean | null; require_approval: boolean | null }[];

  await ap(CODIGOS_AVISO.semGrupoAtivo, semGrupoAtivo(grupos.length), {
    level: 'info',
    message: 'Nenhum grupo de disparo ativo: crie ou ative um grupo para começar a enviar ofertas.',
    action_label: 'Criar grupo',
    action_href: '/grupos',
  });

  // Lote: construir gruposPorAuto filtrando as ligações brutas contra dispatch_groups da conta.
  // main: idsGruposDaAutomacao filtra por account_id e id, SEM filtro active → usamos gruposTodos (todos).
  let gruposPorAutoLote: Map<string, string[]> | undefined;
  if (lote) {
    const idsGruposConta = new Set(gruposTodos.map((g) => g.id));
    gruposPorAutoLote = new Map<string, string[]>();
    for (const l of lote.ligacoesGrupos) {
      if (!idsGruposConta.has(l.group_id)) continue;
      const lista = gruposPorAutoLote.get(l.automation_id);
      if (lista) lista.push(l.group_id);
      else gruposPorAutoLote.set(l.automation_id, [l.group_id]);
    }
  }

  // rodada_com_erro: a última rodada terminada de cada automação ligada
  const status: string[] = [];
  if (lote) {
    for (const a of ligadas) {
      const s = lote.statusRodadas.get(a.id) ?? null;
      if (s) status.push(s);
    }
  } else {
    for (const a of ligadas) {
      const s = await ultimoStatusDeRodadaIndividual(db, contaId, a.id);
      if (s) status.push(s);
    }
  }
  const erro = rodadaComErro(status);
  await ap(CODIGOS_AVISO.rodadaComErro, erro.abrir, {
    level: 'critico',
    message: erro.automacoes === 1 ? 'A última rodada de 1 automação terminou com erro. Veja o detalhe na tela Automações.' : `A última rodada de ${erro.automacoes} automações terminou com erro. Veja o detalhe na tela Automações.`,
    action_label: 'Ver automações',
    action_href: '/automacoes',
  });

  // fila_vazia: ligada, dentro da janela, sem envio há 6 h (a contagem começa quando a janela abre)
  const pausadaGeral = ligadas.length ? (await configuracoes(db, contaId)).paused_all : false;
  let vazias = 0;
  for (const a of ligadas) {
    const janela = janelaAtual({ janelaInicio: a.window_start, janelaFim: a.window_end }, agora);
    if (!janela) continue;
    const ultimo = lote ? (lote.enviosMs.get(a.id) ?? null) : await ultimoEnvioMsIndividual(db, contaId, a.id);
    if (filaVazia({ ligada: true, pausadaGeral, janela, agoraMs: agora, ultimoEnvioMs: ultimo })) vazias++;
  }
  await ap(CODIGOS_AVISO.filaVazia, vazias > 0, {
    level: 'atencao',
    message: `Nenhum post saiu nas últimas ${SEIS_HORAS_MS / 3_600_000} horas, dentro do horário da automação. A fila pode estar vazia ou as buscas não estão achando ofertas que passem nos filtros.`,
    action_label: 'Ver automações',
    action_href: '/automacoes',
  });

  // ml_aprovados_parados
  // main: exigem = grupos ATIVOS com ml_require_approval (active=true)
  const exigem = grupos.filter((g) => g.ml_require_approval !== false).map((g) => g.id);
  let antigos = 0;
  let envios = 0;
  let naJanela = false;
  if (exigem.length) {
    antigos = (checar(
      await db.from('queue_items').select('id').eq('account_id', contaId).eq('marketplace', 'mercadolivre').eq('status', 'aprovado').in('group_id', exigem).lte('created_at', new Date(agora - ML_APROVADO_PARADO_MS).toISOString()).limit(50),
    ) as unknown[]).length;
    if (antigos) {
      envios = (checar(
        await db.from('dispatches').select('id').eq('account_id', contaId).eq('marketplace', 'mercadolivre').eq('status', 'enviado').in('group_id', exigem).gte('created_at', new Date(agora - ML_APROVADO_PARADO_MS).toISOString()).limit(1),
      ) as unknown[]).length;
      if (!envios && !pausadaGeral) {
        for (const a of ligadas) {
          if (!janelaAtual({ janelaInicio: a.window_start, janelaFim: a.window_end }, agora)) continue;
          // main: idsGruposDaAutomacao filtra por account_id+id, SEM active → gruposPorAutoLote usa gruposTodos
          let cobertos: Set<string>;
          if (gruposPorAutoLote) {
            cobertos = new Set(gruposPorAutoLote.get(a.id) ?? []);
          } else {
            cobertos = new Set(await idsGruposDaAutomacao(db, contaId, a.id));
          }
          if (a.group_id) cobertos.add(a.group_id);
          if (exigem.some((g) => cobertos.has(g))) {
            naJanela = true;
            break;
          }
        }
      }
    }
  }
  await ap(CODIGOS_AVISO.mlAprovadosParados, mlAprovadosParados({ gruposQueExigemAprovacao: exigem.length, aprovadosAntigos: antigos, enviosMlUltimas3h: envios, automacaoNaJanela: naJanela }), {
    level: 'atencao',
    message: 'Há itens do Mercado Livre aprovados esperando há mais de 3 horas e nenhum do Mercado Livre saiu nesse tempo. Confira a Produção.',
    action_label: 'Ver produção',
    action_href: '/producao',
  });

  // aprovacao_pendente (5C)
  // main: exigemTodas = grupos ATIVOS com require_approval (active=true)
  const exigemTodas = grupos.filter((g) => g.require_approval === true);
  const esperando = new Map<string, number>();
  if (exigemTodas.length) {
    const antigas = checar(
      await db.from('queue_items').select('id, group_id').eq('account_id', contaId).eq('status', 'pendente').in('group_id', exigemTodas.map((g) => g.id)).lte('created_at', new Date(agora - APROVACAO_PENDENTE_MS).toISOString()).limit(500),
    ) as { id: string; group_id: string }[];
    for (const i of antigas) esperando.set(i.group_id, (esperando.get(i.group_id) ?? 0) + 1);
  }
  const maisEsperando = exigemTodas.filter((g) => esperando.has(g.id)).sort((a, b) => (esperando.get(b.id) ?? 0) - (esperando.get(a.id) ?? 0))[0];
  const totalEsperando = [...esperando.values()].reduce((x, y) => x + y, 0);
  await ap(CODIGOS_AVISO.aprovacaoPendente, aprovacaoPendente(totalEsperando), {
    level: 'atencao',
    message: mensagemAprovacaoPendente(totalEsperando, maisEsperando?.name ?? '', Math.max(0, esperando.size - 1)),
    action_label: 'Ver produção',
    action_href: '/producao',
  });

  // sem_destino_efetivo: automação ligada (e sem pausa) em que nenhum grupo tem destino que ela realmente usa
  // main: idsGruposDaAutomacao → SEM filtro active; nomes query → SEM filtro active
  const ativas = ligadas.filter((a) => a.dispatch_enabled && !a.paused_at);
  const idsPorAuto = new Map<string, string[]>();
  for (const a of ativas) {
    let ids: Set<string>;
    if (gruposPorAutoLote) {
      ids = new Set(gruposPorAutoLote.get(a.id) ?? []);
    } else {
      ids = new Set(await idsGruposDaAutomacao(db, contaId, a.id));
    }
    if (a.group_id) ids.add(a.group_id);
    idsPorAuto.set(a.id, [...ids]);
  }
  const todosIds = [...new Set([...idsPorAuto.values()].flat())];
  // main: nomes query não filtra por active → em lote usamos gruposTodos
  const nomes = new Map<string, string>();
  if (todosIds.length) {
    if (lote) {
      const pedidos = new Set(todosIds);
      for (const g of gruposTodos) if (pedidos.has(g.id)) nomes.set(g.id, g.name);
    } else {
      for (const g of checar(await db.from('dispatch_groups').select('id, name').eq('account_id', contaId).in('id', todosIds)) as { id: string; name: string }[]) nomes.set(g.id, g.name);
    }
  }
  const porGrupo = await destinosAtivosPorGrupo(db, contaId, [...nomes.keys()]);
  const entradas: AutomacaoParaDestino[] = ativas.map((a) => ({
    ligada: true,
    sendWhatsapp: a.send_whatsapp === true,
    grupos: (idsPorAuto.get(a.id) ?? []).filter((g) => nomes.has(g)).map((g) => ({ nome: nomes.get(g)!, telegramAtivo: porGrupo.get(g)?.tg ?? false, whatsappAtivo: porGrupo.get(g)?.wa ?? false })),
  }));
  const sd = semDestinoEfetivo(entradas);
  await ap(CODIGOS_AVISO.semDestinoEfetivo, sd.abrir, {
    level: 'critico',
    message: mensagemSemDestinoEfetivo(sd.grupo ?? ''),
    action_label: 'Ver grupos',
    action_href: '/grupos',
  });
}

/** Todas as contas, uma de cada vez; erro numa conta não derruba as outras (B-1: try/catch único por conta). */
export async function avaliarAvisos(db: Db, ligadas: LinhaAutomacao[], agora: number, corteAvisosDiferenca = false, corteLeituraPorTick = false): Promise<void> {
  for (const contaId of await contasDoSistema(db, ligadas)) {
    try {
      const daConta = ligadas.filter((a) => a.account_id === contaId);

      let abertos: Set<string> | undefined;
      if (corteAvisosDiferenca) {
        const todos = await alertasAbertos(db, contaId);
        abertos = new Set([...todos].filter((c) => CODIGOS_AVALIADOS.has(c)));
      }

      let lote: DadosEmLote | undefined;
      if (corteLeituraPorTick && daConta.length) {
        const ids = daConta.map((a) => a.id);
        const [statusRodadas, enviosMs, ligacoesGrupos] = await Promise.all([
          ultimosStatusEmLote(db, contaId, ids),
          ultimosEnviosMsEmLote(db, contaId, ids),
          ligacoesGruposEmLote(db, ids),
        ]);
        lote = { statusRodadas, enviosMs, ligacoesGrupos };
      }

      await avaliarAvisosDaConta(db, contaId, daConta, agora, abertos, lote);
    } catch (e) {
      log.erro(`[avisos] conta ${contaId}: ${(e as Error).message}`);
    }
  }
}
