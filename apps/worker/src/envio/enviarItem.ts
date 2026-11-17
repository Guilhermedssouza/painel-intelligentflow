// "Enviar agora": processa um item da fila para todos os destinos do grupo, em segundo plano.
//
// - Render: ÚNICA montagem do core (montarEnvioItem → renderizarItemFila): template do grupo (ou custom_text), variante sorteada
//   com semente = id do item (igual ao preview), texto extra da loja.
// - Telegram: sendPhoto com legenda HTML; legenda > 1024 → foto e depois o texto; URL de imagem recusada →
//   baixa e sobe como arquivo; se isso também falhar, só texto (o motivo vai para o Histórico).
// - WhatsApp: imagem com legenda pela Evolution, intervalo aleatório de 8–20 s entre destinos de WhatsApp.
// - Um dispatch por destino. Item 'enviado' se ao menos um destino recebeu, 'falhou' se nenhum recebeu.
// - WhatsApp desconectado vira dispatch 'falhou' ("WhatsApp desconectado") e NÃO trava o Telegram.

import {
  avaliarConferenciaCatalogo,
  avaliarRebusca,
  CHAVE_DESCARTE_CATALOGO,
  conferivelNaApi,
  idProdutoCatalogoDaUrl,
  type AnuncioCatalogoApi,
  disparosRestantesHoje,
  mensagemLimiteDiario,
  filtrosDoGrupo,
  marketplacesComCategoria,
  precisaRebuscar,
  mlExpirado,
  MOTIVO_ML_EXPIRADO,
  removerDuplicados,
  montarEnvioItem,
  type LinhaFila,
  type LinhaGrupo,
} from '@intelligentflow/core';
import { decifrar } from '../cripto';
import { anterioresDosDestinos, atualizarItemRebuscado, finalizarItem, registrarDispatch } from '../dbFila';
import type { Rebuscar } from '../marketplaces/lojaPronta';
import { ErroMarketplace } from '../marketplaces/tipos';
import { destinosDoGrupo } from '../dbGrupos';
import { atualizarStatusWa, canalTelegram, whatsappPorConta, type Db, type Destino } from '../db';
import { log } from '../log';
import { disparosDaContaHoje, planoDaConta } from '../plano';
import { inicioDoDiaBrasilia } from '../tempo';
import { ErroTelegram, type ChamarTelegram } from '../telegram/api';
import { enviarParaDestino, traduzirErro, type FerramentasImagem } from '../telegram/envio';
import { contextoToken } from '../telegram/rotas';
import { ErroEvolution, traduzirErroEvolution, type ApiEvolution } from '../whatsapp/evolution';

export interface DepsEnvio {
  db: Db;
  chave: Buffer;
  chamarTelegram: ChamarTelegram;
  imagem?: FerramentasImagem;
  evolution?: ApiEvolution;
  /** Espera entre destinos de WhatsApp (o teste troca por uma que não espera). */
  esperar: (ms: number) => Promise<void>;
  /** [0, 1): sorteio do intervalo de 8–20 s. */
  aleatorio: () => number;
  agora: () => number;
  /** (h) Rebusca de item velho (> 2 h na fila). Sem ela, o item sai como está. */
  rebuscar?: Rebuscar;
  /**
   * (7A.7) Anúncios do produto de catálogo na API oficial do ML (`GET /products/{id}/items`). Item de catálogo é conferido SEMPRE,
   * antes de cada envio. Ausente = item de catálogo não sai (adia): nunca se posta o preço do hub sem conferência.
   */
  precoCatalogoMl?: (idProduto: string) => Promise<AnuncioCatalogoApi[]>;
}

export const INTERVALO_WA_MIN_MS = 8_000;
export const INTERVALO_WA_MAX_MS = 20_000;
/** Legenda de imagem no WhatsApp: acima disso manda a imagem sem legenda e o texto depois. */
export const LIMITE_LEGENDA_WA = 1024;

export type StatusFinalItem = 'enviado' | 'falhou';

export interface ResultadoEnvioItem {
  status: StatusFinalItem;
  /** Quantos destinos receberam / falharam. */
  enviados: number;
  falhas: number;
  /** Resumo dos erros (vai para queue_items.error). */
  erro: string | null;
}

const MAX_ERRO = 500;
const cortar = (t: string) => (t.length > MAX_ERRO ? `${t.slice(0, MAX_ERRO - 1)}…` : t);
const nomeDe = (d: Pick<Destino, 'name' | 'external_id'>) => d.name ?? d.external_id;

/** Quando todos os destinos recebem não sobra erro; senão lista só o que falhou. */
export function resumirErros(falhas: { canal: string; destino: string; motivo: string }[]): string | null {
  if (!falhas.length) return null;
  return cortar(falhas.map((f) => `${f.canal === 'telegram' ? 'Telegram' : 'WhatsApp'} (${f.destino}): ${f.motivo}`).join(' | '));
}

/** Status final do item a partir dos dispatches: ao menos um enviado → 'enviado'. */
export function statusFinal(enviados: number): StatusFinalItem {
  return enviados > 0 ? 'enviado' : 'falhou';
}

// ===== Peças usadas pelo "Enviar agora" e pela rodada da automação =====

/** Bot do Telegram e WhatsApp da conta, lidos uma vez por envio/rodada. */
export interface ContextoCanais {
  tokenTelegram: string | null;
  whatsapp: { status: string; instancia: string } | null;
}

export async function lerContextoCanais(deps: Pick<DepsEnvio, 'db' | 'chave'> & { evolution?: ApiEvolution }, contaId: string): Promise<ContextoCanais> {
  let tokenTelegram: string | null = null;
  try {
    const canal = await canalTelegram(deps.db, contaId);
    tokenTelegram = canal?.token ? decifrar(canal.token, deps.chave, contextoToken(contaId)) : null;
  } catch {
    tokenTelegram = null;
  }
  const wa = await whatsappPorConta(deps.db, contaId);
  let statusWa = wa?.status ?? null;
  // Status preso (30/10/2026): se o worker estava fora do ar quando a Evolution avisou "conectado", o banco fica em
  // "conectando"/"desconectado" e tudo sai só no Telegram por horas. Antes de desistir do WhatsApp, confere o estado real
  // UMA vez e corrige o banco. Só promove para "conectado"; nunca rebaixa por aqui (isso é do webhook e da tela Canais).
  if (wa && statusWa !== 'conectado' && deps.evolution) {
    const real = await deps.evolution.estado(wa.instancia).catch(() => null);
    if (real === 'open') {
      statusWa = 'conectado';
      await atualizarStatusWa(deps.db, contaId, { status: 'conectado' }).catch((e) =>
        log.erro(`[envio] não corrigi o status do WhatsApp: conta=${contaId}: ${(e as Error).message}`),
      );
      log.info(`[envio] WhatsApp da conta ${contaId} estava "${wa.status}" no banco e "open" na Evolution: corrigido para conectado.`);
    }
  }
  return { tokenTelegram, whatsapp: wa ? { status: statusWa!, instancia: wa.instancia } : null };
}

export const whatsappConectado = (ctx: ContextoCanais) => ctx.whatsapp?.status === 'conectado';

export type ResultadoDestino =
  | { ok: true; texto: string; mensagemId: string | null; aviso?: string }
  | { ok: false; texto: string | null; motivo: string };

/** Render do item por canal (mesma função e mesma semente do preview). */
export function renderPorCanal(item: LinhaFila, grupo: LinhaGrupo) {
  const cache = new Map<'telegram' | 'whatsapp', ReturnType<typeof montarEnvioItem>>();
  return (canal: 'telegram' | 'whatsapp') => {
    if (!cache.has(canal)) cache.set(canal, montarEnvioItem(item, grupo, canal));
    return cache.get(canal)!;
  };
}

/** Envia o item a UM destino (Telegram ou WhatsApp). Nunca lança: erro vira { ok: false, motivo }. */
export async function enviarAoDestino(
  deps: DepsEnvio,
  ctx: ContextoCanais,
  contaId: string,
  item: LinhaFila,
  d: Destino,
  render: ReturnType<typeof renderPorCanal>,
): Promise<ResultadoDestino> {
  const msg = render(d.channel);
  const foto = msg.fotoUrl;
  if (!d.active) return { ok: false, texto: null, motivo: 'Destino inativo' };
  if (d.channel === 'telegram') {
    if (!ctx.tokenTelegram) return { ok: false, texto: msg.texto, motivo: 'Bot do Telegram não conectado' };
    try {
      const r = await enviarParaDestino(
        { db: deps.db, chamar: deps.chamarTelegram, contaId, token: ctx.tokenTelegram, imagem: deps.imagem },
        d,
        { texto: msg.texto, fotoUrl: foto, excedeLegenda: msg.excedeLegenda },
      );
      return r.ok ? { ok: true, texto: msg.texto, mensagemId: String(r.messageId), aviso: r.aviso } : { ok: false, texto: msg.texto, motivo: r.erro };
    } catch (e) {
      if (!(e instanceof ErroTelegram)) log.erro(`[envio] erro inesperado no Telegram: conta=${contaId} item=${item.id}: ${(e as Error).message}`);
      return { ok: false, texto: msg.texto, motivo: e instanceof ErroTelegram ? traduzirErro(e) : 'Erro inesperado ao enviar pelo Telegram' };
    }
  }
  // WhatsApp desconectado (ou sem instância/Evolution): falha só este destino, sem esperar nem tentar.
  if (!ctx.whatsapp || ctx.whatsapp.status !== 'conectado') return { ok: false, texto: msg.texto, motivo: 'WhatsApp desconectado' };
  if (!deps.evolution) return { ok: false, texto: msg.texto, motivo: 'WhatsApp não configurado no servidor' };
  try {
    const r = await enviarWhatsapp(deps.evolution, ctx.whatsapp.instancia, d.external_id, msg.texto, msg.caracteres, foto);
    return { ok: true, texto: msg.texto, mensagemId: r.id, aviso: r.aviso };
  } catch (e) {
    const motivo = e instanceof ErroEvolution ? traduzirErroEvolution(e) : 'Erro inesperado ao enviar pelo WhatsApp';
    if (!(e instanceof ErroEvolution)) log.erro(`[envio] erro inesperado no WhatsApp: conta=${contaId} item=${item.id}: ${(e as Error).message}`);
    return { ok: false, texto: msg.texto, motivo: /^O WhatsApp não está conectado/.test(motivo) ? 'WhatsApp desconectado' : motivo };
  }
}

/** Um dispatch por destino (Histórico, dedupe e tetos). */
export async function gravarResultado(
  deps: Pick<DepsEnvio, 'db' | 'agora'>,
  contaId: string,
  item: LinhaFila,
  grupo: LinhaGrupo,
  d: Destino,
  r: ResultadoDestino,
  automacao?: { automationId: string; runId: string },
): Promise<void> {
  await registrarDispatch(deps.db, contaId, {
    queueItemId: item.id,
    groupId: grupo.id,
    destinoId: d.id,
    canal: d.channel,
    marketplace: item.marketplace,
    externalId: item.external_id,
    titulo: item.title,
    texto: r.texto,
    status: r.ok ? 'enviado' : 'falhou',
    erro: r.ok ? (r.aviso ?? null) : r.motivo,
    mensagemId: r.ok ? r.mensagemId : null,
    link: item.affiliate_url,
    origem: item.source,
    agoraIso: new Date(deps.agora()).toISOString(),
    automationId: automacao?.automationId,
    runId: automacao?.runId,
  });
}

/**
 * (i) Destinos em que o produto JÁ SAIU dentro de dedupe_days (mesmo id ou título parecido), venha de qual grupo vier.
 * O próprio item (reenvio depois de falha parcial) também conta: destino que já recebeu não recebe de novo.
 */
export async function destinosRepetidos(
  deps: Pick<DepsEnvio, 'db' | 'agora'>,
  contaId: string,
  item: LinhaFila,
  grupo: LinhaGrupo,
  destinos: readonly Destino[],
): Promise<Set<string>> {
  const agora = new Date(deps.agora());
  const desde = new Date(agora.getTime() - grupo.dedupe_days * 86_400_000).toISOString();
  const porDestino = await anterioresDosDestinos(deps.db, contaId, destinos.map((d) => d.id), desde);
  const repetidos = new Set<string>();
  for (const d of destinos) {
    const anteriores = porDestino.get(d.id) ?? [];
    if (!anteriores.length) continue;
    const r = removerDuplicados([{ marketplace: item.marketplace, externalId: item.external_id, title: item.title }], anteriores, grupo.dedupe_days, agora);
    if (r.duplicadas.length) repetidos.add(d.id);
  }
  return repetidos;
}

export type ResultadoConferencia =
  | { acao: 'enviar'; item: LinhaFila; aviso?: string }
  /** `chave`: descarte que o resumo da rodada conta à parte (hoje só a conferência de catálogo do ML). */
  | { acao: 'descartar'; motivo: string; chave?: typeof CHAVE_DESCARTE_CATALOGO }
  | { acao: 'adiar'; motivo: string };

/**
 * (h) Item há mais de 2 h na fila é rebuscado na loja antes de enviar: preço, imagem, disponibilidade.
 * Sumiu ou não passa mais nos filtros → descartar com motivo; mudou → atualiza o item; erro temporário → adiar.
 */
/**
 * (7A.7) Item de catálogo do Mercado Livre: o preço do hub NUNCA é postado sem conferência. Confere na API oficial SEMPRE (não só
 * depois de 2 h), usa o preço da API se a diferença for de até 2% e descarta se for maior, se a API não tiver o anúncio ou o preço.
 * Erro de rede/limite/credencial da API → adia (o item volta para a fila); jamais envia.
 */
async function conferirCatalogoMl(deps: DepsEnvio, contaId: string, item: LinhaFila, grupo: LinhaGrupo): Promise<ResultadoConferencia> {
  const idProduto = idProdutoCatalogoDaUrl(item.url);
  if (!idProduto) {
    return { acao: 'descartar', motivo: 'Catálogo: não achei o id do produto de catálogo na URL do item (formato /p/MLB…); não posto sem conferir o preço.', chave: CHAVE_DESCARTE_CATALOGO };
  }
  if (!deps.precoCatalogoMl) {
    return { acao: 'adiar', motivo: 'Não consegui conferir o preço do catálogo do Mercado Livre: a API oficial não está configurada no servidor (MELI_API_CLIENT_ID / MELI_API_CLIENT_SECRET).' };
  }
  let anuncios: AnuncioCatalogoApi[];
  try {
    anuncios = await deps.precoCatalogoMl(idProduto);
  } catch (e) {
    if (!(e instanceof ErroMarketplace)) throw e;
    log.aviso(`[envio] conferência de catálogo falhou: conta=${contaId} item=${item.id} codigo=${e.codigo ?? '-'}`);
    return { acao: 'adiar', motivo: `Não consegui conferir o preço do catálogo do Mercado Livre na API oficial (${e.mensagem})` };
  }
  const r = avaliarConferenciaCatalogo(item, anuncios, filtrosDoGrupo(grupo), { marketplacesComCategoria: marketplacesComCategoria(grupo) });
  if (r.acao === 'descartar') {
    log.info(`[envio] catálogo descartado: conta=${contaId} item=${item.id}: ${r.motivo}`);
    return { acao: 'descartar', motivo: r.motivo, chave: CHAVE_DESCARTE_CATALOGO };
  }
  const iso = new Date(deps.agora()).toISOString();
  await atualizarItemRebuscado(deps.db, contaId, item.id, r.atualizar, iso);
  if (r.aviso) log.info(`[envio] ${r.aviso}: conta=${contaId} item=${item.id}`);
  return { acao: 'enviar', item: { ...item, ...r.atualizar, refreshed_at: iso } as LinhaFila, aviso: r.aviso };
}

export async function conferirItemVelho(
  deps: DepsEnvio,
  contaId: string,
  item: LinhaFila,
  grupo: LinhaGrupo,
  opcoes: { rodadaAutomatica?: boolean } = {},
): Promise<ResultadoConferencia> {
  const agoraMs = deps.agora();
  // Catálogo do ML: conferência na API SEMPRE, em rodada automática e em "Enviar agora" (não depende da idade do item).
  // (Catálogo vindo da extensão, com o preço lido da página, não tem anúncio na API: segue o caminho de antes, com a validade de 24 h.)
  if (conferivelNaApi(item)) return conferirCatalogoMl(deps, contaId, item, grupo);
  // Anúncio único do ML não tem rebusca (a API com token de aplicação não lê anúncio de terceiro): item de mais de 24 h não sai
  // sozinho. "Enviar agora" manual não passa por aqui com rodadaAutomatica: o dono vê o preço e decide.
  if (opcoes.rodadaAutomatica && mlExpirado(item, agoraMs)) return { acao: 'descartar', motivo: MOTIVO_ML_EXPIRADO };
  if (!deps.rebuscar || !precisaRebuscar(item, agoraMs)) return { acao: 'enviar', item };
  let nova: Awaited<ReturnType<Rebuscar>>;
  try {
    nova = await deps.rebuscar(contaId, item.marketplace, item.external_id);
  } catch (e) {
    if (!(e instanceof ErroMarketplace)) throw e;
    log.aviso(`[envio] rebusca falhou: conta=${contaId} item=${item.id} loja=${item.marketplace} codigo=${e.codigo ?? '-'}`);
    return { acao: 'adiar', motivo: `Não consegui conferir o preço na loja antes de enviar (${e.mensagem})` };
  }
  if (nova === 'sem_suporte') return { acao: 'enviar', item };
  const r = avaliarRebusca(item, nova, filtrosDoGrupo(grupo), { marketplacesComCategoria: marketplacesComCategoria(grupo) });
  const iso = new Date(agoraMs).toISOString();
  if (r.acao === 'descartar') {
    log.info(`[envio] rebusca descartou: conta=${contaId} item=${item.id}: ${r.motivo}`);
    return { acao: 'descartar', motivo: r.motivo };
  }
  await atualizarItemRebuscado(deps.db, contaId, item.id, r.atualizar, iso);
  if (r.aviso) log.info(`[envio] ${r.aviso}: conta=${contaId} item=${item.id}`);
  return { acao: 'enviar', item: { ...item, ...r.atualizar, refreshed_at: iso } as LinhaFila, aviso: r.aviso };
}

export async function processarEnvio(deps: DepsEnvio, contaId: string, itemOriginal: LinhaFila, grupo: LinhaGrupo): Promise<ResultadoEnvioItem> {
  const iso = () => new Date(deps.agora()).toISOString();
  const falhas: { canal: string; destino: string; motivo: string }[] = [];
  let enviados = 0;

  const destinos = await destinosDoGrupo(deps.db, contaId, grupo.id);
  if (!destinos.length) {
    const erro = 'O grupo não tem destinos. Edite o grupo e escolha onde postar.';
    await finalizarItem(deps.db, contaId, itemOriginal.id, { status: 'falhou', erro, agoraIso: iso() });
    return { status: 'falhou', enviados: 0, falhas: 0, erro };
  }

  // (h) Rebusca de item velho.
  const conferido = await conferirItemVelho(deps, contaId, itemOriginal, grupo);
  if (conferido.acao !== 'enviar') {
    const status = conferido.acao === 'descartar' ? 'pulado' : 'falhou';
    await finalizarItem(deps.db, contaId, itemOriginal.id, { status, erro: conferido.motivo, agoraIso: iso() });
    return { status: 'falhou', enviados: 0, falhas: 0, erro: conferido.motivo };
  }
  const item = conferido.item;

  // (i) Dedupe por destino: destino que já recebeu o produto (por qualquer grupo) é pulado, sem dispatch.
  const repetidos = await destinosRepetidos(deps, contaId, item, grupo, destinos);
  const alvo = destinos.filter((d) => !repetidos.has(d.id));
  if (!alvo.length) {
    const erro = 'Repetido: esse produto já saiu em todos os destinos do grupo dentro do período sem repetir.';
    await finalizarItem(deps.db, contaId, item.id, { status: 'pulado', erro, agoraIso: iso() });
    return { status: 'falhou', enviados: 0, falhas: 0, erro };
  }

  const ctx = await lerContextoCanais(deps, contaId);
  const render = renderPorCanal(item, grupo);
  // Telegram primeiro (rápido, sem intervalo); WhatsApp depois, com intervalo aleatório entre os grupos.
  const telegram = alvo.filter((d) => d.channel === 'telegram');
  const whatsapp = alvo.filter((d) => d.channel === 'whatsapp');
  let primeiroWa = true;
  // Limite de disparos por dia do plano (servidor, 30/10/2026): conferido antes de cada post (um por destino).
  const plano = await planoDaConta(deps.db, contaId);
  for (const d of [...telegram, ...whatsapp]) {
    if (plano.max_dispatches_day !== null) {
      const feitos = await disparosDaContaHoje(deps.db, contaId, inicioDoDiaBrasilia(deps.agora()));
      if (disparosRestantesHoje(plano, feitos) <= 0) {
        falhas.push({ canal: d.channel, destino: nomeDe(d), motivo: mensagemLimiteDiario(plano) });
        continue;
      }
    }
    const tentaWa = d.channel === 'whatsapp' && d.active && whatsappConectado(ctx) && !!deps.evolution;
    if (tentaWa) {
      if (!primeiroWa) await deps.esperar(Math.round(INTERVALO_WA_MIN_MS + deps.aleatorio() * (INTERVALO_WA_MAX_MS - INTERVALO_WA_MIN_MS)));
      primeiroWa = false;
    }
    const r = await enviarAoDestino(deps, ctx, contaId, item, d, render);
    await gravarResultado(deps, contaId, item, grupo, d, r);
    if (r.ok) enviados++;
    else falhas.push({ canal: d.channel, destino: nomeDe(d), motivo: r.motivo });
  }

  const status = statusFinal(enviados);
  const pulados = repetidos.size ? [`repetido em ${repetidos.size} destino(s)`] : [];
  const erro = resumirErros(falhas) ?? (pulados.length ? pulados[0]! : null);
  await finalizarItem(deps.db, contaId, item.id, { status, erro, agoraIso: iso() });
  return { status, enviados, falhas: falhas.length, erro };
}

async function enviarWhatsapp(
  api: ApiEvolution,
  instancia: string,
  jid: string,
  texto: string,
  caracteres: number,
  fotoUrl: string | null,
): Promise<{ id: string | null; aviso?: string }> {
  if (!fotoUrl) {
    await api.enviarTexto(instancia, jid, texto);
    return { id: null };
  }
  const longa = caracteres > LIMITE_LEGENDA_WA;
  try {
    const r = await api.enviarImagem(instancia, jid, { url: fotoUrl, legenda: longa ? undefined : texto });
    if (longa) await api.enviarTexto(instancia, jid, texto);
    return { id: r.id };
  } catch (e) {
    // A imagem não passou (URL que a Evolution não alcança, formato recusado): manda só o texto e registra o motivo.
    // Conexão, timeout e erro da própria Evolution NÃO caem aqui: seguem como falha do destino.
    if (e instanceof ErroEvolution && e.codigo === 400) {
      await api.enviarTexto(instancia, jid, texto);
      return { id: null, aviso: `imagem não enviada (${e.descricao}); seguiu só o texto` };
    }
    throw e;
  }
}
