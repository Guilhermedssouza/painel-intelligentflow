// Transmissão: enviar agora, agendar (tick), cancelar, excluir, isolamento entre contas e recuperação no boot.

import { describe, expect, it } from 'vitest';
import { ErroTelegram } from '../src/telegram/api';
import { recuperarTransmissoes, reivindicar } from '../src/transmissao/servico';
import { A, B, DESTINO_A, DESTINO_B, GRUPO_WA_A, GRUPO_WA_B, INSTANCIA_A, JID_A, TOKEN_A, cenario } from './cenario';

const AGORA = Date.parse('2026-10-26T12:00:00Z');
const DESTINO_A2 = 'da000000-0000-4000-a000-000000000002';

function montar(respostas: Parameters<typeof cenario>[0] = {}) {
  let t = AGORA;
  const c = cenario(respostas, { agora: () => t });
  return { ...c, avancar: (ms: number) => void (t += ms) };
}

const json = async (r: Response) => (await r.json()) as { ok: boolean; erro?: string; transmissao?: { id: string; status: string } };
const envios = (tg: { chamadas: { metodo: string; params: Record<string, unknown> }[] }) => tg.chamadas.filter((x) => x.metodo === 'sendMessage');

describe('enviar agora', () => {
  it('envia para todos os destinos do Telegram ativos da conta, com o texto escapado, e fecha como concluída', async () => {
    const { pedir, tg, banco, aguardarEnvios } = montar();
    const r = await pedir(A, 'POST', '/transmissoes', { text: 'Cupom <RELAMPAGO> & frete grátis' });
    expect(r.status).toBe(200);
    const corpo = await json(r);
    expect(corpo.transmissao?.status).toBe('enviando');
    await aguardarEnvios();

    expect(envios(tg)).toEqual([
      expect.objectContaining({ params: { chat_id: '-100111', text: 'Cupom &lt;RELAMPAGO&gt; &amp; frete grátis', parse_mode: 'HTML' } }),
    ]);
    expect(tg.chamadas.every((x) => x.metodo !== 'sendMessage' || (x as { token: string }).token === TOKEN_A)).toBe(true);
    const linha = banco.linhas('broadcasts').find((l) => l.id === corpo.transmissao!.id)!;
    expect(linha).toMatchObject({ account_id: A.conta, status: 'concluida' });
    expect(linha.results).toEqual([expect.objectContaining({ destination_id: DESTINO_A, nome: 'Grupo da A', ok: true })]);
    expect(linha.sent_at).toBe(new Date(AGORA).toISOString());
  });

  it('espera o intervalo entre um destino e o próximo (não antes do primeiro)', async () => {
    const { pedir, tg, banco, esperas, aguardarEnvios } = montar();
    banco.linhas('destinations').push({ id: DESTINO_A2, account_id: A.conta, channel: 'telegram', external_id: '-100333', name: 'Canal 2 da A', active: true });
    await pedir(A, 'POST', '/transmissoes', { text: 'oi', interval_seconds: 30 });
    await aguardarEnvios();
    expect(envios(tg).map((x) => x.params.chat_id).sort()).toEqual(['-100111', '-100333']);
    expect(esperas).toEqual([30_000]);
  });

  it('só os destinos escolhidos', async () => {
    const { pedir, tg, banco, aguardarEnvios } = montar();
    banco.linhas('destinations').push({ id: DESTINO_A2, account_id: A.conta, channel: 'telegram', external_id: '-100333', name: 'Canal 2 da A', active: true });
    await pedir(A, 'POST', '/transmissoes', { text: 'oi', destination_ids: [DESTINO_A2] });
    await aguardarEnvios();
    expect(envios(tg).map((x) => x.params.chat_id)).toEqual(['-100333']);
  });

  it('erro do Telegram num destino: resultado com o erro e status falhou (nenhum recebeu)', async () => {
    const { pedir, banco, aguardarEnvios } = montar({ sendMessage: new ErroTelegram(400, 'Bad Request: chat not found') });
    const { transmissao } = await json(await pedir(A, 'POST', '/transmissoes', { text: 'oi' }));
    await aguardarEnvios();
    const linha = banco.linhas('broadcasts').find((l) => l.id === transmissao!.id)!;
    expect(linha.status).toBe('falhou');
    expect(linha.results).toEqual([expect.objectContaining({ ok: false, erro: expect.stringMatching(/não achou esse grupo/) })]);
  });

  it('bot desconectado: falha com mensagem clara e não chama o Telegram', async () => {
    const { pedir, tg, banco, canal, aguardarEnvios } = montar();
    canal(A.conta).token_ciphertext = null;
    const { transmissao } = await json(await pedir(A, 'POST', '/transmissoes', { text: 'oi' }));
    await aguardarEnvios();
    expect(envios(tg)).toHaveLength(0);
    const linha = banco.linhas('broadcasts').find((l) => l.id === transmissao!.id)!;
    expect(linha.status).toBe('falhou');
    expect(JSON.stringify(linha.results)).toMatch(/não está conectado/);
  });
});

describe('validação e isolamento entre contas', () => {
  it('texto vazio → 400 e nada é gravado', async () => {
    const { pedir, banco } = montar();
    const r = await pedir(A, 'POST', '/transmissoes', { text: '  ' });
    expect(r.status).toBe(400);
    expect(banco.linhas('broadcasts')).toHaveLength(0);
  });

  it('a conta B não consegue mandar para o destino da A', async () => {
    const { pedir, tg, banco } = montar();
    const r = await pedir(B, 'POST', '/transmissoes', { text: 'oi', destination_ids: [DESTINO_A] });
    expect(r.status).toBe(400);
    expect(banco.linhas('broadcasts')).toHaveLength(0);
    expect(envios(tg)).toHaveLength(0);
  });

  it('destino inativo não recebe (nem quando a lista é "todos")', async () => {
    const { pedir, tg, destino, aguardarEnvios } = montar();
    destino(DESTINO_A).active = false;
    const r = await pedir(A, 'POST', '/transmissoes', { text: 'oi' });
    expect(r.status).toBe(400); // nenhum destino ativo na conta
    await aguardarEnvios();
    expect(envios(tg)).toHaveLength(0);
  });

  it('sem login → 401', async () => {
    const { pedir } = montar();
    expect((await pedir(null, 'POST', '/transmissoes', { text: 'oi' })).status).toBe(401);
  });
});

describe('agendada', () => {
  const daqui = (ms: number) => new Date(AGORA + ms).toISOString();

  it('fica agendada, não envia antes da hora, envia uma vez só no tick depois da hora', async () => {
    const { pedir, tg, banco, automacoes, avancar, aguardarEnvios } = montar();
    const { transmissao } = await json(await pedir(A, 'POST', '/transmissoes', { text: 'Agendada', scheduled_at: daqui(10 * 60_000) }));
    expect(transmissao?.status).toBe('agendada');

    await automacoes.tick();
    await aguardarEnvios();
    expect(envios(tg)).toHaveLength(0);

    avancar(10 * 60_000);
    await automacoes.tick();
    await automacoes.tick(); // segundo tick no mesmo minuto não reenvia
    await aguardarEnvios();
    expect(envios(tg)).toHaveLength(1);
    expect(banco.linhas('broadcasts').find((l) => l.id === transmissao!.id)!.status).toBe('concluida');
  });

  it('cancelar a agendada: não envia; cancelar de novo (ou a de outra conta) → 409', async () => {
    const { pedir, tg, banco, automacoes, avancar, aguardarEnvios } = montar();
    const { transmissao } = await json(await pedir(A, 'POST', '/transmissoes', { text: 'x', scheduled_at: daqui(5 * 60_000) }));
    expect((await pedir(B, 'POST', `/transmissoes/${transmissao!.id}/cancelar`)).status).toBe(409);
    expect((await pedir(A, 'POST', `/transmissoes/${transmissao!.id}/cancelar`)).status).toBe(200);
    expect((await pedir(A, 'POST', `/transmissoes/${transmissao!.id}/cancelar`)).status).toBe(409);
    avancar(10 * 60_000);
    await automacoes.tick();
    await aguardarEnvios();
    expect(envios(tg)).toHaveLength(0);
    expect(banco.linhas('broadcasts')[0]!.status).toBe('cancelada');
  });
});

describe('excluir', () => {
  it('a dona exclui; a outra conta não; id inválido → 404', async () => {
    const { pedir, banco, aguardarEnvios } = montar();
    const { transmissao } = await json(await pedir(A, 'POST', '/transmissoes', { text: 'oi' }));
    await aguardarEnvios();
    expect((await pedir(B, 'DELETE', `/transmissoes/${transmissao!.id}`)).status).toBe(409);
    expect(banco.linhas('broadcasts')).toHaveLength(1);
    expect((await pedir(A, 'DELETE', `/transmissoes/${transmissao!.id}`)).status).toBe(200);
    expect(banco.linhas('broadcasts')).toHaveLength(0);
    expect((await pedir(A, 'DELETE', '/transmissoes/abc')).status).toBe(404);
  });

  it('não exclui enquanto está enviando', async () => {
    const { pedir, banco } = montar();
    banco.linhas('broadcasts').push({ id: 'ab000000-0000-4000-a000-000000000001', account_id: A.conta, text: 'x', destination_ids: [], interval_seconds: 20, status: 'enviando', results: [] });
    expect((await pedir(A, 'DELETE', '/transmissoes/ab000000-0000-4000-a000-000000000001')).status).toBe(409);
  });
});

describe('recuperação no boot', () => {
  it('enviando com algum destino ok → concluída; sem nenhum → falhou', async () => {
    const { banco } = montar();
    banco.linhas('broadcasts').push(
      { id: 'ab000000-0000-4000-a000-000000000002', account_id: A.conta, status: 'enviando', results: [{ destination_id: DESTINO_A, nome: 'x', ok: true, em: 'x' }] },
      { id: 'ab000000-0000-4000-a000-000000000003', account_id: B.conta, status: 'enviando', results: [] },
      { id: 'ab000000-0000-4000-a000-000000000004', account_id: B.conta, status: 'agendada', results: [], destination_ids: [DESTINO_B] },
    );
    expect(await recuperarTransmissoes(banco, AGORA)).toBe(2);
    expect(banco.linhas('broadcasts').map((l) => l.status)).toEqual(['concluida', 'falhou', 'agendada']);
  });
});

describe('reivindicar (dois ticks ao mesmo tempo)', () => {
  it('só o primeiro leva; o segundo recebe null; outra conta nunca leva', async () => {
    const { banco } = montar();
    const id = 'ab000000-0000-4000-a000-000000000005';
    banco.linhas('broadcasts').push({ id, account_id: A.conta, text: 'x', destination_ids: [], interval_seconds: 20, status: 'agendada', results: [] });
    expect(await reivindicar(banco, B.conta, id, 'agendada')).toBeNull();
    expect(await reivindicar(banco, A.conta, id, 'agendada')).toMatchObject({ id, status: 'enviando' });
    expect(await reivindicar(banco, A.conta, id, 'agendada')).toBeNull();
  });
});

describe('WhatsApp', () => {
  function comWa(opcoes: { conectado?: boolean; falhas?: Record<string, number> } = {}) {
    let t = AGORA;
    const c = cenario({}, { agora: () => t, gruposWa: true, evolution: { falhas: opcoes.falhas } });
    if (opcoes.conectado !== false) {
      c.canalWa(A.conta)!.status = 'conectado';
      c.evo.criar(INSTANCIA_A, 'open');
    }
    const enviosWa = () => c.evo.chamadas.filter((x) => x.caminho.startsWith('/message/'));
    return { ...c, enviosWa };
  }

  it('"todos" inclui o grupo do WhatsApp: texto como digitado, com prévia, pela instância da conta; intervalo padrão 30 s', async () => {
    const { pedir, tg, enviosWa, banco, esperas, aguardarEnvios } = comWa();
    const { transmissao } = await json(await pedir(A, 'POST', '/transmissoes', { text: '*Cupom* <RELAMPAGO> & frete' }));
    await aguardarEnvios();
    expect(envios(tg)).toHaveLength(1);
    expect(enviosWa()).toEqual([
      expect.objectContaining({ caminho: `/message/sendText/${INSTANCIA_A}`, corpo: { number: JID_A, text: '*Cupom* <RELAMPAGO> & frete', linkPreview: true } }),
    ]);
    expect(esperas).toEqual([30_000]);
    const linha = banco.linhas('broadcasts').find((l) => l.id === transmissao!.id)!;
    expect(linha.status).toBe('concluida');
    expect(linha.results).toEqual([
      expect.objectContaining({ destination_id: DESTINO_A, ok: true }),
      expect.objectContaining({ destination_id: GRUPO_WA_A, ok: true }),
    ]);
  });

  it('WhatsApp desconectado: o Telegram sai, o grupo WA fica com o motivo, e a Evolution não é chamada', async () => {
    const { pedir, tg, enviosWa, banco, aguardarEnvios } = comWa({ conectado: false });
    const { transmissao } = await json(await pedir(A, 'POST', '/transmissoes', { text: 'oi' }));
    await aguardarEnvios();
    expect(envios(tg)).toHaveLength(1);
    expect(enviosWa()).toHaveLength(0);
    const linha = banco.linhas('broadcasts').find((l) => l.id === transmissao!.id)!;
    expect(linha.status).toBe('concluida');
    expect(linha.results).toEqual([
      expect.objectContaining({ destination_id: DESTINO_A, ok: true }),
      expect.objectContaining({ destination_id: GRUPO_WA_A, ok: false, erro: expect.stringMatching(/desconectado/) }),
    ]);
  });

  it('erro da Evolution vira resultado com o motivo; status falhou se nada saiu', async () => {
    const { pedir, banco, aguardarEnvios } = comWa({ falhas: { 'POST /message/sendText': 500 } });
    const { transmissao } = await json(await pedir(A, 'POST', '/transmissoes', { text: 'oi', destination_ids: [GRUPO_WA_A] }));
    await aguardarEnvios();
    const linha = banco.linhas('broadcasts').find((l) => l.id === transmissao!.id)!;
    expect(linha.status).toBe('falhou');
    expect(linha.results).toEqual([expect.objectContaining({ destination_id: GRUPO_WA_A, ok: false, erro: expect.any(String) })]);
  });

  it('intervalo abaixo de 30 s com grupo WA → 400; grupo WA de outra conta → 400; nada gravado', async () => {
    const { pedir, banco } = comWa();
    expect((await pedir(A, 'POST', '/transmissoes', { text: 'oi', destination_ids: [GRUPO_WA_A], interval_seconds: 10 })).status).toBe(400);
    expect((await pedir(A, 'POST', '/transmissoes', { text: 'oi', destination_ids: [GRUPO_WA_B] })).status).toBe(400);
    expect(banco.linhas('broadcasts')).toHaveLength(0);
  });

  it('só Telegram escolhido: não chama a Evolution e o mínimo continua 5 s', async () => {
    const { pedir, enviosWa, aguardarEnvios } = comWa();
    expect((await pedir(A, 'POST', '/transmissoes', { text: 'oi', destination_ids: [DESTINO_A], interval_seconds: 5 })).status).toBe(200);
    await aguardarEnvios();
    expect(enviosWa()).toHaveLength(0);
  });
});
