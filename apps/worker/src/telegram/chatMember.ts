// Decide o que fazer com o destino a partir da situação do bot num chat.
// Usado pelo webhook (my_chat_member) e pelo "Adicionar por @canal ou chat_id" (getChatMember).
//
// Limitação real do Telegram: my_chat_member só chega quando o status do bot MUDA.
// Grupo/canal em que o bot já era admin antes de conectar não chega sozinho → "Adicionar por @".

import type { Chat, ChatMember, Update } from './api';

export type AcaoDestino =
  | { tipo: 'ativar'; chatId: string; nome: string; admin: boolean }
  | { tipo: 'desativar'; chatId: string; motivo: string }
  | { tipo: 'rebaixar'; chatId: string }
  | { tipo: 'ignorar'; motivo: string };

export function nomeDoChat(chat: Chat): string {
  return chat.title ?? (chat.username ? `@${chat.username}` : String(chat.id));
}

/**
 * Situação do bot no chat → ação.
 * - admin (com permissão de publicar, no canal) → ativar;
 * - saiu / removido / sem permissão de enviar → desativar;
 * - em grupo, deixou de ser admin mas continua podendo enviar → rebaixar (só marca is_admin = false).
 */
export function avaliarMembro(chat: Chat, membro: ChatMember): AcaoDestino {
  const chatId = String(chat.id);
  if (chat.type === 'private') return { tipo: 'ignorar', motivo: 'conversa privada' };

  switch (membro.status) {
    case 'creator':
    case 'administrator':
      if (chat.type === 'channel' && membro.status === 'administrator' && membro.can_post_messages === false) {
        return { tipo: 'desativar', chatId, motivo: 'O bot é administrador do canal, mas sem permissão de publicar mensagens.' };
      }
      return { tipo: 'ativar', chatId, nome: nomeDoChat(chat), admin: true };
    case 'left':
    case 'kicked':
      return { tipo: 'desativar', chatId, motivo: 'O bot não está mais nesse chat.' };
    case 'member':
    case 'restricted':
      if (chat.type === 'channel') {
        return { tipo: 'desativar', chatId, motivo: 'No canal, o bot precisa ser administrador com permissão de publicar.' };
      }
      if (membro.status === 'restricted' && membro.can_send_messages === false) {
        return { tipo: 'desativar', chatId, motivo: 'O bot está proibido de enviar mensagens nesse grupo.' };
      }
      return { tipo: 'rebaixar', chatId };
  }
}

/** Interpreta um update do webhook. Só my_chat_member interessa (allowed_updates). */
export function interpretarUpdate(update: Update): AcaoDestino {
  const m = update.my_chat_member;
  if (!m) return { tipo: 'ignorar', motivo: 'não é my_chat_member' };
  return avaliarMembro(m.chat, m.new_chat_member);
}

/**
 * Para "Adicionar por @canal ou chat_id": o bot pode postar ali agora?
 * Em grupo, membro comum serve se o grupo deixa membros enviarem mensagens.
 */
export function podePostar(chat: Chat, membro: ChatMember): { ok: true; admin: boolean } | { ok: false; erro: string } {
  const acao = avaliarMembro(chat, membro);
  if (acao.tipo === 'ativar') return { ok: true, admin: acao.admin };
  if (acao.tipo === 'rebaixar') {
    if (membro.status === 'member' && chat.permissions?.can_send_messages === false) {
      return { ok: false, erro: 'Nesse grupo só administradores podem enviar mensagens. Torne o bot administrador.' };
    }
    return { ok: true, admin: false };
  }
  if (acao.tipo === 'desativar') return { ok: false, erro: acao.motivo };
  return { ok: false, erro: 'Só dá para usar grupos e canais, não conversas privadas.' };
}
