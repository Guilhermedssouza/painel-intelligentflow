// "Enviar agora": processa um item da fila para todos os destinos do grupo, em segundo plano.
//
// - Render: ÚNICA função do core (renderizarItemFila): template do grupo (ou custom_text), variante sorteada
//   com semente = id do item (igual ao preview), texto extra da loja.
// - Telegram: sendPhoto com legenda HTML; legenda > 1024 → foto e depois o texto; URL de imagem recusada →
//   baixa e sobe como arquivo; se isso também falhar, só texto (o motivo vai para o Histórico).
// - WhatsApp: imagem com legenda pela Evolution, intervalo aleatório de 8–20 s entre destinos de WhatsApp.
// - Um dispatch por destino. Item 'enviado' se ao menos um destino recebeu, 'falhou' se nenhum recebeu.
// - WhatsApp desconectado vira dispatch 'falhou' ("WhatsApp desconectado") e NÃO trava o Telegram.

import { renderizarItemFila, type LinhaFila, type LinhaGrupo } from '@intelligentflow/core';
import { decifrar } from '../cripto';
import { finalizarItem, registrarDispatch } from '../dbFila';
import { destinosDoGrupo } from '../dbGrupos';
import { canalTelegram, whatsappPorConta, type Db, type Destino } from '../db';
import { log } from '../log';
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

export async function processarEnvio(deps: DepsEnvio, contaId: string, item: LinhaFila, grupo: LinhaGrupo): Promise<ResultadoEnvioItem> {
  const iso = () => new Date(deps.agora()).toISOString();
  const falhas: { canal: string; destino: string; motivo: string }[] = [];
  let enviados = 0;

  const gravar = async (
    d: Destino,
    r: { ok: true; texto: string; mensagemId: string | null; aviso?: string } | { ok: false; texto: string | null; motivo: string },
  ) => {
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
      agoraIso: iso(),
    });
    if (r.ok) enviados++;
    else falhas.push({ canal: d.channel, destino: nomeDe(d), motivo: r.motivo });
  };

  const destinos = await destinosDoGrupo(deps.db, contaId, grupo.id);
  if (!destinos.length) {
    const erro = 'O grupo não tem destinos. Edite o grupo e escolha onde postar.';
    await finalizarItem(deps.db, contaId, item.id, { status: 'falhou', erro, agoraIso: iso() });
    return { status: 'falhou', enviados: 0, falhas: 0, erro };
  }

  const render = (canal: 'telegram' | 'whatsapp') =>
    renderizarItemFila({ templateGrupo: grupo.template, textoEditado: item.custom_text, item, textosExtras: grupo.extra_texts, canal });
  const foto = grupo.image_mode === 'foto' && item.image_url ? item.image_url : null;

  // Telegram primeiro (rápido, sem intervalo); WhatsApp depois, com intervalo aleatório entre os grupos.
  const telegram = destinos.filter((d) => d.channel === 'telegram');
  const whatsapp = destinos.filter((d) => d.channel === 'whatsapp');

  // ===== Telegram =====
  if (telegram.length) {
    let token: string | null = null;
    try {
      const canal = await canalTelegram(deps.db, contaId);
      token = canal?.token ? decifrar(canal.token, deps.chave, contextoToken(contaId)) : null;
    } catch {
      token = null;
    }
    const msg = render('telegram');
    for (const d of telegram) {
      if (!d.active) {
        await gravar(d, { ok: false, texto: null, motivo: 'Destino inativo' });
        continue;
      }
      if (!token) {
        await gravar(d, { ok: false, texto: msg.texto, motivo: 'Bot do Telegram não conectado' });
        continue;
      }
      try {
        const r = await enviarParaDestino(
          { db: deps.db, chamar: deps.chamarTelegram, contaId, token, imagem: deps.imagem },
          d,
          { texto: msg.texto, fotoUrl: foto, excedeLegenda: msg.excedeLegenda },
        );
        if (r.ok) await gravar(d, { ok: true, texto: msg.texto, mensagemId: String(r.messageId), aviso: r.aviso });
        else await gravar(d, { ok: false, texto: msg.texto, motivo: r.erro });
      } catch (e) {
        await gravar(d, { ok: false, texto: msg.texto, motivo: e instanceof ErroTelegram ? traduzirErro(e) : 'Erro inesperado ao enviar pelo Telegram' });
        if (!(e instanceof ErroTelegram)) log.erro(`[envio] erro inesperado no Telegram: conta=${contaId} item=${item.id}: ${(e as Error).message}`);
      }
    }
  }

  // ===== WhatsApp =====
  if (whatsapp.length) {
    const canal = await whatsappPorConta(deps.db, contaId);
    const msg = render('whatsapp');
    let primeiro = true;
    for (const d of whatsapp) {
      if (!d.active) {
        await gravar(d, { ok: false, texto: null, motivo: 'Destino inativo' });
        continue;
      }
      // Desconectado (ou sem instância/Evolution): falha só os destinos de WhatsApp, sem esperar nem tentar.
      if (!canal || canal.status !== 'conectado') {
        await gravar(d, { ok: false, texto: msg.texto, motivo: 'WhatsApp desconectado' });
        continue;
      }
      if (!deps.evolution) {
        await gravar(d, { ok: false, texto: msg.texto, motivo: 'WhatsApp não configurado no servidor' });
        continue;
      }
      if (!primeiro) await deps.esperar(Math.round(INTERVALO_WA_MIN_MS + deps.aleatorio() * (INTERVALO_WA_MAX_MS - INTERVALO_WA_MIN_MS)));
      primeiro = false;
      try {
        const r = await enviarWhatsapp(deps.evolution, canal.instancia, d.external_id, msg.texto, msg.caracteres, foto);
        await gravar(d, { ok: true, texto: msg.texto, mensagemId: r.id, aviso: r.aviso });
      } catch (e) {
        const motivo = e instanceof ErroEvolution ? traduzirErroEvolution(e) : 'Erro inesperado ao enviar pelo WhatsApp';
        if (!(e instanceof ErroEvolution)) log.erro(`[envio] erro inesperado no WhatsApp: conta=${contaId} item=${item.id}: ${(e as Error).message}`);
        await gravar(d, { ok: false, texto: msg.texto, motivo: /^O WhatsApp não está conectado/.test(motivo) ? 'WhatsApp desconectado' : motivo });
      }
    }
  }

  const status = statusFinal(enviados);
  const erro = resumirErros(falhas);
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
