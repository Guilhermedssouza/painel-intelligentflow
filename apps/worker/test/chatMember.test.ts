import { describe, expect, it } from 'vitest';
import type { Chat, ChatMember, Update } from '../src/telegram/api';
import { interpretarUpdate, podePostar } from '../src/telegram/chatMember';

const bot = { id: 1111111, is_bot: true, username: 'meu_bot' };
const grupo: Chat = { id: -100123, type: 'supergroup', title: 'Ofertas e Promoções BR' };
const canal: Chat = { id: -100456, type: 'channel', title: 'Canal de Ofertas', username: 'canalofertas' };
const m = (status: ChatMember['status'], extra: Partial<ChatMember> = {}): ChatMember => ({ status, user: bot, ...extra });

function update(chat: Chat, antes: ChatMember, depois: ChatMember): Update {
  return { update_id: 1, my_chat_member: { chat, date: 0, old_chat_member: antes, new_chat_member: depois } };
}

describe('my_chat_member', () => {
  it('adicionado já como admin → ativa o destino', () => {
    expect(interpretarUpdate(update(grupo, m('left'), m('administrator')))).toEqual({
      tipo: 'ativar',
      chatId: '-100123',
      nome: 'Ofertas e Promoções BR',
      admin: true,
    });
  });

  it('promovido de membro a admin → ativa', () => {
    expect(interpretarUpdate(update(grupo, m('member'), m('administrator')))).toMatchObject({ tipo: 'ativar', admin: true });
  });

  it('adicionado como admin de canal com permissão de publicar → ativa', () => {
    expect(interpretarUpdate(update(canal, m('left'), m('administrator', { can_post_messages: true })))).toMatchObject({
      tipo: 'ativar',
      chatId: '-100456',
    });
  });

  it('admin de canal SEM permissão de publicar → desativa', () => {
    expect(interpretarUpdate(update(canal, m('left'), m('administrator', { can_post_messages: false })))).toMatchObject({
      tipo: 'desativar',
    });
  });

  it('removido (kicked) → desativa', () => {
    expect(interpretarUpdate(update(grupo, m('administrator'), m('kicked')))).toMatchObject({ tipo: 'desativar', chatId: '-100123' });
  });

  it('saiu (left) → desativa', () => {
    expect(interpretarUpdate(update(canal, m('administrator'), m('left')))).toMatchObject({ tipo: 'desativar', chatId: '-100456' });
  });

  it('rebaixado de admin a membro no grupo → só marca que não é mais admin', () => {
    expect(interpretarUpdate(update(grupo, m('administrator'), m('member')))).toEqual({ tipo: 'rebaixar', chatId: '-100123' });
  });

  it('adicionado só como membro comum → não cria destino (precisa ser admin)', () => {
    expect(interpretarUpdate(update(grupo, m('left'), m('member'))).tipo).not.toBe('ativar');
  });

  it('restrito sem poder enviar → desativa', () => {
    expect(interpretarUpdate(update(grupo, m('administrator'), m('restricted', { can_send_messages: false })))).toMatchObject({
      tipo: 'desativar',
    });
  });

  it('conversa privada → ignora', () => {
    expect(interpretarUpdate(update({ id: 42, type: 'private' }, m('member'), m('kicked'))).tipo).toBe('ignorar');
  });

  it('update sem my_chat_member → ignora', () => {
    expect(interpretarUpdate({ update_id: 1 }).tipo).toBe('ignorar');
  });

  it('chat sem título usa o @', () => {
    expect(interpretarUpdate(update({ id: -1, type: 'channel', username: 'x_canal' }, m('left'), m('creator')))).toMatchObject({
      nome: '@x_canal',
    });
  });
});

describe('podePostar (adicionar por @canal ou chat_id)', () => {
  it('admin pode', () => expect(podePostar(grupo, m('administrator'))).toEqual({ ok: true, admin: true }));
  it('membro de grupo aberto pode, sem ser admin', () =>
    expect(podePostar({ ...grupo, permissions: { can_send_messages: true } }, m('member'))).toEqual({ ok: true, admin: false }));
  it('membro de grupo onde só admin fala não pode', () => {
    const r = podePostar({ ...grupo, permissions: { can_send_messages: false } }, m('member'));
    expect(r.ok).toBe(false);
  });
  it('membro comum de canal não pode', () => {
    const r = podePostar(canal, m('member'));
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.erro).toMatch(/administrador/);
  });
  it('bot fora do chat não pode', () => expect(podePostar(grupo, m('left')).ok).toBe(false));
});
