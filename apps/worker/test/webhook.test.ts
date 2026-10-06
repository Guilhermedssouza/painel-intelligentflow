import { describe, expect, it } from 'vitest';
import { gerarSegredo, hashSegredo, segredoConfere } from '../src/telegram/segredo';
import { A, B, SEGREDO_A, SEGREDO_B, cenario } from './cenario';

const adicionado = (chatId: number, titulo: string, status = 'administrator') => ({
  update_id: 10,
  my_chat_member: {
    chat: { id: chatId, type: 'supergroup', title: titulo },
    date: 0,
    old_chat_member: { status: 'left', user: { id: 1111111, is_bot: true } },
    new_chat_member: { status, user: { id: 1111111, is_bot: true } },
  },
});

const HEADER = 'x-telegram-bot-api-secret-token';

describe('segredo do webhook', () => {
  it('gera segredo no formato aceito pelo Telegram', () => {
    expect(gerarSegredo()).toMatch(/^[A-Za-z0-9_-]{1,256}$/);
    expect(gerarSegredo()).not.toBe(gerarSegredo());
  });
  it('confere só o segredo certo', () => {
    const h = hashSegredo('abc');
    expect(segredoConfere('abc', h)).toBe(true);
    expect(segredoConfere('abd', h)).toBe(false);
    expect(segredoConfere('', h)).toBe(false);
    expect(segredoConfere(undefined, h)).toBe(false);
    expect(segredoConfere('abc', null)).toBe(false);
  });
});

describe('POST /tg/:accountId', () => {
  it('sem o header → 401 e não grava nada', async () => {
    const { pedir, banco } = cenario();
    const r = await pedir(null, 'POST', `/tg/${A.conta}`, adicionado(-100777, 'Novo'));
    expect(r.status).toBe(401);
    expect(banco.linhas('destinations')).toHaveLength(2);
  });

  it('segredo errado → 401', async () => {
    const { pedir, banco } = cenario();
    const r = await pedir(null, 'POST', `/tg/${A.conta}`, adicionado(-100777, 'Novo'), { [HEADER]: 'chute' });
    expect(r.status).toBe(401);
    expect(banco.linhas('destinations')).toHaveLength(2);
  });

  it('segredo da conta B na URL da conta A → 401', async () => {
    const { pedir, banco } = cenario();
    const r = await pedir(null, 'POST', `/tg/${A.conta}`, adicionado(-100777, 'Novo'), { [HEADER]: SEGREDO_B });
    expect(r.status).toBe(401);
    expect(banco.linhas('destinations')).toHaveLength(2);
  });

  it('conta inexistente ou id inválido → 401', async () => {
    const { pedir } = cenario();
    expect((await pedir(null, 'POST', '/tg/nao-e-uuid', adicionado(-1, 'x'), { [HEADER]: SEGREDO_A })).status).toBe(401);
    expect(
      (await pedir(null, 'POST', '/tg/cccccccc-0000-4000-a000-000000000003', adicionado(-1, 'x'), { [HEADER]: SEGREDO_A })).status,
    ).toBe(401);
  });

  it('bot desconectado (sem segredo gravado) → 401', async () => {
    const { pedir, canal } = cenario();
    canal(A.conta).webhook_secret = null;
    expect((await pedir(null, 'POST', `/tg/${A.conta}`, adicionado(-1, 'x'), { [HEADER]: SEGREDO_A })).status).toBe(401);
  });

  it('segredo certo + bot virou admin → cria destino na conta da URL', async () => {
    const { pedir, banco } = cenario();
    const r = await pedir(null, 'POST', `/tg/${A.conta}`, adicionado(-100777, 'Ofertas e Promoções BR'), { [HEADER]: SEGREDO_A });
    expect(r.status).toBe(200);
    const novo = banco.linhas('destinations').find((l) => l.external_id === '-100777')!;
    expect(novo).toMatchObject({ account_id: A.conta, channel: 'telegram', name: 'Ofertas e Promoções BR', active: true, is_admin: true });
  });

  it('bot removido → marca o destino inativo, sem apagar', async () => {
    const { pedir, banco } = cenario();
    await pedir(null, 'POST', `/tg/${A.conta}`, adicionado(-100777, 'Grupo'), { [HEADER]: SEGREDO_A });
    await pedir(null, 'POST', `/tg/${A.conta}`, adicionado(-100777, 'Grupo', 'kicked'), { [HEADER]: SEGREDO_A });
    const linhas = banco.linhas('destinations').filter((l) => l.external_id === '-100777');
    expect(linhas).toHaveLength(1);
    expect(linhas[0]!.active).toBe(false);
  });

  it('remoção na conta A não desativa o mesmo chat na conta B', async () => {
    const { pedir, destino } = cenario();
    // -100222 é o grupo da B
    await pedir(null, 'POST', `/tg/${A.conta}`, adicionado(-100222, 'Grupo', 'kicked'), { [HEADER]: SEGREDO_A });
    expect(destino('db000000-0000-4000-a000-000000000002').active).toBe(true);
  });

  it('readicionado → reativa a mesma linha', async () => {
    const { pedir, banco } = cenario();
    await pedir(null, 'POST', `/tg/${B.conta}`, adicionado(-100222, 'Grupo da B', 'kicked'), { [HEADER]: SEGREDO_B });
    await pedir(null, 'POST', `/tg/${B.conta}`, adicionado(-100222, 'Grupo da B renomeado'), { [HEADER]: SEGREDO_B });
    const linhas = banco.linhas('destinations').filter((l) => l.external_id === '-100222');
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({ active: true, name: 'Grupo da B renomeado' });
  });
});
