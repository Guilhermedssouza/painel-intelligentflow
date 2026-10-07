// Envio para um destino do Telegram, com os dois erros que exigem ação:
// - 400 com migrate_to_chat_id: o grupo virou supergrupo e ganhou outro chat_id → atualiza o destino e reenvia;
// - 403: o bot foi removido/bloqueado → desativa o destino e cria aviso crítico.

import { criarAviso, desativarDestino, trocarChatId, type Db, type Destino } from '../db';
import type { BaixarImagem } from '../envio/imagem';
import { ErroTelegram, type ChamarTelegram, type UploadFotoTelegram } from './api';

export interface MensagemTelegram {
  /** HTML (saída do motor de template para o canal 'telegram'). */
  texto: string;
  fotoUrl?: string | null;
  /** Texto passa de 1024 (limite da legenda): manda a foto e o texto separados. */
  excedeLegenda?: boolean;
}

export type ResultadoEnvio =
  /** `aviso`: o envio deu certo, mas a foto seguiu por outro caminho (upload) ou foi só o texto. Vai para o Histórico. */
  | { ok: true; messageId: number; chatId: string; aviso?: string }
  | { ok: false; erro: string; codigo: number; destinoDesativado: boolean };

interface Mensagem {
  message_id: number;
}

/** Ferramentas do plano B da foto: baixar a imagem e mandá-la como arquivo. Sem elas, só texto. */
export interface FerramentasImagem {
  baixar: BaixarImagem;
  upload: UploadFotoTelegram;
}

/**
 * O Telegram recusou a IMAGEM (não o chat nem o bot). Descrições da Bot API para URL de foto ruim:
 * "wrong file identifier/HTTP URL specified", "failed to get HTTP URL content", "wrong type of the web page content",
 * IMAGE_PROCESS_FAILED, PHOTO_INVALID_DIMENSIONS, PHOTO_SAVE_FILE_INVALID, PHOTO_EXT_INVALID.
 * (Descrições conhecidas da Bot API; não conferidas contra o Telegram real nesta sessão.)
 */
export function erroDeImagem(e: ErroTelegram): boolean {
  if (e.codigo === 0) return true;
  if (e.codigo !== 400) return false;
  return /wrong file identifier|http url|web page content|image_process_failed|photo_invalid_dimensions|photo_save_file_invalid|photo_ext_invalid|failed to get/i.test(e.descricao);
}

type ResultadoFoto = { ok: true; messageId: number; aviso?: string } | { ok: false; aviso: string };

/** Foto pela URL; se o Telegram recusar a imagem, baixa e sobe como arquivo; se isso falhar, desiste da foto. */
async function mandarFoto(
  d: { chamar: ChamarTelegram; token: string; imagem?: FerramentasImagem },
  chatId: string,
  fotoUrl: string,
  legenda?: string,
): Promise<ResultadoFoto> {
  try {
    const r = await d.chamar<Mensagem>(d.token, 'sendPhoto', {
      chat_id: chatId,
      photo: fotoUrl,
      ...(legenda ? { caption: legenda, parse_mode: 'HTML' } : {}),
    });
    return { ok: true, messageId: r.message_id };
  } catch (e) {
    if (!(e instanceof ErroTelegram) || !erroDeImagem(e)) throw e; // 403, migrate_to_chat_id, 429...: tratados lá fora
    if (!d.imagem) return { ok: false, aviso: `foto não enviada (o Telegram recusou a imagem: ${e.descricao}); seguiu só o texto` };
    try {
      const img = await d.imagem.baixar(fotoUrl);
      const r = await d.imagem.upload(d.token, chatId, img, legenda);
      return { ok: true, messageId: r.message_id, aviso: 'o Telegram recusou a URL da imagem; ela foi enviada por upload' };
    } catch (e2) {
      if (e2 instanceof ErroTelegram && !erroDeImagem(e2)) throw e2;
      const motivo = e2 instanceof ErroTelegram ? e2.descricao : (e2 as Error).message;
      return { ok: false, aviso: `foto não enviada (o Telegram recusou a URL e o upload falhou: ${motivo}); seguiu só o texto` };
    }
  }
}

async function mandar(
  d: { chamar: ChamarTelegram; token: string; imagem?: FerramentasImagem },
  chatId: string,
  m: MensagemTelegram,
): Promise<{ messageId: number; aviso?: string }> {
  const texto = async () => (await d.chamar<Mensagem>(d.token, 'sendMessage', { chat_id: chatId, text: m.texto, parse_mode: 'HTML' })).message_id;
  if (!m.fotoUrl) return { messageId: await texto() };
  if (!m.excedeLegenda) {
    const f = await mandarFoto(d, chatId, m.fotoUrl, m.texto);
    return f.ok ? { messageId: f.messageId, aviso: f.aviso } : { messageId: await texto(), aviso: f.aviso };
  }
  // Legenda passa de 1024: foto sozinha e depois o texto.
  const f = await mandarFoto(d, chatId, m.fotoUrl);
  return { messageId: await texto(), aviso: f.ok ? f.aviso : f.aviso };
}

export async function enviarParaDestino(
  deps: { db: Db; chamar: ChamarTelegram; contaId: string; token: string; imagem?: FerramentasImagem },
  destino: Pick<Destino, 'id' | 'external_id' | 'name'>,
  m: MensagemTelegram,
): Promise<ResultadoEnvio> {
  let chatId = destino.external_id;
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    try {
      const r = await mandar(deps, chatId, m);
      return { ok: true, messageId: r.messageId, chatId, ...(r.aviso ? { aviso: r.aviso } : {}) };
    } catch (e) {
      if (!(e instanceof ErroTelegram)) throw e;
      const novo = e.parametros.migrate_to_chat_id;
      if (e.codigo === 400 && novo !== undefined && tentativa === 0) {
        chatId = String(novo);
        const trocou = await trocarChatId(deps.db, deps.contaId, destino.id, chatId);
        if (!trocou) {
          await criarAviso(deps.db, deps.contaId, {
            nivel: 'atencao',
            codigo: `tg_supergrupo:${destino.id}`,
            mensagem: `O grupo "${destino.name ?? destino.external_id}" virou supergrupo e já estava cadastrado de novo. O destino antigo foi desativado: confira os grupos de disparo.`,
            acaoRotulo: 'Ver canais',
            acaoLink: '/canais',
          });
        }
        continue;
      }
      if (e.codigo === 403) {
        await desativarDestino(deps.db, deps.contaId, destino.id);
        await criarAviso(deps.db, deps.contaId, {
          nivel: 'critico',
          codigo: `tg_bot_removido:${destino.id}`,
          mensagem: `O bot não consegue mais enviar em "${destino.name ?? destino.external_id}" (removido ou bloqueado). O destino foi desativado.`,
          acaoRotulo: 'Ver canais',
          acaoLink: '/canais',
        });
        return { ok: false, erro: 'O bot foi removido desse grupo/canal ou perdeu a permissão. O destino foi desativado.', codigo: 403, destinoDesativado: true };
      }
      return { ok: false, erro: traduzirErro(e), codigo: e.codigo, destinoDesativado: false };
    }
  }
  return { ok: false, erro: 'O grupo mudou de endereço mais de uma vez. Tente de novo.', codigo: 400, destinoDesativado: false };
}

export function traduzirErro(e: ErroTelegram): string {
  const d = e.descricao.toLowerCase();
  if (e.codigo === 0) return e.descricao;
  if (e.codigo === 401) return 'O Telegram recusou o token do bot. Conecte o bot de novo.';
  if (e.codigo === 429) return `O Telegram pediu para esperar ${e.parametros.retry_after ?? 'alguns'} segundos antes de enviar de novo.`;
  if (d.includes('chat not found')) return 'O Telegram não achou esse grupo/canal. O bot ainda está nele?';
  if (d.includes('not enough rights')) return 'O bot não tem permissão para enviar mensagens nesse grupo/canal.';
  return `O Telegram recusou a mensagem: ${e.descricao}`;
}
