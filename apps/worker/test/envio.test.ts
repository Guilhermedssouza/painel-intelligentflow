import { describe, expect, it } from 'vitest';
import { ErroTelegram } from '../src/telegram/api';
import { enviarParaDestino } from '../src/telegram/envio';
import { A, B, DESTINO_A, DESTINO_B, TOKEN_A, cenario } from './cenario';

const migrou = (novo: number) => new ErroTelegram(400, 'Bad Request: group chat was upgraded to a supergroup chat', { migrate_to_chat_id: novo });

function preparar(respostas: Parameters<typeof cenario>[0]) {
  const c = cenario(respostas);
  const deps = { db: c.banco, chamar: c.tg.chamar, contaId: A.conta, token: TOKEN_A };
  const destinoA = () => c.destino(DESTINO_A) as { id: string; external_id: string; name: string; active: boolean };
  return { ...c, deps, destinoA };
}

describe('envio Telegram', () => {
  it('grupo migrado para supergrupo: atualiza o chat_id e reenvia', async () => {
    const { deps, destinoA, tg } = preparar({ sendMessage: [migrou(-100999888), { message_id: 7 }] });
    const r = await enviarParaDestino(deps, destinoA(), { texto: 'oi' });
    expect(r).toEqual({ ok: true, messageId: 7, chatId: '-100999888' });
    expect(tg.chamadas.map((c) => c.params.chat_id)).toEqual(['-100111', '-100999888']);
    expect(destinoA().external_id).toBe('-100999888');
  });

  it('migração não mexe em destino de outra conta', async () => {
    const { deps, destinoA, destino } = preparar({ sendMessage: [migrou(-100999888), { message_id: 7 }] });
    await enviarParaDestino(deps, destinoA(), { texto: 'oi' });
    expect(destino(DESTINO_B).external_id).toBe('-100222');
  });

  it('supergrupo já cadastrado na conta: desativa o antigo, envia no novo e avisa', async () => {
    const { deps, destinoA, banco } = preparar({ sendMessage: [migrou(-100555), { message_id: 8 }] });
    banco.linhas('destinations').push({ id: 'dc000000-0000-4000-a000-000000000003', account_id: A.conta, channel: 'telegram', external_id: '-100555', active: true });
    const r = await enviarParaDestino(deps, destinoA(), { texto: 'oi' });
    expect(r.ok).toBe(true);
    expect(destinoA()).toMatchObject({ external_id: '-100111', active: false });
    expect(banco.linhas('alerts')).toHaveLength(1);
  });

  it('migra no máximo uma vez por envio', async () => {
    const { deps, destinoA } = preparar({ sendMessage: [migrou(-1001), migrou(-1002)] });
    const r = await enviarParaDestino(deps, destinoA(), { texto: 'oi' });
    expect(r.ok).toBe(false);
  });

  it('403 (bot removido): desativa o destino e cria aviso crítico', async () => {
    const { deps, destinoA, banco } = preparar({ sendMessage: new ErroTelegram(403, 'Forbidden: bot was kicked from the supergroup chat') });
    const r = await enviarParaDestino(deps, destinoA(), { texto: 'oi' });
    expect(r).toMatchObject({ ok: false, codigo: 403, destinoDesativado: true });
    expect(destinoA().active).toBe(false);
    const alertas = banco.linhas('alerts');
    expect(alertas).toHaveLength(1);
    expect(alertas[0]).toMatchObject({ account_id: A.conta, level: 'critico' });
  });

  it('403 repetido não duplica o aviso aberto', async () => {
    const { deps, destinoA, banco } = preparar({ sendMessage: new ErroTelegram(403, 'Forbidden') });
    banco.unicas.alerts = [['account_id', 'code']];
    await enviarParaDestino(deps, destinoA(), { texto: 'oi' });
    await enviarParaDestino(deps, destinoA(), { texto: 'oi' });
    expect(banco.linhas('alerts')).toHaveLength(1);
  });

  it('outro erro: não desativa e devolve mensagem em português', async () => {
    const { deps, destinoA } = preparar({ sendMessage: new ErroTelegram(400, 'Bad Request: chat not found') });
    const r = await enviarParaDestino(deps, destinoA(), { texto: 'oi' });
    expect(r).toMatchObject({ ok: false, destinoDesativado: false });
    if (!r.ok) expect(r.erro).toMatch(/não achou/);
    expect(destinoA().active).toBe(true);
  });

  it('com foto: legenda até 1024 vai junto; acima, foto e texto separados', async () => {
    const curta = preparar({ sendPhoto: { message_id: 1 } });
    await enviarParaDestino(curta.deps, curta.destinoA(), { texto: 'oi', fotoUrl: 'https://x/y.jpg' });
    expect(curta.tg.chamadas.map((c) => c.metodo)).toEqual(['sendPhoto']);
    expect(curta.tg.chamadas[0]!.params).toMatchObject({ caption: 'oi', parse_mode: 'HTML' });

    const longa = preparar({ sendPhoto: { message_id: 1 }, sendMessage: { message_id: 2 } });
    await enviarParaDestino(longa.deps, longa.destinoA(), { texto: 'x'.repeat(1100), fotoUrl: 'https://x/y.jpg', excedeLegenda: true });
    expect(longa.tg.chamadas.map((c) => c.metodo)).toEqual(['sendPhoto', 'sendMessage']);
    expect(longa.tg.chamadas[0]!.params.caption).toBeUndefined();
  });

  it('B não é afetada por envio da A', async () => {
    const { deps, destinoA, destino } = preparar({ sendMessage: new ErroTelegram(403, 'Forbidden') });
    await enviarParaDestino(deps, destinoA(), { texto: 'oi' });
    expect(destino(DESTINO_B).active).toBe(true);
    expect(B.conta).not.toBe(A.conta);
  });
});
