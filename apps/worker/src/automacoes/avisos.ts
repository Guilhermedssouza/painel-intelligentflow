// Regras de aviso avaliadas no tick do agendador (Fase 4B, Parte B). As decisões são funções puras de
// @intelligentflow/core (avisos.ts); aqui só se buscam os números, POR CONTA (todo filtro leva account_id), e se chama
// abrirAlerta / resolverAlerta (um aviso aberto por conta+código; some sozinho quando a causa some).
// Já existem e NÃO passam por aqui: wa_desconectado, ml_sessao_expirada, ml_credencial_recusada, automacao_pausada:<id>.

import { CODIGOS_AVISO, filaVazia, janelaAtual, mlAprovadosParados, ML_APROVADO_PARADO_MS, rodadaComErro, semGrupoAtivo, semMarketplace } from '@intelligentflow/core';
import { abrirAlerta, resolverAlerta, type NovoAlerta } from '../alertas';
import { checar, type Db } from '../db';
import { log } from '../log';
import { configuracoes, idsGruposDaAutomacao, type LinhaAutomacao } from './db';

const SEIS_HORAS_MS = 6 * 60 * 60_000;

async function aplicar(db: Db, contaId: string, code: string, abrir: boolean, aviso: Omit<NovoAlerta, 'code'>, iso: string): Promise<void> {
  if (!abrir) return resolverAlerta(db, contaId, code, iso);
  if (await abrirAlerta(db, contaId, { ...aviso, code }, iso)) log.aviso(`[avisos] ${code} aberto: conta=${contaId}`);
}

async function contasDoSistema(db: Db, ligadas: LinhaAutomacao[]): Promise<string[]> {
  const contas = checar(await db.from('accounts').select('id').limit(5000)) as { id: string }[];
  return [...new Set([...contas.map((c) => c.id), ...ligadas.map((a) => a.account_id)])];
}

async function ultimoStatusDeRodada(db: Db, contaId: string, automacaoId: string): Promise<string | null> {
  const r = checar(
    await db.from('automation_runs').select('status').eq('account_id', contaId).eq('automation_id', automacaoId).neq('status', 'rodando').order('started_at', { ascending: false }).limit(1),
  ) as { status: string }[];
  return r[0]?.status ?? null;
}

async function ultimoEnvioMs(db: Db, contaId: string, automacaoId: string): Promise<number | null> {
  const r = checar(
    await db.from('dispatches').select('created_at').eq('account_id', contaId).eq('automation_id', automacaoId).eq('status', 'enviado').order('created_at', { ascending: false }).limit(1),
  ) as { created_at: string }[];
  return r[0] ? Date.parse(r[0].created_at) : null;
}

/** Avalia as regras novas de UMA conta. `ligadas` = automações ligadas (dispatch_enabled) dessa conta. */
export async function avaliarAvisosDaConta(db: Db, contaId: string, ligadas: LinhaAutomacao[], agora: number): Promise<void> {
  const iso = new Date(agora).toISOString();

  // sem_marketplace / sem_grupo_ativo
  const lojas = checar(await db.from('marketplace_credentials').select('marketplace').eq('account_id', contaId).eq('status', 'conectado').limit(50)) as unknown[];
  await aplicar(db, contaId, CODIGOS_AVISO.semMarketplace, semMarketplace(lojas.length), {
    level: 'critico',
    message: 'Nenhuma loja conectada: sem marketplace o sistema não busca ofertas. Conecte ao menos uma loja.',
    action_label: 'Conectar marketplace',
    action_href: '/marketplaces',
  }, iso);

  const grupos = checar(await db.from('dispatch_groups').select('id, ml_require_approval').eq('account_id', contaId).eq('active', true).limit(500)) as { id: string; ml_require_approval: boolean | null }[];
  await aplicar(db, contaId, CODIGOS_AVISO.semGrupoAtivo, semGrupoAtivo(grupos.length), {
    level: 'info',
    message: 'Nenhum grupo de disparo ativo: crie ou ative um grupo para começar a enviar ofertas.',
    action_label: 'Criar grupo',
    action_href: '/grupos',
  }, iso);

  // rodada_com_erro: a última rodada terminada de cada automação ligada
  const status: string[] = [];
  for (const a of ligadas) {
    const s = await ultimoStatusDeRodada(db, contaId, a.id);
    if (s) status.push(s);
  }
  const erro = rodadaComErro(status);
  await aplicar(db, contaId, CODIGOS_AVISO.rodadaComErro, erro.abrir, {
    level: 'critico',
    message: erro.automacoes === 1 ? 'A última rodada de 1 automação terminou com erro. Veja o detalhe na tela Automações.' : `A última rodada de ${erro.automacoes} automações terminou com erro. Veja o detalhe na tela Automações.`,
    action_label: 'Ver automações',
    action_href: '/automacoes',
  }, iso);

  // fila_vazia: ligada, dentro da janela, sem envio há 6 h (a contagem começa quando a janela abre)
  const pausadaGeral = ligadas.length ? (await configuracoes(db, contaId)).paused_all : false;
  let vazias = 0;
  for (const a of ligadas) {
    const janela = janelaAtual({ janelaInicio: a.window_start, janelaFim: a.window_end }, agora);
    if (!janela) continue;
    const ultimo = await ultimoEnvioMs(db, contaId, a.id);
    if (filaVazia({ ligada: true, pausadaGeral, janela, agoraMs: agora, ultimoEnvioMs: ultimo })) vazias++;
  }
  await aplicar(db, contaId, CODIGOS_AVISO.filaVazia, vazias > 0, {
    level: 'atencao',
    message: `Nenhum post saiu nas últimas ${SEIS_HORAS_MS / 3_600_000} horas, dentro do horário da automação. A fila pode estar vazia ou as buscas não estão achando ofertas que passem nos filtros.`,
    action_label: 'Ver automações',
    action_href: '/automacoes',
  }, iso);

  // ml_aprovados_parados
  const exigem = grupos.filter((g) => g.ml_require_approval !== false).map((g) => g.id);
  let antigos = 0;
  let envios = 0;
  let naJanela = false;
  if (exigem.length) {
    // Idade do item = desde a entrada na fila (created_at): a tabela não guarda QUANDO foi aprovado (sem migration, docs/03-FASES.md).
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
          const cobertos = new Set(await idsGruposDaAutomacao(db, contaId, a.id));
          if (a.group_id) cobertos.add(a.group_id);
          if (exigem.some((g) => cobertos.has(g))) {
            naJanela = true;
            break;
          }
        }
      }
    }
  }
  await aplicar(db, contaId, CODIGOS_AVISO.mlAprovadosParados, mlAprovadosParados({ gruposQueExigemAprovacao: exigem.length, aprovadosAntigos: antigos, enviosMlUltimas3h: envios, automacaoNaJanela: naJanela }), {
    level: 'atencao',
    message: 'Há itens do Mercado Livre aprovados esperando há mais de 3 horas e nenhum do Mercado Livre saiu nesse tempo. Confira a Produção.',
    action_label: 'Ver produção',
    action_href: '/producao',
  }, iso);
}

/** Todas as contas, uma de cada vez; erro numa conta não derruba as outras. */
export async function avaliarAvisos(db: Db, ligadas: LinhaAutomacao[], agora: number): Promise<void> {
  for (const contaId of await contasDoSistema(db, ligadas)) {
    await avaliarAvisosDaConta(db, contaId, ligadas.filter((a) => a.account_id === contaId), agora).catch((e) =>
      log.erro(`[avisos] conta ${contaId}: ${(e as Error).message}`),
    );
  }
}
