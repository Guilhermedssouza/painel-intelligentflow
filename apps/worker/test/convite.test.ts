// Convite Automático: salvar, enviar agora, envio na hora marcada (uma vez por hora), link de convite, admin, isolamento.

import { describe, expect, it } from 'vitest';
import { reivindicarVaga } from '../src/convite/servico';
import { A, B, GRUPO_WA_A, GRUPO_WA_B, INSTANCIA_A, JID_A, cenario } from './cenario';

// 15:05 UTC = 12:05 em Brasília
const AGORA = Date.parse('2026-10-26T15:05:00Z');
const LINK_A = 'https://chat.whatsapp.com/AbCdEfGhIjKlMnOpQrStUv';
const GRUPO_WA_A2 = 'dc000000-0000-4000-a000-000000000003';
const JID_A2 = '120363000000000003@g.us';

function montar(opcoes: { linksConvite?: Record<string, string>; conectado?: boolean } = {}) {
  let t = AGORA;
  const c = cenario({}, { agora: () => t, gruposWa: true, evolution: { linksConvite: opcoes.linksConvite ?? { [JID_A]: LINK_A } } });
  if (opcoes.conectado !== false) {
    c.canalWa(A.conta)!.status = 'conectado';
    c.evo.criar(INSTANCIA_A, 'open');
  }
  return { ...c, avancar: (ms: number) => void (t += ms) };
}

const salvar = (pedir: ReturnType<typeof cenario>['pedir'], quem = A, extra: Record<string, unknown> = {}) =>
  pedir(quem, 'POST', '/convite', { active: true, destination_ids: [GRUPO_WA_A], message: '🔥 Entra: {link}', hours: [12], ...extra });

const envios = (evo: ReturnType<typeof cenario>['evo']) => evo.chamadas.filter((c) => c.caminho.startsWith('/message/'));

describe('salvar', () => {
  it('grava a configuração da conta (escrita só pelo worker)', async () => {
    const { pedir, banco } = montar();
    const r = await salvar(pedir);
    expect(r.status).toBe(200);
    expect(banco.linhas('invite_settings')).toEqual([
      expect.objectContaining({ account_id: A.conta, active: true, destination_ids: [GRUPO_WA_A], message: '🔥 Entra: {link}', hours: [12], interval_seconds: 30 }),
    ]);
  });

  it('sem {link} → 400; grupo de outra conta → 400; nada gravado', async () => {
    const { pedir, banco } = montar();
    expect((await salvar(pedir, A, { message: 'sem tag' })).status).toBe(400);
    expect((await salvar(pedir, A, { destination_ids: [GRUPO_WA_B] })).status).toBe(400);
    expect(banco.linhas('invite_settings')).toHaveLength(0);
  });

  it('salvar de novo atualiza a mesma linha', async () => {
    const { pedir, banco } = montar();
    await salvar(pedir);
    await salvar(pedir, A, { hours: [12, 19] });
    expect(banco.linhas('invite_settings')).toHaveLength(1);
    expect(banco.linhas('invite_settings')[0]!.hours).toEqual([12, 19]);
  });
});

describe('enviar agora', () => {
  it('pega o link oficial do grupo e manda o texto com {link} trocado e prévia', async () => {
    const { pedir, evo, banco, aguardarEnvios } = montar();
    await salvar(pedir);
    expect((await pedir(A, 'POST', '/convite/enviar-agora')).status).toBe(200);
    await aguardarEnvios();
    const pedidoLink = evo.chamadas.find((c) => c.caminho.startsWith('/group/inviteCode/'))!;
    expect(pedidoLink.caminho).toBe(`/group/inviteCode/${INSTANCIA_A}`);
    expect(pedidoLink.query).toEqual({ groupJid: JID_A });
    expect(envios(evo)).toEqual([expect.objectContaining({ caminho: `/message/sendText/${INSTANCIA_A}`, corpo: { number: JID_A, text: `🔥 Entra: ${LINK_A}`, linkPreview: true } })]);
    expect(banco.linhas('invite_settings')[0]!.last_results).toEqual([expect.objectContaining({ destination_id: GRUPO_WA_A, ok: true })]);
  });

  it('com imagem: manda a imagem com o convite na legenda', async () => {
    const { pedir, evo, aguardarEnvios } = montar();
    await salvar(pedir, A, { image_url: 'https://exemplo.invalid/arte.png' });
    await pedir(A, 'POST', '/convite/enviar-agora');
    await aguardarEnvios();
    expect(envios(evo)).toEqual([
      expect.objectContaining({ caminho: `/message/sendMedia/${INSTANCIA_A}`, corpo: expect.objectContaining({ number: JID_A, media: 'https://exemplo.invalid/arte.png', caption: `🔥 Entra: ${LINK_A}` }) }),
    ]);
  });

  it('número não é admin (Evolution recusa o link): não envia nada e grava o motivo', async () => {
    const { pedir, evo, banco, aguardarEnvios } = montar({ linksConvite: {} });
    await salvar(pedir);
    await pedir(A, 'POST', '/convite/enviar-agora');
    await aguardarEnvios();
    expect(envios(evo)).toHaveLength(0);
    expect(banco.linhas('invite_settings')[0]!.last_results).toEqual([expect.objectContaining({ ok: false, erro: expect.stringMatching(/admin/) })]);
  });

  it('link que não é o oficial do WhatsApp: não envia', async () => {
    const { pedir, evo, aguardarEnvios } = montar({ linksConvite: { [JID_A]: 'https://golpe.example/AbCdEfGhIjKlMnOpQrStUv' } });
    await salvar(pedir);
    await pedir(A, 'POST', '/convite/enviar-agora');
    await aguardarEnvios();
    expect(envios(evo)).toHaveLength(0);
  });

  it('WhatsApp desconectado: não chama a Evolution e grava o motivo', async () => {
    const { pedir, evo, banco, aguardarEnvios } = montar({ conectado: false });
    await salvar(pedir);
    await pedir(A, 'POST', '/convite/enviar-agora');
    await aguardarEnvios();
    expect(evo.chamadas.filter((c) => c.caminho.startsWith('/group/') || c.caminho.startsWith('/message/'))).toHaveLength(0);
    expect(JSON.stringify(banco.linhas('invite_settings')[0]!.last_results)).toMatch(/desconectado/);
  });

  it('dois grupos: espera o intervalo entre eles (não antes do primeiro)', async () => {
    const { pedir, banco, evo, esperas, aguardarEnvios } = montar({ linksConvite: { [JID_A]: LINK_A, [JID_A2]: 'https://chat.whatsapp.com/ZzZzZzZzZzZzZzZzZzZzZz' } });
    banco.linhas('destinations').push({ id: GRUPO_WA_A2, account_id: A.conta, channel: 'whatsapp', external_id: JID_A2, name: 'Outro da A', active: true });
    await salvar(pedir, A, { destination_ids: [GRUPO_WA_A, GRUPO_WA_A2], interval_seconds: 45 });
    await pedir(A, 'POST', '/convite/enviar-agora');
    await aguardarEnvios();
    expect(envios(evo)).toHaveLength(2);
    expect(esperas).toEqual([45_000]);
  });

  it('limite: 1 "enviar agora" por minuto por conta; sem configuração salva → 400', async () => {
    const { pedir } = montar();
    expect((await pedir(A, 'POST', '/convite/enviar-agora')).status).toBe(400);
    await salvar(pedir);
    expect((await pedir(A, 'POST', '/convite/enviar-agora')).status).toBe(200);
    expect((await pedir(A, 'POST', '/convite/enviar-agora')).status).toBe(429);
  });
});

describe('na hora marcada (tick)', () => {
  it('envia uma vez na hora marcada; ticks seguintes na mesma hora não reenviam; hora não marcada não envia', async () => {
    const { pedir, evo, automacoes, avancar, aguardarEnvios } = montar();
    await salvar(pedir); // hora 12 em Brasília; agora são 12:05
    await automacoes.tick();
    await automacoes.tick();
    avancar(10 * 60_000);
    await automacoes.tick();
    await aguardarEnvios();
    expect(envios(evo)).toHaveLength(1);

    avancar(60 * 60_000); // 13:15: não marcada
    await automacoes.tick();
    await aguardarEnvios();
    expect(envios(evo)).toHaveLength(1);

    avancar(23 * 60 * 60_000); // dia seguinte, 12:15: marcada de novo
    await automacoes.tick();
    await aguardarEnvios();
    expect(envios(evo)).toHaveLength(2);
  });

  it('desligado não envia', async () => {
    const { pedir, evo, automacoes, aguardarEnvios } = montar();
    await salvar(pedir, A, { active: false });
    await automacoes.tick();
    await aguardarEnvios();
    expect(envios(evo)).toHaveLength(0);
  });

  it('reivindicar a vaga: só o primeiro leva; outra conta nunca leva a da A', async () => {
    const { pedir, banco } = montar();
    await salvar(pedir);
    banco.linhas('invite_settings')[0]!.last_slot = '';
    expect(await reivindicarVaga(banco, B.conta, '2026-10-26T12')).toBe(false);
    expect(await reivindicarVaga(banco, A.conta, '2026-10-26T12')).toBe(true);
    expect(await reivindicarVaga(banco, A.conta, '2026-10-26T12')).toBe(false);
  });
});

describe('isolamento', () => {
  it('B salva e envia só para os grupos dela; nunca usa a instância nem o grupo da A', async () => {
    const { pedir, evo, canalWa, banco, aguardarEnvios } = montar({ linksConvite: { [JID_A]: LINK_A } });
    banco.linhas('channel_whatsapp').push({ account_id: B.conta, instance_name: 'if-bbbbbbbb', status: 'conectado' });
    evo.criar('if-bbbbbbbb', 'open');
    void canalWa;
    expect((await pedir(B, 'POST', '/convite', { active: true, destination_ids: [GRUPO_WA_A], message: '{link}', hours: [12] })).status).toBe(400);
    await pedir(B, 'POST', '/convite', { active: true, destination_ids: [GRUPO_WA_B], message: '{link}', hours: [12] });
    await pedir(B, 'POST', '/convite/enviar-agora');
    await aguardarEnvios();
    expect(evo.chamadas.some((c) => c.caminho.includes(INSTANCIA_A))).toBe(false);
    expect(banco.linhas('invite_settings').every((l) => l.account_id === B.conta)).toBe(true);
  });
});
