// Duas contas (A e B) com bot conectado e um destino cada, prontas para os testes.

import { randomBytes } from 'node:crypto';
import { criarApp } from '../src/app';
import { cifrar, paraBytea } from '../src/cripto';
import { contextoToken } from '../src/telegram/rotas';
import { hashSegredo } from '../src/telegram/segredo';
import { BancoFalso } from './bancoFalso';
import { telegramFalso, type Resposta } from './telegramFalso';

export const A = { user: '0a000000-0000-4000-a000-000000000001', conta: 'aaaaaaaa-0000-4000-a000-000000000001', jwt: 'jwt-da-a' };
export const B = { user: '0b000000-0000-4000-a000-000000000002', conta: 'bbbbbbbb-0000-4000-a000-000000000002', jwt: 'jwt-da-b' };
export const DESTINO_A = 'da000000-0000-4000-a000-000000000001';
export const DESTINO_B = 'db000000-0000-4000-a000-000000000002';
export const TOKEN_A = '1111111:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA_a';
export const TOKEN_B = '2222222:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB_b';
export const SEGREDO_A = 'segredo-webhook-da-conta-a';
export const SEGREDO_B = 'segredo-webhook-da-conta-b';

export function cenario(respostas: Record<string, Resposta | Resposta[]> = {}, opcoes: { agora?: () => number } = {}) {
  const chave = randomBytes(32);
  const banco = new BancoFalso();
  const tg = telegramFalso(respostas);

  banco.linhas('account_members').push(
    { account_id: A.conta, user_id: A.user, role: 'owner' },
    { account_id: B.conta, user_id: B.user, role: 'owner' },
  );
  for (const [conta, token, segredo, bot] of [
    [A.conta, TOKEN_A, SEGREDO_A, 'bot_da_a'],
    [B.conta, TOKEN_B, SEGREDO_B, 'bot_da_b'],
  ] as const) {
    const c = cifrar(token, chave, contextoToken(conta));
    banco.linhas('channel_telegram').push({
      account_id: conta,
      bot_username: bot,
      token_ciphertext: paraBytea(c.ciphertext),
      token_iv: paraBytea(c.iv),
      token_tag: paraBytea(c.tag),
      webhook_secret: hashSegredo(segredo),
      status: 'conectado',
    });
  }
  banco.linhas('destinations').push(
    { id: DESTINO_A, account_id: A.conta, channel: 'telegram', external_id: '-100111', name: 'Grupo da A', active: true, is_admin: true },
    { id: DESTINO_B, account_id: B.conta, channel: 'telegram', external_id: '-100222', name: 'Grupo da B', active: true, is_admin: true },
  );

  const usuarios: Record<string, string> = { [A.jwt]: A.user, [B.jwt]: B.user };
  const app = criarApp({
    db: banco,
    validarToken: async (jwt) => usuarios[jwt] ?? null,
    chamarTelegram: tg.chamar,
    chave,
    urlPublica: 'https://api.exemplo.invalid',
    versao: 'teste',
    agora: opcoes.agora,
  });

  /** Requisição autenticada como `quem` (A ou B). */
  const pedir = (quem: { jwt: string } | null, metodo: string, caminho: string, corpo?: unknown, headers: Record<string, string> = {}) =>
    app.request(caminho, {
      method: metodo,
      headers: {
        ...(quem ? { authorization: `Bearer ${quem.jwt}` } : {}),
        ...(corpo !== undefined ? { 'content-type': 'application/json' } : {}),
        ...headers,
      },
      body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
    });

  const canal = (conta: string) => banco.linhas('channel_telegram').find((l) => l.account_id === conta)!;
  const destino = (id: string) => banco.linhas('destinations').find((l) => l.id === id)!;

  return { app, banco, tg, chave, pedir, canal, destino };
}
