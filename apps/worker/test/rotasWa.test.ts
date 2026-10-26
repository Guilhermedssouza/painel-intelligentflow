import { describe, expect, it } from 'vitest';
import { decifrar, deBytea } from '../src/cripto';
import { extrairCodigoConvite, mensagemDeTesteWhatsApp, normalizarNumeroBr } from '../src/whatsapp/rotas';
import { contextoSegredoWa } from '../src/whatsapp/webhook';
import { A, B, DESTINO_A, GRUPO_WA_A, GRUPO_WA_B, INSTANCIA_A, INSTANCIA_B, JID_A, cenario } from './cenario';
import { CHAVE_EVOLUTION, QR_PNG } from './evolutionFalsa';

const json = async (r: Response) => (await r.json()) as any;
const CONVITE = 'AbCdEfGhIjKlMnOpQrStUv'; // 22 caracteres, como a Evolution exige
const CONVITE_2 = 'ZyXwVuTsRqPoNmLkJiHgFe';
const convites = {
  [CONVITE]: { id: '120363999999999991@g.us', subject: 'Promo Eletrônicos', size: 812 },
  [CONVITE_2]: { id: '120363999999999992@g.us', subject: 'Promo Casa', size: 95 },
};

describe('utilitários', () => {
  it('número do código de pareamento: DDI 55 obrigatório', () => {
    expect(normalizarNumeroBr('+55 (11) 98765-4321')).toBe('5511987654321');
    expect(normalizarNumeroBr('551133334444')).toBe('551133334444');
    expect(normalizarNumeroBr('11987654321')).toBeNull(); // sem DDI
    expect(normalizarNumeroBr('15551234567')).toBeNull(); // EUA
    expect(normalizarNumeroBr('5501987654321')).toBeNull(); // DDD inválido
    expect(normalizarNumeroBr(12345)).toBeNull();
  });

  it('código do convite a partir do link', () => {
    expect(extrairCodigoConvite(`https://chat.whatsapp.com/${CONVITE}`)).toBe(CONVITE);
    expect(extrairCodigoConvite(`chat.whatsapp.com/invite/${CONVITE}?mode=r_c`)).toBe(CONVITE);
    expect(extrairCodigoConvite(` ${CONVITE} `)).toBe(CONVITE);
    expect(extrairCodigoConvite('https://exemplo.invalid/AbCdEfGhIjKlMnOpQrStUv')).toBeNull();
    expect(extrairCodigoConvite('https://chat.whatsapp.com/curto')).toBeNull();
  });

  it('mensagem de teste usa a marcação do WhatsApp (sem HTML) e preço sem "R$ R$"', () => {
    const m = mensagemDeTesteWhatsApp();
    expect(m).toContain('*Mensagem de teste do IntelligentFlow*');
    expect(m).not.toMatch(/<\/?b>/);
    expect(m).toContain('R$ 149,90');
    expect(m).not.toContain('R$ R$');
  });
});

describe('POST /wa/conectar (QR)', () => {
  it('instância não existe → instance/create Baileys com qrcode e webhook só de conexão/QR', async () => {
    const { pedir, evo, canalWa, chave } = cenario();
    const r = await pedir(A, 'POST', '/wa/conectar', { modo: 'qr' });
    expect(r.status).toBe(200);
    expect(await json(r)).toEqual({ ok: true, status: 'conectando', qr: { base64: QR_PNG, codigo: null } });

    const criar = evo.chamadas.find((c) => c.caminho === '/instance/create')!;
    expect(criar.apikey).toBe(CHAVE_EVOLUTION);
    expect(criar.corpo).toMatchObject({ instanceName: INSTANCIA_A, integration: 'WHATSAPP-BAILEYS', qrcode: true, syncFullHistory: false });
    expect(criar.corpo.webhook).toMatchObject({
      enabled: true,
      url: `http://if-worker:3000/wa/webhook/${A.conta}`,
      byEvents: false,
      base64: false,
      events: ['QRCODE_UPDATED', 'CONNECTION_UPDATE', 'GROUP_PARTICIPANTS_UPDATE'],
    });
    expect(criar.corpo.webhook.events).not.toContain('MESSAGES_UPSERT');

    // Segredo do header: aleatório, guardado cifrado (nunca em texto puro), decifra só com o contexto da conta A.
    const segredo = criar.corpo.webhook.headers['x-if-webhook-secret'] as string;
    expect(segredo).toMatch(/^[0-9a-f]{64}$/);
    const linha = canalWa(A.conta)!;
    expect(JSON.stringify(linha)).not.toContain(segredo);
    const volta = decifrar(
      { ciphertext: deBytea(linha.webhook_secret_ciphertext), iv: deBytea(linha.webhook_secret_iv), tag: deBytea(linha.webhook_secret_tag) },
      chave,
      contextoSegredoWa(A.conta),
    );
    expect(volta).toBe(segredo);
    expect(linha.status).toBe('conectando');
  });

  it('"já existe" na Evolution (403 "already in use") conta como sucesso: reconfigura o webhook e conecta', async () => {
    const { pedir, evo } = cenario({}, { evolution: { existeSemEstado: [INSTANCIA_A] } });
    const r = await pedir(A, 'POST', '/wa/conectar', {});
    expect(r.status).toBe(200);
    expect((await json(r)).qr.base64).toBe(QR_PNG);
    expect(evo.chamadas.map((c) => `${c.metodo} ${c.caminho}`)).toEqual([
      `GET /instance/connectionState/${INSTANCIA_A}`,
      'POST /instance/create',
      `POST /webhook/set/${INSTANCIA_A}`,
      `GET /instance/connect/${INSTANCIA_A}`,
    ]);
    expect(evo.instancias.get(INSTANCIA_A)!.webhook.headers['x-if-webhook-secret']).toMatch(/^[0-9a-f]{64}$/);
  });

  it('instância desconectada (close) → webhook/set + instance/connect', async () => {
    const { pedir, evo } = cenario();
    evo.criar(INSTANCIA_A, 'close');
    const r = await pedir(A, 'POST', '/wa/conectar', { modo: 'qr' });
    expect((await json(r)).qr.base64).toBe(QR_PNG);
    const caminhos = evo.chamadas.map((c) => `${c.metodo} ${c.caminho}`);
    expect(caminhos).toContain(`POST /webhook/set/${INSTANCIA_A}`);
    expect(caminhos).toContain(`GET /instance/connect/${INSTANCIA_A}`);
    expect(caminhos).not.toContain('POST /instance/create');
  });

  it('já conectada → não gera QR', async () => {
    const { pedir, evo, canalWa } = cenario();
    evo.criar(INSTANCIA_A, 'open');
    expect(await json(await pedir(A, 'POST', '/wa/conectar', {}))).toEqual({ ok: true, status: 'conectado', qr: null });
    expect(canalWa(A.conta)!.status).toBe('conectado');
  });

  it('conta nova sem linha em channel_whatsapp: o worker cria com o nome de accounts', async () => {
    const { pedir, evo, canalWa } = cenario();
    expect(canalWa(B.conta)).toBeUndefined();
    await pedir(B, 'POST', '/wa/conectar', {});
    expect(canalWa(B.conta)).toMatchObject({ instance_name: INSTANCIA_B, status: 'conectando' });
    expect(evo.chamadas.find((c) => c.caminho === '/instance/create')!.corpo.instanceName).toBe(INSTANCIA_B);
  });
});

describe('POST /wa/conectar (código por número)', () => {
  it('número sem DDI 55 → 400 sem chamar a Evolution', async () => {
    const { pedir, evo } = cenario();
    const r = await pedir(A, 'POST', '/wa/conectar', { modo: 'codigo', numero: '11987654321' });
    expect(r.status).toBe(400);
    expect((await json(r)).erro).toMatch(/55/);
    expect(evo.chamadas).toHaveLength(0);
  });

  it('instância nova → create com number; devolve o código', async () => {
    const { pedir, evo } = cenario();
    const r = await json(await pedir(A, 'POST', '/wa/conectar', { modo: 'codigo', numero: '+55 11 98765-4321' }));
    expect(r.qr.codigo).toBe('ABCD1234');
    expect(evo.chamadas.find((c) => c.caminho === '/instance/create')!.corpo.number).toBe('5511987654321');
  });

  it('instância desconectada → instance/connect?number=', async () => {
    const { pedir, evo } = cenario();
    evo.criar(INSTANCIA_A, 'close');
    const r = await json(await pedir(A, 'POST', '/wa/conectar', { modo: 'codigo', numero: '5511987654321' }));
    expect(r.qr.codigo).toBe('ABCD1234');
    expect(evo.chamadas.find((c) => c.caminho.startsWith('/instance/connect/'))!.query).toEqual({ number: '5511987654321' });
  });

  it('já gerando QR (connecting) → apaga e recria com o número (tenta de novo enquanto o nome está "em uso")', async () => {
    const { pedir, evo } = cenario({}, { evolution: { createEmUsoAposDelete: 2 } });
    evo.criar(INSTANCIA_A, 'connecting');
    const r = await json(await pedir(A, 'POST', '/wa/conectar', { modo: 'codigo', numero: '5511987654321' }));
    expect(r.ok).toBe(true);
    expect(r.qr.codigo).toBe('ABCD1234');
    const caminhos = evo.chamadas.map((c) => `${c.metodo} ${c.caminho}`);
    expect(caminhos).toContain(`DELETE /instance/delete/${INSTANCIA_A}`);
    expect(caminhos.filter((x) => x === 'POST /instance/create').length).toBe(3);
  });
});

describe('desconectar e recriar', () => {
  it('Desconectar → logout; a instância continua na Evolution', async () => {
    const { pedir, evo, canalWa } = cenario();
    evo.criar(INSTANCIA_A, 'open');
    const r = await pedir(A, 'POST', '/wa/desconectar');
    expect(await json(r)).toEqual({ ok: true, status: 'desconectado' });
    expect(evo.chamadas.map((c) => `${c.metodo} ${c.caminho}`)).toEqual([`DELETE /instance/logout/${INSTANCIA_A}`]);
    expect(evo.instancias.has(INSTANCIA_A)).toBe(true);
    expect(canalWa(A.conta)!.status).toBe('desconectado');
  });

  it('Desconectar já desconectado (400 da Evolution) → ok', async () => {
    const { pedir, evo } = cenario();
    evo.criar(INSTANCIA_A, 'close');
    expect((await pedir(A, 'POST', '/wa/desconectar')).status).toBe(200);
  });

  it('Recriar → logout + delete + create, com segredo novo', async () => {
    const { pedir, evo } = cenario();
    await pedir(A, 'POST', '/wa/conectar', {});
    const segredo1 = evo.chamadas.find((c) => c.caminho === '/instance/create')!.corpo.webhook.headers['x-if-webhook-secret'];
    evo.conectar(INSTANCIA_A);
    evo.chamadas.length = 0;
    const r = await json(await pedir(A, 'POST', '/wa/recriar'));
    expect(r).toMatchObject({ ok: true, status: 'conectando', qr: { base64: QR_PNG } });
    expect(evo.chamadas.map((c) => `${c.metodo} ${c.caminho}`)).toEqual([
      `DELETE /instance/logout/${INSTANCIA_A}`,
      `DELETE /instance/delete/${INSTANCIA_A}`,
      'POST /instance/create',
    ]);
    expect(evo.chamadas[2]!.corpo.webhook.headers['x-if-webhook-secret']).not.toBe(segredo1);
  });
});

describe('grupos', () => {
  const grupos = [
    { id: '120363000000000001@g.us', subject: 'Ofertas WA da A (renomeado)', size: 250 },
    { id: '120363000000000077@g.us', subject: 'Grupo novo', size: 31 },
    { id: '120363000000000088@g.us', subject: 'Comunidade', size: 900, isCommunity: true },
  ];

  it('Atualizar grupos → getParticipants=false; grava nome, JID, tamanho; sumiu → inativo (não apaga)', async () => {
    const { pedir, evo, banco } = cenario({}, { gruposWa: true, evolution: { grupos } });
    evo.criar(INSTANCIA_A, 'open');
    banco.linhas('destinations').push({ id: 'de000000-0000-4000-a000-000000000009', account_id: A.conta, channel: 'whatsapp', external_id: '120363000000000099@g.us', name: 'Saí desse', active: true });

    const r = await json(await pedir(A, 'POST', '/wa/grupos/atualizar'));
    expect(r).toEqual({ ok: true, total: 2, novos: 1, inativados: 1 });
    expect(evo.chamadas.find((c) => c.caminho.startsWith('/group/fetchAllGroups'))!.query).toEqual({ getParticipants: 'false' });

    const wa = banco.linhas('destinations').filter((d) => d.account_id === A.conta && d.channel === 'whatsapp');
    expect(wa.find((d) => d.external_id === JID_A)).toMatchObject({ name: 'Ofertas WA da A (renomeado)', participants: 250, active: true });
    expect(wa.find((d) => d.external_id === '120363000000000077@g.us')).toMatchObject({ name: 'Grupo novo', participants: 31, active: true });
    expect(wa.find((d) => d.external_id === '120363000000000099@g.us')).toMatchObject({ active: false });
    expect(wa.some((d) => d.external_id === '120363000000000088@g.us')).toBe(false); // comunidade mãe fica de fora
    // Destino do Telegram e grupo da conta B não são tocados.
    expect(banco.linhas('destinations').find((d) => d.id === DESTINO_A)).toMatchObject({ active: true });
    expect(banco.linhas('destinations').find((d) => d.id === GRUPO_WA_B)).toMatchObject({ active: true, name: 'Ofertas WA da B' });
  });

  it('desconectado → 400 sem buscar grupos', async () => {
    const { pedir, evo } = cenario({}, { evolution: { grupos } });
    evo.criar(INSTANCIA_A, 'close');
    const r = await pedir(A, 'POST', '/wa/grupos/atualizar');
    expect(r.status).toBe(400);
    expect(evo.chamadas.some((c) => c.caminho.startsWith('/group/'))).toBe(false);
  });
});

describe('convite', () => {
  it('consultar → nome e tamanho, sem entrar', async () => {
    const { pedir, evo } = cenario({}, { evolution: { convites } });
    evo.criar(INSTANCIA_A, 'open');
    const r = await json(await pedir(A, 'POST', '/wa/convite/consultar', { link: `https://chat.whatsapp.com/${CONVITE}` }));
    expect(r).toEqual({ ok: true, codigo: CONVITE, nome: 'Promo Eletrônicos', participantes: 812 });
    expect(evo.chamadas.find((c) => c.caminho.startsWith('/group/inviteInfo'))!.query).toEqual({ inviteCode: CONVITE });
    expect(evo.chamadas.some((c) => c.caminho.startsWith('/group/acceptInviteCode'))).toBe(false);
  });

  it('link inválido → 400; convite revogado → 404', async () => {
    const { pedir, evo } = cenario({}, { evolution: { convites } });
    evo.criar(INSTANCIA_A, 'open');
    expect((await pedir(A, 'POST', '/wa/convite/consultar', { link: 'https://exemplo.invalid' })).status).toBe(400);
    expect((await pedir(A, 'POST', '/wa/convite/consultar', { link: 'AAAAAAAAAAAAAAAAAAAAAA' })).status).toBe(404);
  });

  it('entrar → acceptInviteCode e grava o destino', async () => {
    const { pedir, evo, banco } = cenario({}, { evolution: { convites } });
    evo.criar(INSTANCIA_A, 'open');
    const r = await json(await pedir(A, 'POST', '/wa/convite/entrar', { link: CONVITE }));
    expect(r.ok).toBe(true);
    expect(evo.chamadas.find((c) => c.caminho.startsWith('/group/acceptInviteCode'))!.query).toEqual({ inviteCode: CONVITE });
    expect(banco.linhas('destinations').find((d) => d.external_id === '120363999999999991@g.us')).toMatchObject({
      account_id: A.conta,
      channel: 'whatsapp',
      name: 'Promo Eletrônicos',
      participants: 812,
      active: true,
    });
  });

  it('limite: 1 entrada a cada 60 s por conta (a outra conta não é afetada)', async () => {
    let t = 1_000_000;
    const { pedir, evo } = cenario({}, { evolution: { convites }, agora: () => t });
    evo.criar(INSTANCIA_A, 'open');
    evo.criar(INSTANCIA_B, 'open');
    expect((await pedir(A, 'POST', '/wa/convite/entrar', { link: CONVITE })).status).toBe(200);
    t += 30_000;
    const r = await pedir(A, 'POST', '/wa/convite/entrar', { link: CONVITE_2 });
    expect(r.status).toBe(429);
    expect((await json(r)).erro).toMatch(/30 s.*banimento/);
    expect(evo.chamadas.filter((c) => c.caminho.startsWith('/group/acceptInviteCode'))).toHaveLength(1);
    expect((await pedir(B, 'POST', '/wa/convite/entrar', { link: CONVITE_2 })).status).toBe(200);
    t += 30_001;
    expect((await pedir(A, 'POST', '/wa/convite/entrar', { link: CONVITE_2 })).status).toBe(200);
  });
});

describe('mensagem de teste WA', () => {
  it('envia o template Padrão (marcação WhatsApp) para o JID do grupo', async () => {
    const { pedir, evo } = cenario({}, { gruposWa: true });
    evo.criar(INSTANCIA_A, 'open');
    const r = await pedir(A, 'POST', `/wa/destinos/${GRUPO_WA_A}/teste`);
    expect(await json(r)).toEqual({ ok: true });
    const envio = evo.chamadas.find((c) => c.caminho === `/message/sendText/${INSTANCIA_A}`)!;
    expect(envio.corpo.number).toBe(JID_A);
    expect(envio.corpo.text).toBe(mensagemDeTesteWhatsApp());
  });

  it('limite de 10 s compartilhado com o Telegram', async () => {
    let t = 5_000_000;
    const { pedir, evo } = cenario({ sendMessage: { message_id: 1 } }, { gruposWa: true, agora: () => t });
    evo.criar(INSTANCIA_A, 'open');
    expect((await pedir(A, 'POST', `/telegram/destinos/${DESTINO_A}/teste`)).status).toBe(200);
    t += 5_000;
    const r = await pedir(A, 'POST', `/wa/destinos/${GRUPO_WA_A}/teste`);
    expect(r.status).toBe(429);
    expect(evo.chamadas.some((c) => c.caminho.startsWith('/message/'))).toBe(false);
    t += 5_000;
    expect((await pedir(A, 'POST', `/wa/destinos/${GRUPO_WA_A}/teste`)).status).toBe(200);
    t += 1_000;
    expect((await pedir(A, 'POST', `/telegram/destinos/${DESTINO_A}/teste`)).status).toBe(429);
  });

  it('destino do Telegram na rota do WA → 404', async () => {
    const { pedir, evo } = cenario();
    evo.criar(INSTANCIA_A, 'open');
    expect((await pedir(A, 'POST', `/wa/destinos/${DESTINO_A}/teste`)).status).toBe(404);
  });
});

describe('Evolution não configurada / fora do ar', () => {
  it('sem EVOLUTION_API_KEY → /wa responde 503 e o Telegram segue funcionando', async () => {
    const { pedir } = cenario({ sendMessage: { message_id: 1 } }, { semEvolution: true });
    const r = await pedir(A, 'POST', '/wa/conectar', {});
    expect(r.status).toBe(503);
    expect((await json(r)).erro).toMatch(/EVOLUTION/);
    expect((await pedir(A, 'POST', `/telegram/destinos/${DESTINO_A}/teste`)).status).toBe(200);
  });

  it('erro da Evolution vira mensagem em português (502), sem vazar a chave', async () => {
    const { pedir, evo } = cenario({}, { gruposWa: true, evolution: { falhas: { 'POST /message/sendText': 500 } } });
    evo.criar(INSTANCIA_A, 'open');
    const r = await pedir(A, 'POST', `/wa/destinos/${GRUPO_WA_A}/teste`);
    expect(r.status).toBe(502);
    const corpo = await json(r);
    expect(corpo.erro).toMatch(/Evolution/);
    expect(JSON.stringify(corpo)).not.toContain(CHAVE_EVOLUTION);
  });
});

describe('traduzirErroEvolution', () => {
  it('"[object Object]" da Evolution vira mensagem útil', async () => {
    const { traduzirErroEvolution, ErroEvolution } = await import('../src/whatsapp/evolution');
    expect(traduzirErroEvolution(new ErroEvolution(400, '[object Object]'))).toMatch(/membro do grupo/);
    expect(traduzirErroEvolution(new ErroEvolution(401, 'Unauthorized'))).toMatch(/EVOLUTION_API_KEY/);
  });
});
