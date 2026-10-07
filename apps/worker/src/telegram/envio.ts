// Envio para um destino do Telegram, com os dois erros que exigem ação:
// - 400 com migrate_to_chat_id: o grupo virou supergrupo e ganhou outro chat_id → atualiza o destino e reenvia;
// - 403: o bot foi removido/bloqueado → desativa o destino e cria aviso crítico.

import { criarAviso, desativarDestino, trocarChatId, type Db, type Destino } from '../db';
import { ErroTelegram, type ChamarTelegram } from './api';

export interface MensagemTelegram {
  /** HTML (saída do motor de template para o canal 'telegram'). */
  texto: string;
  fotoUrl?: string | null;
  /** Texto passa de 1024 (limite da legenda): manda a foto e o texto separados. */
  excedeLegenda?: boolean;
}

export type ResultadoEnvio =
  | { ok: true; messageId: number; chatId: string }
  | { ok: false; erro: string; codigo: number; destinoDesativado: boolean };

interface Mensagem {
  message_id: number;
}

async function mandar(chamar: ChamarTelegram, token: string, chatId: string, m: MensagemTelegram): Promise<number> {
  if (m.fotoUrl && !m.excedeLegenda) {
    const r = await chamar<Mensagem>(token, 'sendPhoto', { chat_id: chatId, photo: m.fotoUrl, caption: m.texto, parse_mode: 'HTML' });
    return r.message_id;
  }
  if (m.fotoUrl) await chamar<Mensagem>(token, 'sendPhoto', { chat_id: chatId, photo: m.fotoUrl });
  const r = await chamar<Mensagem>(token, 'sendMessage', { chat_id: chatId, text: m.texto, parse_mode: 'HTML' });
  return r.message_id;
}

export async function enviarParaDestino(
  deps: { db: Db; chamar: ChamarTelegram; contaId: string; token: string },
  destino: Pick<Destino, 'id' | 'external_id' | 'name'>,
  m: MensagemTelegram,
): Promise<ResultadoEnvio> {
  let chatId = destino.external_id;
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    try {
      return { ok: true, messageId: await mandar(deps.chamar, deps.token, chatId, m), chatId };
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
