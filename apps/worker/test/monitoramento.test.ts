// Monitoramento: webhook group-participants.update → eventos com hash; foto de hora em hora; resumo; isolamento.

import { describe, expect, it } from 'vitest';
import { cifrar, paraBytea } from '../src/cripto';
import { hashMembro } from '../src/monitoramento/servico';
import { contextoSegredoWa } from '../src/whatsapp/webhook';
import { A, B, GRUPO_WA_A, GRUPO_WA_B, INSTANCIA_A, INSTANCIA_B, JID_A, JID_B, cenario } from './cenario';

const SEGREDO = 'segredo-wa-da-conta-a-0123456789abcdef';
const BOT = '5524999512371';
const PESSOA = '5521988887777';
const LID = '123456789012345@lid';
const AGORA = Date.parse('2026-10-26T15:05:00Z');

function montar() {
  let t = AGORA;
  const c = cenario({}, { agora: () => t, gruposWa: true, evolution: { grupos: [{ id: JID_A, subject: 'Ofertas WA da A', size: 12 }] } });
  const x = cifrar(SEGREDO, c.chave, contextoSegredoWa(A.conta));
  Object.assign(c.canalWa(A.conta)!, {
    status: 'conectado',
    phone: BOT,
    webhook_secret_ciphertext: paraBytea(x.ciphertext),
    webhook_secret_iv: paraBytea(x.iv),
    webhook_secret_tag: paraBytea(x.tag),
  });
  c.evo.criar(INSTANCIA_A, 'open');
  const evento = (data: unknown, instance = INSTANCIA_A, conta = A.conta) =>
    c.app.request(`/wa/webhook/${conta}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-if-webhook-secret': SEGREDO },
      body: JSON.stringify({ event: 'group-participants.update', instance, data }),
    });
  const linhas = () => c.banco.linhas('group_member_events');
  return { ...c, evento, linhas, avancar: (ms: number) => void (t += ms) };
}

const entrou = (jid = JID_A, quem = PESSOA) => ({ id: jid, author: LID, action: 'add', participants: [{ id: LID, phoneNumber: `${quem}@s.whatsapp.net`, admin: null }] });

describe('webhook group-participants.update', () => {
  it('entrada: grava 1 evento com hash (nunca o número) no grupo certo', async () => {
    const { evento, linhas } = montar();
    expect((await evento(entrou())).status).toBe(200);
    expect(linhas()).toEqual([
      expect.objectContaining({ account_id: A.conta, destination_id: GRUPO_WA_A, action: 'entrou', participant_hash: expect.stringMatching(/^[0-9a-f]{32}$/) }),
    ]);
    expect(JSON.stringify(linhas())).not.toContain(PESSOA);
    expect(JSON.stringify(linhas())).not.toContain('123456789012345');
  });

  it('saída pelo próprio = saiu; tirado por admin = removido; mesma pessoa tem o mesmo hash', async () => {
    const { evento, linhas } = montar();
    await evento(entrou());
    await evento({ id: JID_A, author: LID, action: 'remove', participants: [{ id: LID, phoneNumber: `${PESSOA}@s.whatsapp.net` }] });
    await evento({ id: JID_A, author: '5511900000000@s.whatsapp.net', action: 'remove', participants: [{ id: LID, phoneNumber: `${PESSOA}@s.whatsapp.net` }] });
    expect(linhas().map((l) => l.action)).toEqual(['entrou', 'saiu', 'removido']);
    expect(new Set(linhas().map((l) => l.participant_hash)).size).toBe(1);
  });

  it('o próprio número do bot não conta', async () => {
    const { evento, linhas } = montar();
    await evento(entrou(JID_A, BOT));
    expect(linhas()).toHaveLength(0);
  });

  it('grupo que não é destino da conta (inclusive grupo da B) não grava nada', async () => {
    const { evento, linhas } = montar();
    expect((await evento(entrou('120363999999999999@g.us'))).status).toBe(200);
    expect((await evento(entrou(JID_B))).status).toBe(200);
    expect(linhas()).toHaveLength(0);
  });

  it('evento de outra instância é recusado; formato estranho é ignorado', async () => {
    const { evento, linhas } = montar();
    expect((await evento(entrou(), INSTANCIA_B)).status).toBe(403);
    expect((await evento({ id: JID_A, action: 'add', participants: 'x' })).status).toBe(200);
    expect((await evento({ id: JID_A, action: 'modify', participants: [`${PESSOA}@s.whatsapp.net`] })).status).toBe(200);
    expect(linhas()).toHaveLength(0);
  });

  it('hash é por conta: o mesmo número em contas diferentes não casa', () => {
    const { chave } = montar();
    expect(hashMembro(chave, A.conta, PESSOA)).not.toBe(hashMembro(chave, B.conta, PESSOA));
    expect(hashMembro(chave, A.conta, PESSOA)).toBe(hashMembro(chave, A.conta, PESSOA));
  });
});

describe('tick (foto de hora em hora)', () => {
  it('atualiza o webhook com o evento novo (1 vez), grava participantes e a foto do dia; 1 foto por hora', async () => {
    const { automacoes, evo, banco, destino, avancar } = montar();
    await automacoes.tick();
    const sets = () => evo.chamadas.filter((c) => c.caminho === `/webhook/set/${INSTANCIA_A}`);
    expect(sets()).toHaveLength(1);
    expect(sets()[0]!.corpo.webhook).toMatchObject({ url: `http://if-worker:3000/wa/webhook/${A.conta}`, headers: { 'x-if-webhook-secret': SEGREDO } });
    expect(sets()[0]!.corpo.webhook.events).toContain('GROUP_PARTICIPANTS_UPDATE');
    expect(destino(GRUPO_WA_A).participants).toBe(12);
    expect(banco.linhas('group_daily_stats')).toEqual([expect.objectContaining({ destination_id: GRUPO_WA_A, day: '2026-10-26', participants: 12 })]);

    const infos = () => evo.chamadas.filter((c) => c.caminho.startsWith('/group/findGroupInfos/')).length;
    await automacoes.tick();
    expect(infos()).toBe(1);
    avancar(60 * 60_000);
    await automacoes.tick();
    expect(infos()).toBe(2);
    expect(sets()).toHaveLength(1);
    expect(banco.linhas('group_daily_stats')).toHaveLength(1);
  });

  it('WhatsApp desconectado: não chama a Evolution', async () => {
    const { automacoes, evo, canalWa } = montar();
    canalWa(A.conta)!.status = 'desconectado';
    await automacoes.tick();
    expect(evo.chamadas.filter((c) => c.caminho.startsWith('/group/') || c.caminho.startsWith('/webhook/'))).toHaveLength(0);
  });
});

describe('POST /monitoramento/resumo', () => {
  it('resume o grupo escolhido: entradas, saídas, participantes', async () => {
    const { evento, pedir, automacoes } = montar();
    await automacoes.tick(); // 12 participantes
    await evento(entrou());
    await evento(entrou(JID_A, '5521977776666'));
    await evento({ id: JID_A, author: LID, action: 'remove', participants: [{ id: LID, phoneNumber: `${PESSOA}@s.whatsapp.net` }] });
    const r = await pedir(A, 'POST', '/monitoramento/resumo', { destination_id: GRUPO_WA_A, dias: 7 });
    expect(r.status).toBe(200);
    const j = (await r.json()) as any;
    expect(j.grupos.map((g: any) => g.id)).toEqual([GRUPO_WA_A]);
    expect(j.resumo).toMatchObject({ dias: 7, entradas: 2, saidas: 1, saldo: 1, participantes: 12 });
    expect(j.resumo.serie).toHaveLength(7);
    // os dois períodos vêm numa resposta só (a tela troca de 7 para 30 dias sem nova chamada) e o pedido bate com `resumo`
    expect(Object.keys(j.resumos).sort()).toEqual(['30', '7']);
    expect(j.resumos['7']).toEqual(j.resumo);
    expect(j.resumos['30'].serie).toHaveLength(30);
    expect(j.resumos['30']).toMatchObject({ dias: 30, entradas: 2, saidas: 1 });
  });

  it('grupo da outra conta → 404; a B não vê eventos da A', async () => {
    const { evento, pedir } = montar();
    await evento(entrou());
    expect((await pedir(A, 'POST', '/monitoramento/resumo', { destination_id: GRUPO_WA_B })).status).toBe(404);
    const j = (await (await pedir(B, 'POST', '/monitoramento/resumo', {})).json()) as any;
    expect(j.destination_id).toBe(GRUPO_WA_B);
    expect(j.resumo.entradas).toBe(0);
  });

  it('dias fora da lista vira 7; sem login → 401', async () => {
    const { pedir } = montar();
    const j = (await (await pedir(A, 'POST', '/monitoramento/resumo', { dias: 999 })).json()) as any;
    expect(j.resumo.dias).toBe(7);
    expect((await pedir(null, 'POST', '/monitoramento/resumo', {})).status).toBe(401);
  });
});
