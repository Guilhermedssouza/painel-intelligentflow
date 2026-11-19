// Rodada de uma automação (Fase 4A):
//   buscar fresco → filtrar → dedupe (grupo e DESTINO) → enfileirar → reservar itens → rebusca dos velhos →
//   variedade → enviar por canal (Telegram e WhatsApp em paralelo, cada um com seus itens por rodada e seu
//   intervalo aleatório entre posts) → registrar dispatches → fechar a rodada.
//
// Garantias:
// - uma rodada por automação por vez (índice único parcial em automation_runs);
// - tetos POR DESTINO (hora/dia, somando todas as automações e o manual) e por instância do WhatsApp, conferidos no
//   banco ANTES DE CADA POST (duas automações no mesmo canal não estouram o teto);
// - dedupe por destino conferido de novo antes de cada post (outra automação pode ter mandado o produto agora);
// - WhatsApp desconectado: a rodada segue só no Telegram, sem erro e sem esperar;
// - "Pausar todas", desligar a automação, fim da janela e 3 falhas seguidas num destino param a rodada no ponto;
// - o que não saiu volta para a fila ('pendente'); a rodada registra quantos saíram e por quê parou.

import {
  FALHAS_SEGUIDAS_PAUSA,
  ROTULO_TETO,
  contarDescartes,
  cotaMlDaRodada,
  deveriaPausar,
  disparosRestantesHoje,
  mensagemLimiteDiario,
  type LimitesPlano,
  diferencaDescartes,
  lojaRendeu,
  notaLojaSemEnvio,
  notasMl,
  contarFilaMl,
  notaMixSemOferta,
  ordemLojasMix,
  alvosMlDaColeta,
  ehGrupoGeral,
  janelaAtual,
  marketplaceInfo,
  ordenarComVariedade,
  podeReceber,
  proximaCategoria,
  sortearIntervaloMs,
  tetosDeConfig,
  totalDescartados,
  type CanalEnvio,
  MOTIVO_ML_EXPIRADO,
  CHAVE_DESCARTE_CATALOGO,
  ROTULO_DESCARTE_CATALOGO,
  type ContagemDescarte,
  type LinhaFila,
  type LinhaGrupo,
  type Marketplace,
} from '@intelligentflow/core';
import { abrirAlerta } from '../alertas';
import { motivoSemDisparo } from '../assinatura';
import { disparosDaContaHoje, planoDaConta } from '../plano';
import { itemDaBusca } from '../busca/rotas';
import { executarBusca } from '../busca/pipeline';
import type { Destino } from '../db';
import {
  anterioresDoGrupo,
  anterioresDosDestinos,
  enviadosNoCanal,
  enviadosNoDestino,
  finalizarItem,
  inserirItens,
  itensEnviadosDoGrupo,
} from '../dbFila';
import { destinosDoGrupo, grupoDaConta, marketplacesConectados } from '../dbGrupos';
import {
  conferirItemVelho,
  destinosRepetidos,
  enviarAoDestino,
  gravarResultado,
  lerContextoCanais,
  renderPorCanal,
  whatsappConectado,
  INTERVALO_WA_MAX_MS,
  INTERVALO_WA_MIN_MS,
  type DepsEnvio,
} from '../envio/enviarItem';
import { log } from '../log';
import { MSG_BLOQUEIO_403, marcarFalhaMl, registrar403, sessaoMlExpirada, zerar403 } from '../marketplaces/sessaoMl';
import { TIMEOUT_CHAMADA_RODADA_MS } from '../marketplaces/comTimeout';
import { lojaPronta, type LojaPronta } from '../marketplaces/lojaPronta';
import type { Adaptadores } from '../marketplaces/registro';
import { formatarHoraBrasilia, inicioDoDiaBrasilia } from '../tempo';
import {
  automacaoDaConta,
  configuracoes,
  finalizarRodada,
  idsGruposDaAutomacao,
  iniciarRodada,
  itensDaRodada,
  liberarItem,
  expirarMlVelhos,
  filaMlDoGrupo,
  reservarItens,
  marcarUltimoDisparo,
  pausarAutomacao,
  salvarEstadoAutomacao,
  ultimosStatusNoDestino,
  type EstadoAutomacao,
  type LinhaAutomacao,
  type LinhaRodada,
} from './db';
import type { Paradas } from './paradas';

export interface DepsRodada extends DepsEnvio {
  adaptadores: Adaptadores;
  paradas: Paradas;
  /** Espera entre posts do mesmo canal; termina antes se a rodada for parada (o teste avança o relógio). */
  esperarRodada: (ms: number, sinal: AbortSignal) => Promise<void>;
  /** Prazo por chamada à loja dentro da rodada (padrão 35 s; o teste encurta). */
  timeoutMarketplaceMs?: number;
  /** Intervalo mínimo entre coletas do Mercado Livre por grupo (padrão 12 h; ML_COLETA_INTERVALO_HORAS no worker). */
  intervaloColetaMlMs?: number;
}

/** Coleta do ML no máximo a cada 12 h por grupo: cada busca a mais é risco para a conta do dono. */
export const INTERVALO_COLETA_ML_PADRAO_MS = 12 * 3_600_000;
/**
 * Folga na conta do intervalo da coleta do ML. A rodada agendada começa alguns segundos depois do horário (08:00:35) e a
 * seguinte pode começar alguns segundos antes de completar o intervalo (20:00:20): sem folga, a coleta das 20h era pulada
 * e o ML só era coletado 1 vez por dia (achado em 30/10/2026). 15 min não muda a frequência pretendida.
 */
export const FOLGA_COLETA_ML_MS = 15 * 60_000;

export type GatilhoRodada = 'agenda' | 'manual';

export type ResultadoRodada =
  | { iniciada: false; motivo: string }
  | { iniciada: true; runId: string; status: LinhaRodada['status']; enviadosTg: number; enviadosWa: number; motivo: string | null };

const MS_HORA = 3_600_000;

interface Contexto {
  deps: DepsRodada;
  contaId: string;
  auto: LinhaAutomacao;
  runId: string;
  gatilho: GatilhoRodada;
  sinal: AbortSignal;
  fimJanelaMs: number | null;
  parada: { status: LinhaRodada['status']; motivo: string } | null;
  notas: string[];
  /** Limites do plano da conta, lidos no início da rodada. */
  plano: LimitesPlano | null;
  descartes: ContagemDescarte[];
  origens: Set<string>;
  lojas: Set<Marketplace>;
  buscados: number;
  enfileirados: number;
  enviadosTg: number;
  enviadosWa: number;
  /** Fila das gravações de progresso: uma por vez, sempre com o retrato mais novo (TG e WA andam em paralelo). */
  gravando: Promise<void>;
}

const nota = (ctx: Contexto, t: string) => {
  if (!ctx.notas.includes(t)) ctx.notas.push(t);
};

/** O que a tela Automações mostra enquanto a rodada anda (e o que o fim da rodada confirma). */
function retratoDaRodada(ctx: Contexto): Partial<LinhaRodada> {
  return {
    marketplaces: [...ctx.lojas],
    origins: [...ctx.origens],
    fetched: ctx.buscados,
    queued: ctx.enfileirados,
    sent_tg: ctx.enviadosTg,
    sent_wa: ctx.enviadosWa,
    discarded: totalDescartados(ctx.descartes),
    discards: ctx.descartes,
    notes: ctx.notas,
  };
}

/**
 * Grava o andamento (depois da busca e a cada item enviado) para a tela não parecer travada. Falha aqui nunca
 * derruba a rodada. As gravações entram em fila e leem o contexto na hora de gravar: a última sempre vence.
 */
function gravarProgresso(ctx: Contexto): Promise<void> {
  const { db } = ctx.deps;
  ctx.gravando = ctx.gravando
    .then(() => finalizarRodada(db, ctx.contaId, ctx.runId, retratoDaRodada(ctx)))
    .catch((e) => log.aviso(`[automacao] não gravei o progresso da rodada ${ctx.runId}: ${(e as Error).message}`));
  return ctx.gravando;
}

function somarDescartes(ctx: Contexto, novos: readonly ContagemDescarte[]) {
  for (const d of novos) {
    const atual = ctx.descartes.find((x) => x.chave === d.chave);
    if (atual) atual.total += d.total;
    else ctx.descartes.push({ ...d });
  }
}

/** A rodada deve parar agora? (Pausar todas, automação desligada, fim da janela, parada pedida.) Grava o motivo. */
async function deveParar(ctx: Contexto): Promise<boolean> {
  if (ctx.parada) return true;
  if (ctx.sinal.aborted) {
    ctx.parada = { status: 'pausada', motivo: String(ctx.sinal.reason ?? 'Rodada parada') };
    return true;
  }
  if (ctx.fimJanelaMs !== null && ctx.deps.agora() >= ctx.fimJanelaMs) {
    ctx.parada = { status: 'fim_da_janela', motivo: 'A janela de horário terminou: a rodada parou no ponto e o resto fica para a próxima.' };
    return true;
  }
  const cfg = await configuracoes(ctx.deps.db, ctx.contaId);
  if (cfg.paused_all) {
    ctx.parada = { status: 'pausada', motivo: 'Todas as automações foram pausadas.' };
    return true;
  }
  if (ctx.gatilho === 'agenda') {
    const auto = await automacaoDaConta(ctx.deps.db, ctx.contaId, ctx.auto.id);
    if (!auto?.dispatch_enabled) {
      ctx.parada = { status: 'pausada', motivo: auto?.paused_reason ?? 'A automação foi desligada.' };
      return true;
    }
  }
  return false;
}

/** Loja da vez no Mix: sorteada entre as do Mix (vazio = todas as conectadas com adaptador), sem repetir a anterior. */
export function sortearLojaMix(opcoes: readonly Marketplace[], anterior: Marketplace | undefined, aleatorio: () => number): Marketplace | null {
  if (!opcoes.length) return null;
  const pool = opcoes.length > 1 && anterior ? opcoes.filter((m) => m !== anterior) : [...opcoes];
  return pool[Math.min(pool.length - 1, Math.floor(aleatorio() * pool.length))]!;
}

interface Pronto {
  item: LinhaFila;
  repetidos: Set<string>;
  enviados: number;
  falhas: string[];
  tentou: boolean;
}

/** Envia os itens da rodada num canal, em ordem, com o intervalo aleatório do canal entre posts. */
async function loopDoCanal(
  ctx: Contexto,
  grupo: LinhaGrupo,
  canal: CanalEnvio,
  destinos: Destino[],
  itens: Pronto[],
  limite: number,
  canais: Awaited<ReturnType<typeof lerContextoCanais>>,
): Promise<void> {
  const { deps, contaId, auto } = ctx;
  const cfg = await configuracoes(deps.db, contaId);
  const tetos = tetosDeConfig(cfg);
  const porRodada = { telegram: auto.items_per_round_tg, whatsapp: auto.items_per_round_wa };
  const usoNaRodada = new Map<string, number>();
  const cheios = new Set<string>();
  const [gapMin, gapMax] = canal === 'telegram' ? [auto.gap_tg_min_s, auto.gap_tg_max_s] : [auto.gap_wa_min_s, auto.gap_wa_max_s];
  let postsNoCanal = 0;

  for (const p of itens.slice(0, limite)) {
    if (await deveParar(ctx)) break;
    const alvo = destinos.filter((d) => !p.repetidos.has(d.id) && !cheios.has(d.id));
    if (!alvo.length) {
      if (destinos.every((d) => cheios.has(d.id))) break;
      continue;
    }
    if (postsNoCanal > 0) {
      await deps.esperarRodada(sortearIntervaloMs(gapMin, gapMax, deps.aleatorio), ctx.sinal);
      if (await deveParar(ctx)) break;
    }
    const render = renderPorCanal(p.item, grupo);
    let saiuNoCanal = false;
    let primeiroWa = true;
    for (const d of alvo) {
      // (i) outro grupo/automação pode ter mandado o mesmo produto neste destino agora há pouco.
      if ((await destinosRepetidos(deps, contaId, p.item, grupo, [d])).has(d.id)) {
        nota(ctx, 'Item pulado num destino: o produto já tinha saído lá (dedupe por destino).');
        continue;
      }
      // Tetos (somando todas as automações e o manual), conferidos no banco antes de cada post.
      const agora = deps.agora();
      const uso = {
        canal,
        nestaRodada: usoNaRodada.get(d.id) ?? 0,
        ultimaHora: await enviadosNoDestino(deps.db, contaId, d.id, new Date(agora - MS_HORA).toISOString()),
        hoje: await enviadosNoDestino(deps.db, contaId, d.id, inicioDoDiaBrasilia(agora)),
      };
      const instancia = canal === 'whatsapp' ? await enviadosNoCanal(deps.db, contaId, 'whatsapp', new Date(agora - MS_HORA).toISOString()) : 0;
      const pode = podeReceber(uso, porRodada, tetos, instancia);
      if (!pode.ok) {
        cheios.add(d.id);
        nota(ctx, `${d.name ?? d.external_id}: ${ROTULO_TETO[pode.motivo]} atingido; o resto fica para a próxima rodada.`);
        continue;
      }
      // Limite de disparos por dia do plano (somando automações e manual). Não é falha: não conta para a pausa automática.
      if (ctx.plano && ctx.plano.max_dispatches_day !== null && disparosRestantesHoje(ctx.plano, await disparosDaContaHoje(deps.db, contaId, inicioDoDiaBrasilia(agora))) <= 0) {
        cheios.add(d.id);
        nota(ctx, mensagemLimiteDiario(ctx.plano));
        continue;
      }
      if (canal === 'whatsapp') {
        if (!primeiroWa) await deps.esperar(Math.round(INTERVALO_WA_MIN_MS + deps.aleatorio() * (INTERVALO_WA_MAX_MS - INTERVALO_WA_MIN_MS)));
        primeiroWa = false;
      }
      p.tentou = true;
      const r = await enviarAoDestino(deps, canais, contaId, p.item, d, render);
      await gravarResultado(deps, contaId, p.item, grupo, d, r, { automationId: auto.id, runId: ctx.runId });
      if (r.ok) {
        p.enviados++;
        saiuNoCanal = true;
        usoNaRodada.set(d.id, (usoNaRodada.get(d.id) ?? 0) + 1);
        continue;
      }
      p.falhas.push(`${canal === 'telegram' ? 'Telegram' : 'WhatsApp'} (${d.name ?? d.external_id}): ${r.motivo}`);
      // Pausa automática após 3 falhas seguidas no mesmo destino + aviso crítico.
      const ultimos = await ultimosStatusNoDestino(deps.db, contaId, auto.id, d.id, FALHAS_SEGUIDAS_PAUSA);
      if (deveriaPausar(ultimos)) {
        const motivo = `Pausada sozinha: ${FALHAS_SEGUIDAS_PAUSA} falhas seguidas em "${d.name ?? d.external_id}" (último erro: ${r.motivo}).`;
        const iso = new Date(deps.agora()).toISOString();
        await pausarAutomacao(deps.db, contaId, auto.id, motivo, iso);
        await abrirAlerta(
          deps.db,
          contaId,
          { level: 'critico', code: `automacao_pausada:${auto.id}`, message: `Automação "${grupo.name}" pausada: ${FALHAS_SEGUIDAS_PAUSA} falhas seguidas em "${d.name ?? d.external_id}". Último erro: ${r.motivo}`, action_label: 'Ver automações', action_href: '/automacoes' },
          iso,
        );
        log.aviso(`[automacao] pausada por falhas: conta=${contaId} automacao=${auto.id} destino=${d.id}`);
        ctx.parada = { status: 'pausada', motivo };
        break;
      }
    }
    if (saiuNoCanal) {
      postsNoCanal++;
      if (canal === 'telegram') ctx.enviadosTg++;
      else ctx.enviadosWa++;
      await gravarProgresso(ctx);
    }
    if (ctx.parada) break;
  }
}

/** Uma rodada de UM grupo de disparo (a automação de grupo tem um; o Mix, vários). */
async function rodadaDoGrupo(ctx: Contexto, grupo: LinhaGrupo, lojasDoGrupo: Marketplace[]): Promise<void> {
  const { deps, contaId, auto } = ctx;
  const agora = deps.agora();
  const agoraIso = new Date(agora).toISOString();

  const destinos = (await destinosDoGrupo(deps.db, contaId, grupo.id)).filter((d) => d.active);
  const canais = await lerContextoCanais(deps, contaId);
  const tg = destinos.filter((d) => d.channel === 'telegram');
  let wa = auto.send_whatsapp ? destinos.filter((d) => d.channel === 'whatsapp') : [];
  if (wa.length && (!whatsappConectado(canais) || !deps.evolution)) {
    nota(ctx, 'WhatsApp desconectado: a rodada seguiu só no Telegram.');
    wa = [];
  }
  const limTg = tg.length ? auto.items_per_round_tg : 0;
  const limWa = wa.length ? auto.items_per_round_wa : 0;
  if (!limTg && !limWa) {
    nota(ctx, `"${grupo.name}": nenhum destino ativo para esta rodada.`);
    return;
  }

  // Máx./dia do grupo vale na automação (o manual só avisa).
  const hoje = await itensEnviadosDoGrupo(deps.db, contaId, grupo.id, inicioDoDiaBrasilia(agora));
  const restante = grupo.max_offers_day - hoje;
  if (restante <= 0) {
    nota(ctx, `"${grupo.name}": máx./dia do grupo atingido (${grupo.max_offers_day}).`);
    return;
  }
  const meta = Math.min(Math.max(limTg, limWa), restante);

  // 1) Buscar fresco.
  const lojas: LojaPronta[] = [];
  for (const m of lojasDoGrupo.filter((x) => grupo.marketplaces.includes(x))) {
    const l = await lojaPronta(deps.db, deps.chave, deps.adaptadores, contaId, m, deps.timeoutMarketplaceMs ?? TIMEOUT_CHAMADA_RODADA_MS);
    if (l) lojas.push(l);
  }
  // Loja do grupo sem credencial pronta (desconectada): fica fora da rodada, que segue com as outras. O ML com sessão vencida tem nota própria abaixo.
  const mlVencido = lojasDoGrupo.includes('mercadolivre') && grupo.marketplaces.includes('mercadolivre') && !lojas.some((l) => l.marketplace === 'mercadolivre') && (await sessaoMlExpirada(deps.db, contaId));
  for (const m of lojasDoGrupo.filter((x) => grupo.marketplaces.includes(x) && !lojas.some((l) => l.marketplace === x))) {
    if (m === 'mercadolivre' && mlVencido) continue;
    nota(ctx, `${marketplaceInfo(m).nome}: desconectada, ficou fora desta rodada.`);
  }
  // Mercado Livre com a sessão vencida (o teste diário marcou erro): sai só ele da rodada, com motivo próprio no resumo.
  if (mlVencido) {
    somarDescartes(ctx, contarDescartes(['sessao_expirada']));
    nota(ctx, 'Mercado Livre: sessão expirada. A rodada seguiu sem ele; renove o cookie em Marketplaces.');
  }
  let coletaMl: { vieram: number; entraram: number; descartes: ContagemDescarte[] } | undefined;
  let mlCaiu = mlVencido;
  const frescos: string[] = [];
  /** Itens do Mercado Livre que esta rodada coletou: a coleta não envia nada, eles esperam a próxima rodada (ou a aprovação). */
  const coletadosMl: string[] = [];
  // Coleta espaçada do Mercado Livre: cada busca a mais é risco para a conta. O ML só é buscado se já passou o intervalo desde
  // a última coleta DESTE grupo; fora disso a rodada só envia o que já está na fila (as outras lojas buscam como sempre).
  const estado: EstadoAutomacao = { ...(auto.state ?? {}) };
  let lojasBusca = lojas;
  let coletaMlAgora = false;
  if (lojas.some((l) => l.marketplace === 'mercadolivre')) {
    const ultima = Date.parse(estado.coleta_ml?.[grupo.id] ?? '');
    const intervalo = deps.intervaloColetaMlMs ?? INTERVALO_COLETA_ML_PADRAO_MS;
    if (Number.isFinite(ultima) && agora - ultima < intervalo - FOLGA_COLETA_ML_MS) {
      lojasBusca = lojas.filter((l) => l.marketplace !== 'mercadolivre');
      // "dd/mm HH:MM": no mesmo dia, só a hora ("próxima às 14:30"); em outro dia, com a data.
      const proxima = formatarHoraBrasilia(ultima + intervalo);
      nota(ctx, `Mercado Livre: coleta espaçada, ${proxima.startsWith(formatarHoraBrasilia(agora).slice(0, 5)) ? `próxima às ${proxima.slice(6)}` : `próxima em ${proxima}`}.`);
    } else coletaMlAgora = true;
  }
  if (lojasBusca.length) {
    let categoriaAliExpress: string | undefined;
    if (ehGrupoGeral(grupo) && lojasBusca.some((l) => l.marketplace === 'aliexpress')) {
      categoriaAliExpress = proximaCategoria(estado.categoria_aliexpress ?? null);
      estado.categoria_aliexpress = categoriaAliExpress;
    }
    // Modo geral do ML: a cada coleta, a próxima categoria/subcategoria do grupo (mesmo mecanismo do rodízio da AliExpress).
    let categoriaMl: string | undefined;
    let categoriasMl: string[] | undefined;
    // Sem categorias no grupo, o rodízio automático (CATEGORIAS_ML_AUTOMATICAS) no lugar dos mesmos mais vendidos gerais.
    const alvos = alvosMlDaColeta(grupo.ml_categories);
    if (coletaMlAgora && ehGrupoGeral(grupo) && alvos.length) {
      // Duas categorias por coleta, 1 página de cada: o teto de 2 chamadas ao hub não muda, e a fila fica mais variada.
      categoriaMl = proximaCategoria(estado.categoria_ml ?? null, alvos);
      const segunda = alvos.length > 1 ? proximaCategoria(categoriaMl, alvos) : null;
      categoriasMl = segunda ? [categoriaMl, segunda] : [categoriaMl];
      estado.categoria_ml = segunda ?? categoriaMl;
    }
    if (coletaMlAgora) estado.coleta_ml = { ...(estado.coleta_ml ?? {}), [grupo.id]: agoraIso };
    if (categoriaAliExpress || coletaMlAgora) {
      auto.state = estado;
      await salvarEstadoAutomacao(deps.db, contaId, auto.id, estado);
    }
    const desde = new Date(agora - grupo.dedupe_days * 86_400_000).toISOString();
    const anteriores = await anterioresDoGrupo(deps.db, contaId, grupo.id, desde);
    const porDestino = await anterioresDosDestinos(deps.db, contaId, [...tg, ...wa].map((d) => d.id), desde);
    try {
      const r = await executarBusca({
        grupo,
        lojas: lojasBusca,
        quantidade: meta,
        filtroRapido: 'sem',
        anteriores,
        anterioresDestinos: [...porDestino.values()].flat(),
        categoriaAliExpress,
        categoriaMl,
        ...(categoriasMl ? { categoriasMl } : {}),
        agora: new Date(agora),
      });
      const aceitas = r.lojas.flatMap((l) => l.aceitas);
      const novos = await inserirItens(deps.db, contaId, grupo.id, aceitas.map(itemDaBusca), agoraIso, 'automacao');
      for (const n of novos) (n.marketplace === 'mercadolivre' ? coletadosMl : frescos).push(n.id);
      const lojaMl = r.lojas.find((l) => l.marketplace === 'mercadolivre');
      if (lojaMl) {
        if (lojaMl.sessaoExpirada || lojaMl.bloqueio403 || lojaMl.erro) mlCaiu = true;
        else coletaMl = { vieram: lojaMl.vieram, entraram: novos.filter((n) => n.marketplace === 'mercadolivre').length, descartes: lojaMl.descartes };
      }
      ctx.buscados += r.vieram;
      ctx.enfileirados += novos.length;
      somarDescartes(ctx, r.descartes);
      for (const l of r.lojas) {
        ctx.lojas.add(l.marketplace);
        if (l.erro) nota(ctx, `${marketplaceInfo(l.marketplace).nome}: ${l.erro}`);
        if (l.sessaoExpirada) {
          // Sessão vencida não conta como coleta: ao renovar o cookie, a próxima rodada já coleta.
          if (coletaMlAgora && estado.coleta_ml) {
            delete estado.coleta_ml[grupo.id];
            auto.state = estado;
            await salvarEstadoAutomacao(deps.db, contaId, auto.id, estado);
          }
          nota(ctx, 'Mercado Livre: sessão expirada durante a rodada. A rodada seguiu com as outras lojas; renove o cookie em Marketplaces.');
          zerar403(contaId);
          await marcarFalhaMl(deps.db, contaId, l.mensagemSessao ?? 'A sessão do Mercado Livre expirou.', new Date(deps.agora()).toISOString()).catch((e) =>
            log.erro(`[automacao] não consegui marcar a sessão do Mercado Livre como expirada: ${(e as Error).message}`),
          );
        } else if (l.bloqueio403) {
          nota(ctx, 'Mercado Livre: o site respondeu 403 ao buscar ofertas ou gerar links (sessão vencida ou bloqueio). O que dependia dele ficou de fora desta rodada.');
          if (registrar403(contaId)) {
            await marcarFalhaMl(deps.db, contaId, MSG_BLOQUEIO_403, new Date(deps.agora()).toISOString()).catch((e) =>
              log.erro(`[automacao] não consegui marcar o bloqueio do Mercado Livre: ${(e as Error).message}`),
            );
          }
        } else if (l.marketplace === 'mercadolivre' && l.aceitas.length > 0) zerar403(contaId); // gerou link: a sequência de 403 acabou
      }
      for (const a of aceitas) if (a.origem) ctx.origens.add(a.origem);
      if (categoriaAliExpress) ctx.origens.add(categoriaAliExpress);
    } catch (e) {
      log.erro(`[automacao] busca falhou: conta=${contaId} grupo=${grupo.id}: ${(e as Error).message}`);
      nota(ctx, `"${grupo.name}": a busca falhou; a rodada usou só o que já estava na fila.`);
    }
  } else if (!lojas.length) {
    nota(ctx, `"${grupo.name}": nenhuma loja pronta para buscar (confira em Marketplaces); a rodada usou só a fila.`);
  }

  await gravarProgresso(ctx);

  // Anúncio único do ML com mais de 24 h na fila não sai sozinho (o preço pode ter mudado): vira "pulado" antes de reservar.
  // Catálogo não entra aqui: o preço dele é conferido na API a cada envio (7A.7).
  const expirados = await expirarMlVelhos(deps.db, contaId, grupo.id, agora);
  if (expirados) somarDescartes(ctx, [{ chave: 'ml_expirado', rotulo: 'Mercado Livre: anúncio com preço de mais de 24 h na fila', total: expirados }]);

  // 2) Reservar itens (frescos primeiro, depois os pendentes mais antigos).
  const reservados = await reservarItens(deps.db, contaId, grupo.id, ctx.runId, {
    primeiro: frescos,
    excluir: coletadosMl,
    limite: meta * 2 + 4,
    vagasMl: meta,
    cotaMl: (estoque) => {
      // Até a rodada da próxima coleta do ML (inclusive: ela ainda manda o estoque antigo). Com coleta a cada 12 h ela vem
      // antes da validade de 24 h. Grupo que nunca coletou ML: não raciona.
      const ultimaColeta = Date.parse(estado.coleta_ml?.[grupo.id] ?? '');
      if (!Number.isFinite(ultimaColeta)) return estoque;
      const proximaColeta = ultimaColeta + (deps.intervaloColetaMlMs ?? INTERVALO_COLETA_ML_PADRAO_MS) + FOLGA_COLETA_ML_MS;
      const agenda = { intervaloMin: auto.interval_min, janelaInicio: auto.window_start, janelaFim: auto.window_end, horasGrupo: auto.kind === 'grupo' ? grupo.peak_hours : [] };
      return cotaMlDaRodada({ estoque, agoraMs: agora, agenda, limiteMs: proximaColeta });
    },
    soAprovados: grupo.require_approval,
    mlSoAprovado: grupo.ml_require_approval !== false, // coluna ausente/vazia = exige aprovação (falha segura)
    agoraIso,
  });

  const statusAntes = new Map(reservados.map((i) => [i.id, i.statusAntes] as const));

  // 3) Rebusca dos velhos e dedupe por destino.
  const prontos: Pronto[] = [];
  const todos = [...tg, ...wa];
  for (const item of reservados) {
    if (prontos.length >= meta || (await deveParar(ctx))) {
      await liberarItem(deps.db, contaId, item.id, null, item.statusAntes);
      continue;
    }
    const conf = await conferirItemVelho(deps, contaId, item, grupo, { rodadaAutomatica: true });
    if (conf.acao === 'descartar') {
      await finalizarItem(deps.db, contaId, item.id, { status: 'pulado', erro: conf.motivo, agoraIso: new Date(deps.agora()).toISOString() });
      if (conf.chave === CHAVE_DESCARTE_CATALOGO) somarDescartes(ctx, [{ chave: CHAVE_DESCARTE_CATALOGO, rotulo: ROTULO_DESCARTE_CATALOGO, total: 1 }]);
      else if (conf.motivo === MOTIVO_ML_EXPIRADO) somarDescartes(ctx, [{ chave: 'ml_expirado', rotulo: 'Mercado Livre: anúncio com preço de mais de 24 h na fila', total: 1 }]);
      else somarDescartes(ctx, [{ chave: 'rebusca', rotulo: 'Rebusca antes de enviar (sumiu ou mudou de preço)', total: 1 }]);
      continue;
    }
    if (conf.acao === 'adiar') {
      await liberarItem(deps.db, contaId, item.id, conf.motivo, item.statusAntes);
      nota(ctx, conf.motivo);
      continue;
    }
    const repetidos = await destinosRepetidos(deps, contaId, conf.item, grupo, todos);
    if (todos.every((d) => repetidos.has(d.id))) {
      await finalizarItem(deps.db, contaId, item.id, {
        status: 'pulado',
        erro: 'Repetido: esse produto já saiu em todos os destinos do grupo dentro do período sem repetir.',
        agoraIso: new Date(deps.agora()).toISOString(),
      });
      somarDescartes(ctx, contarDescartes(['repetido_destino']));
      continue;
    }
    prontos.push({ item: conf.item, repetidos, enviados: 0, falhas: [], tentou: false });
  }

  // 4) Variedade: no máximo 2 seguidos da mesma origem; lojas intercaladas.
  const ordenados = ordenarComVariedade(prontos.map((p) => ({ ...p, origem: p.item.origin ?? p.item.marketplace, marketplace: p.item.marketplace }))).map(
    ({ item, repetidos, enviados, falhas, tentou }) => ({ item, repetidos, enviados, falhas, tentou }),
  );

  // 5) Envio: Telegram e WhatsApp em paralelo, cada um no seu ritmo.
  await Promise.all([loopDoCanal(ctx, grupo, 'telegram', tg, ordenados, limTg, canais), loopDoCanal(ctx, grupo, 'whatsapp', wa, ordenados, limWa, canais)]);

  // 6) Status final de cada item.
  const fimIso = new Date(deps.agora()).toISOString();
  for (const p of ordenados) {
    if (p.enviados > 0) await finalizarItem(deps.db, contaId, p.item.id, { status: 'enviado', erro: p.falhas.join(' | ').slice(0, 500) || null, agoraIso: fimIso });
    else if (p.tentou) await finalizarItem(deps.db, contaId, p.item.id, { status: 'falhou', erro: p.falhas.join(' | ').slice(0, 500) || 'Falhou', agoraIso: fimIso });
    else await liberarItem(deps.db, contaId, p.item.id, null, statusAntes.get(p.item.id));
  }

  // 7) Grupo com ML pronto e nenhum ML enviado: a nota diz por quê (02/11: a rodada terminava com notes = []).
  // Sessão vencida, 403 ou erro da loja já têm nota própria.
  if (!mlCaiu && lojas.some((l) => l.marketplace === 'mercadolivre')) {
    const enviadosMl = ordenados.filter((p) => p.enviados > 0 && p.item.marketplace === 'mercadolivre').length;
    if (enviadosMl === 0) {
      try {
        const itens = await filaMlDoGrupo(deps.db, contaId, grupo.id, deps.agora());
        const fila = contarFilaMl(itens.filter((i) => !coletadosMl.includes(i.id)), grupo);
        for (const n of notasMl({ enviados: 0, coleta: coletaMl, fila, semCategoria: alvosMlDaColeta(grupo.ml_categories).length === 0 })) nota(ctx, n);
      } catch (e) {
        log.erro(`[automacao] não consegui montar a nota do Mercado Livre: conta=${contaId} grupo=${grupo.id}: ${(e as Error).message}`);
      }
    }
  }
}

/**
 * Executa UMA rodada. Não lança: erro inesperado fecha a rodada como 'erro' e devolve os itens à fila.
 * gatilho 'manual' = "Rodar agora" (respeita tetos e "Pausar todas"; a janela não corta).
 */
export async function executarRodada(
  deps: DepsRodada,
  contaId: string,
  automacaoId: string,
  gatilho: GatilhoRodada,
  programadaMs: number | null = null,
): Promise<ResultadoRodada> {
  const auto = await automacaoDaConta(deps.db, contaId, automacaoId);
  if (!auto) return { iniciada: false, motivo: 'Automação não encontrada.' };
  const cfg = await configuracoes(deps.db, contaId);
  if (cfg.paused_all) return { iniciada: false, motivo: 'Todas as automações estão pausadas. Retome no topo da tela Automações.' };
  // Suspensa pela Administração ou assinatura vencida há mais de 7 dias: nada é buscado nem enviado (vale para agenda e "Rodar agora").
  const semDisparo = await motivoSemDisparo(deps.db, contaId, deps.agora());
  if (semDisparo === 'suspensa') return { iniciada: false, motivo: 'A conta está suspensa.' };
  if (semDisparo === 'bloqueada') return { iniciada: false, motivo: 'A assinatura venceu. Renove com uma nova licença para as automações voltarem.' };
  if (gatilho === 'agenda' && !auto.dispatch_enabled) return { iniciada: false, motivo: 'A automação está desligada.' };

  const agora = deps.agora();
  const runId = await iniciarRodada(deps.db, contaId, auto.id, {
    trigger: gatilho,
    programadaIso: programadaMs !== null ? new Date(programadaMs).toISOString() : null,
    agoraIso: new Date(agora).toISOString(),
  });
  if (!runId) return { iniciada: false, motivo: 'Já há uma rodada desta automação em andamento.' };

  // Tudo o que vem depois de iniciarRodada fica protegido: a linha 'rodando' trava o índice único, então qualquer
  // exceção daqui até o fim precisa cair no catch e fechar a rodada como 'erro'. O contexto nasce só com literais
  // (não lança); o que pode lançar (sinal de parada, janela) roda dentro do try.
  const ctx: Contexto = {
    deps,
    contaId,
    auto,
    runId,
    gatilho,
    sinal: new AbortController().signal,
    fimJanelaMs: null,
    parada: null,
    notas: [],
    plano: null,
    descartes: [],
    origens: new Set(),
    lojas: new Set(),
    buscados: 0,
    enfileirados: 0,
    enviadosTg: 0,
    enviadosWa: 0,
    gravando: Promise.resolve(),
  };
  let sinal: AbortSignal | null = null;

  let status: LinhaRodada['status'] = 'concluida';
  let motivo: string | null = null;
  try {
    sinal = deps.paradas.registrar(contaId, auto.id);
    ctx.sinal = sinal;
    ctx.plano = await planoDaConta(deps.db, contaId);
    const config = { intervaloMin: auto.interval_min, janelaInicio: auto.window_start, janelaFim: auto.window_end };
    ctx.fimJanelaMs = gatilho === 'agenda' ? (janelaAtual(config, agora)?.fimMs ?? agora) : null;
    const grupos: LinhaGrupo[] = [];
    for (const id of await idsGruposDaAutomacao(deps.db, contaId, auto.id)) {
      const g = await grupoDaConta(deps.db, contaId, id);
      if (g?.active) grupos.push(g);
    }
    if (!grupos.length) nota(ctx, 'Nenhum grupo de disparo ativo nesta automação.');

    if (auto.kind === 'mix') {
      const conectadas = (await marketplacesConectados(deps.db, contaId)).filter((m) => deps.adaptadores[m]);
      const opcoes = auto.mix_marketplaces.length ? auto.mix_marketplaces.filter((m) => conectadas.includes(m)) : conectadas;
      // Só entram no sorteio as lojas que algum grupo ativo da automação aceita (senão a "vez" dela rodaria zero grupos em silêncio).
      const lojasUteis = opcoes.filter((m) => grupos.some((g) => g.marketplaces.includes(m)));
      const ordem = ordemLojasMix(lojasUteis, auto.state?.ultima_loja_mix, deps.aleatorio);
      if (!ordem.length) nota(ctx, opcoes.length ? 'Mix: nenhum grupo ativo aceita as lojas do Mix.' : 'Mix: nenhuma loja conectada para sortear.');
      else {
        const sorteada = ordem[0]!;
        nota(ctx, `Mix: loja sorteada nesta rodada: ${marketplaceInfo(sorteada).nome}.`);
        // Se a loja da vez não mandar nenhum post (sem oferta nova e sem nada pronto na fila), tenta as outras do Mix, uma vez cada.
        // Cada tentativa já consulta a fila do grupo, então "sem oferta" nunca deixa de usar o que está pendente.
        let rendeu: Marketplace | null = null;
        let tentadas = 0;
        for (const [i, loja] of ordem.entries()) {
          if (await deveParar(ctx)) break;
          const antes = { enviados: ctx.enviadosTg + ctx.enviadosWa, buscados: ctx.buscados, enfileirados: ctx.enfileirados, descartes: ctx.descartes.map((d) => ({ ...d })) };
          for (const g of grupos.filter((x) => x.marketplaces.includes(loja))) {
            if (await deveParar(ctx)) break;
            await rodadaDoGrupo(ctx, g, [loja]);
          }
          tentadas++;
          if (ctx.parada) break;
          if (lojaRendeu(antes.enviados, ctx.enviadosTg + ctx.enviadosWa)) {
            rendeu = loja;
            break;
          }
          const proxima = ordem[i + 1];
          nota(
            ctx,
            notaLojaSemEnvio({
              loja: marketplaceInfo(loja).nome,
              buscados: ctx.buscados - antes.buscados,
              enfileirados: ctx.enfileirados - antes.enfileirados,
              descartes: diferencaDescartes(antes.descartes, ctx.descartes),
              proxima: proxima ? marketplaceInfo(proxima).nome : undefined,
            }),
          );
          if (!proxima) nota(ctx, notaMixSemOferta(tentadas));
        }
        // A "vez" avança para a loja que de fato mandou posts (ou a sorteada, se nenhuma mandou), para o rodízio não repetir a mesma.
        const estado = { ...(auto.state ?? {}), ultima_loja_mix: rendeu ?? sorteada };
        auto.state = estado;
        await salvarEstadoAutomacao(deps.db, contaId, auto.id, estado);
      }
    } else {
      for (const g of grupos) {
        if (await deveParar(ctx)) break;
        await rodadaDoGrupo(ctx, g, g.marketplaces);
      }
    }
    if (ctx.parada) {
      status = ctx.parada.status;
      motivo = ctx.parada.motivo;
    }
  } catch (e) {
    status = 'erro';
    motivo = 'Erro inesperado na rodada (veja os logs do worker).';
    log.erro(`[automacao] rodada falhou: conta=${contaId} automacao=${auto.id} run=${runId}: ${(e as Error).name}: ${(e as Error).message}`);
    // Nada fica preso em 'enviando'.
    for (const i of await itensDaRodada(deps.db, contaId, runId).catch(() => [])) await liberarItem(deps.db, contaId, i.id).catch(() => undefined);
  } finally {
    if (sinal) deps.paradas.remover(contaId, auto.id, sinal);
  }

  await ctx.gravando; // o fechamento é sempre a última gravação
  const fimIso = new Date(deps.agora()).toISOString();
  await finalizarRodada(deps.db, contaId, runId, { ...retratoDaRodada(ctx), status, reason: motivo, finished_at: fimIso }).catch((e) =>
    log.erro(`[automacao] não gravei o fim da rodada ${runId}: ${(e as Error).message}`),
  );
  if (ctx.enviadosTg + ctx.enviadosWa > 0) await marcarUltimoDisparo(deps.db, contaId, auto.id, fimIso).catch(() => undefined);
  log.info(`[automacao] rodada ${status}: conta=${contaId} automacao=${auto.id} tg=${ctx.enviadosTg} wa=${ctx.enviadosWa} buscados=${ctx.buscados} fila=${ctx.enfileirados}`);
  return { iniciada: true, runId, status, enviadosTg: ctx.enviadosTg, enviadosWa: ctx.enviadosWa, motivo };
}
