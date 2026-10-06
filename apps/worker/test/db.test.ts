// Cada função de src/db.ts chamada com a conta A e o id/chat da conta B não pode tocar na B.
// (O cliente do worker é service_role: sem esse filtro, nada no banco impediria.)

import { describe, expect, it } from 'vitest';
import * as db from '../src/db';
import { A, B, DESTINO_B, cenario } from './cenario';

describe('src/db.ts com a conta A e dados da conta B', () => {
  it('destino(): não acha o destino da B', async () => {
    const { banco } = cenario();
    expect(await db.destino(banco, A.conta, DESTINO_B)).toBeNull();
  });

  it('desativarDestino(): não desativa o destino da B', async () => {
    const { banco, destino } = cenario();
    await db.desativarDestino(banco, A.conta, DESTINO_B);
    expect(destino(DESTINO_B).active).toBe(true);
  });

  it('trocarChatId(): não troca o chat_id do destino da B', async () => {
    const { banco, destino } = cenario();
    await db.trocarChatId(banco, A.conta, DESTINO_B, '-1009');
    expect(destino(DESTINO_B).external_id).toBe('-100222');
  });

  it('desativarDestinoTelegram() / rebaixarDestinoTelegram(): não tocam no chat da B', async () => {
    const { banco, destino } = cenario();
    await db.desativarDestinoTelegram(banco, A.conta, '-100222');
    await db.rebaixarDestinoTelegram(banco, A.conta, '-100222');
    expect(destino(DESTINO_B)).toMatchObject({ active: true, is_admin: true });
  });

  it('salvarDestinoTelegram(): mesmo chat_id da B vira linha nova da A', async () => {
    const { banco, destino } = cenario();
    const d = await db.salvarDestinoTelegram(banco, A.conta, { chatId: '-100222', nome: 'outro nome', admin: false });
    expect(d.id).not.toBe(DESTINO_B);
    expect(destino(DESTINO_B).name).toBe('Grupo da B');
  });

  it('canalTelegram() / limparCanalTelegram(): só a própria conta', async () => {
    const { banco, canal } = cenario();
    expect((await db.canalTelegram(banco, A.conta))?.bot_username).toBe('bot_da_a');
    await db.limparCanalTelegram(banco, A.conta);
    expect(canal(B.conta).status).toBe('conectado');
  });

  it('criarAviso(): grava na conta pedida', async () => {
    const { banco } = cenario();
    await db.criarAviso(banco, A.conta, { nivel: 'info', codigo: 'x', mensagem: 'y' });
    expect(banco.linhas('alerts')).toEqual([expect.objectContaining({ account_id: A.conta })]);
  });

  it('contaDoUsuario(): devolve a conta do usuário, não outra', async () => {
    const { banco } = cenario();
    expect(await db.contaDoUsuario(banco, A.user)).toBe(A.conta);
    expect(await db.contaDoUsuario(banco, B.user)).toBe(B.conta);
  });
});
