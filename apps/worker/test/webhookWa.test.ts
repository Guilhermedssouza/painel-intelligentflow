import { describe, expect, it } from 'vitest';
import { cifrar, paraBytea } from '../src/cripto';
import { contextoSegredoWa } from '../src/whatsapp/webhook';
import { A, B, INSTANCIA_A, INSTANCIA_B, cenario } from './cenario';
import { QR_PNG } from './evolutionFalsa';

const SEGREDO_WA_A = 'segredo-wa-da-conta-a-0123456789abcdef';
const SEGREDO_WA_B = 'segredo-wa-da-conta-b-0123456789abcdef';

function comSegredos() {
  const c = cenario();
  // Linha da B como o worker criaria; segredos cifrados com o contexto de cada conta.
  c.banco.linhas('channel_whatsapp').push({ account_id: B.conta, instance_name: INSTANCIA_B, status: 'desconectado' });
  for (const [conta, segredo] of [
    [A.conta, SEGREDO_WA_A],
    [B.conta, SEGREDO_WA_B],
  ] as const) {
    const x = cifrar(segredo, c.chave, contextoSegredoWa(conta));
    Object.assign(c.canalWa(conta)!, {
      webhook_secret_ciphertext: paraBytea(x.ciphertext),
      webhook_secret_iv: paraBytea(x.iv),
      webhook_secret_tag: paraBytea(x.tag),
    });
  }
  const enviar = (conta: string, corpo: unknown, segredo?: string) =>
    c.app.request(`/wa/webhook/${conta}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(segredo !== undefined ? { 'x-if-webhook-secret': segredo } : {}) },
      body: JSON.stringify(corpo),
    });
  return { ...c, enviar };
}

const aberto = (instance: string) => ({
  event: 'connection.update',
  instance,
  data: { instance, wuid: '5511987654321@s.whatsapp.net', profileName: 'Ofertas BR', profilePictureUrl: 'https://pps.whatsapp.net/f.jpg', state: 'open', statusReason: 200 },
});

describe('POST /wa/webhook/:accountId — autenticação', () => {
  it('sem o header → 401 e não grava', async () => {
    const { enviar, canalWa } = comSegredos();
    const r = await enviar(A.conta, aberto(INSTANCIA_A));
    expect(r.status).toBe(401);
    expect(canalWa(A.conta)!.status).toBe('desconectado');
  });

  it('segredo errado → 401', async () => {
    const { enviar, canalWa } = comSegredos();
    expect((await enviar(A.conta, aberto(INSTANCIA_A), 'segredo-errado')).status).toBe(401);
    expect(canalWa(A.conta)!.status).toBe('desconectado');
  });

  it('segredo da conta B na URL da conta A → 401', async () => {
    const { enviar, canalWa } = comSegredos();
    expect((await enviar(A.conta, aberto(INSTANCIA_A), SEGREDO_WA_B)).status).toBe(401);
    expect(canalWa(A.conta)!.status).toBe('desconectado');
  });

  it('conta inexistente ou id inválido → 401 (mesma resposta)', async () => {
    const { enviar } = comSegredos();
    expect((await enviar('cccccccc-0000-4000-a000-000000000003', aberto(INSTANCIA_A), SEGREDO_WA_A)).status).toBe(401);
    expect((await enviar('nao-e-uuid', aberto(INSTANCIA_A), SEGREDO_WA_A)).status).toBe(401);
  });

  it('conta sem segredo gravado (nunca conectou) → 401', async () => {
    const { enviar, canalWa } = comSegredos();
    delete canalWa(A.conta)!.webhook_secret_ciphertext;
    expect((await enviar(A.conta, aberto(INSTANCIA_A), SEGREDO_WA_A)).status).toBe(401);
  });

  it('segredo copiado da linha de B para a de A não decifra → 401', async () => {
    const { enviar, canalWa } = comSegredos();
    const b = canalWa(B.conta)!;
    Object.assign(canalWa(A.conta)!, {
      webhook_secret_ciphertext: b.webhook_secret_ciphertext,
      webhook_secret_iv: b.webhook_secret_iv,
      webhook_secret_tag: b.webhook_secret_tag,
    });
    expect((await enviar(A.conta, aberto(INSTANCIA_A), SEGREDO_WA_B)).status).toBe(401);
  });

  it('segredo certo mas evento da instância de outra conta → 403 e não grava', async () => {
    const { enviar, canalWa } = comSegredos();
    const r = await enviar(A.conta, aberto(INSTANCIA_B), SEGREDO_WA_A);
    expect(r.status).toBe(403);
    expect(canalWa(A.conta)!.status).toBe('desconectado');
    expect(canalWa(B.conta)!.status).toBe('desconectado');
  });
});

describe('POST /wa/webhook/:accountId — eventos', () => {
  it('connection.update open → CONECTADO com número, nome e foto', async () => {
    const { enviar, canalWa } = comSegredos();
    expect((await enviar(A.conta, aberto(INSTANCIA_A), SEGREDO_WA_A)).status).toBe(200);
    expect(canalWa(A.conta)).toMatchObject({
      status: 'conectado',
      phone: '5511987654321',
      profile_name: 'Ofertas BR',
      profile_picture_url: 'https://pps.whatsapp.net/f.jpg',
    });
    expect(canalWa(B.conta)!.status).toBe('desconectado');
  });

  it('connecting → CONECTANDO; close → DESCONECTADO (número fica)', async () => {
    const { enviar, canalWa } = comSegredos();
    await enviar(A.conta, aberto(INSTANCIA_A), SEGREDO_WA_A);
    await enviar(A.conta, { event: 'connection.update', instance: INSTANCIA_A, data: { instance: INSTANCIA_A, state: 'connecting' } }, SEGREDO_WA_A);
    expect(canalWa(A.conta)!.status).toBe('conectando');
    await enviar(A.conta, { event: 'connection.update', instance: INSTANCIA_A, data: { instance: INSTANCIA_A, state: 'close', statusReason: 401 } }, SEGREDO_WA_A);
    expect(canalWa(A.conta)!.status).toBe('desconectado');
    expect(canalWa(A.conta)!.phone).toBe('5511987654321');
  });

  it('qrcode.updated → QR aparece no /wa/estado da conta A e não no da B', async () => {
    const { enviar, evo, pedir } = comSegredos();
    evo.criar(INSTANCIA_A, 'connecting');
    evo.criar(INSTANCIA_B, 'connecting');
    const qr = { event: 'qrcode.updated', instance: INSTANCIA_A, data: { qrcode: { instance: INSTANCIA_A, pairingCode: null, code: '2@x', base64: QR_PNG } } };
    expect((await enviar(A.conta, qr, SEGREDO_WA_A)).status).toBe(200);
    const a = (await (await pedir(A, 'POST', '/wa/estado')).json()) as any;
    expect(a.status).toBe('conectando');
    expect(a.qr).toEqual({ base64: QR_PNG, codigo: null });
    // B não recebe o QR guardado da A: o worker busca o QR da instância DELA na Evolution.
    evo.chamadas.length = 0;
    const b = (await (await pedir(B, 'POST', '/wa/estado')).json()) as any;
    expect(b.instancia).toBe(INSTANCIA_B);
    expect(evo.nomesUsados().every((n) => n === INSTANCIA_B)).toBe(true);
    expect(evo.chamadas.some((c) => c.caminho === `/instance/connect/${INSTANCIA_B}`)).toBe(true);
  });

  it('evento não usado (messages.upsert) → 200 sem mudar nada', async () => {
    const { enviar, canalWa } = comSegredos();
    const r = await enviar(A.conta, { event: 'messages.upsert', instance: INSTANCIA_A, data: {} }, SEGREDO_WA_A);
    expect(r.status).toBe(200);
    expect(canalWa(A.conta)!.status).toBe('desconectado');
  });
});

describe('POST /wa/webhook/:accountId — loop de reconexão', () => {
  it('"connecting" repetido não grava no banco a cada evento', async () => {
    const { enviar, banco } = comSegredos();
    const connecting = { event: 'connection.update', instance: INSTANCIA_A, data: { instance: INSTANCIA_A, state: 'connecting', statusReason: 200 } };
    for (let i = 0; i < 20; i++) expect((await enviar(A.conta, connecting, SEGREDO_WA_A)).status).toBe(200);
    const escritas = banco.consultas.filter((q) => q.tabela === 'channel_whatsapp' && q.op === 'update');
    expect(escritas).toHaveLength(1);
  });
});
