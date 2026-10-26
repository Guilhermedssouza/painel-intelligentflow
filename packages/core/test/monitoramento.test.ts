import { describe, expect, it } from 'vitest';
import { identidadeMembro, interpretarParticipantes, resumoMonitoramento, retencao, type EventoMembro } from '../src';

const G = '120363430577924884@g.us';
const PN = '5524999990000@s.whatsapp.net';
const LID = '123456789012345@lid';
const ADMIN = '5511988887777@s.whatsapp.net';

describe('identidadeMembro', () => {
  it('número quando vem; senão LID; lixo → null', () => {
    expect(identidadeMembro(PN)).toBe('5524999990000');
    expect(identidadeMembro('5524999990000:12@s.whatsapp.net')).toBe('5524999990000');
    expect(identidadeMembro(LID)).toBe('lid:123456789012345');
    expect(identidadeMembro({ id: LID, phoneNumber: PN })).toBe('5524999990000');
    expect(identidadeMembro({ id: LID })).toBe('lid:123456789012345');
    expect(identidadeMembro(LID, { jid: LID, phoneNumber: '5524999990000' })).toBe('5524999990000');
    // A Evolution 2.3.7 resolve mal objeto do Baileys 7 e manda "[object Object]": ignorado.
    expect(identidadeMembro({ id: LID }, { phoneNumber: '[object Object]' })).toBe('lid:123456789012345');
    expect(identidadeMembro('abc@g.us')).toBeNull();
    expect(identidadeMembro('120363000000000001@g.us')).toBeNull(); // id de grupo não é pessoa
    expect(identidadeMembro('5511999999999@broadcast')).toBeNull();
    expect(identidadeMembro(42)).toBeNull();
    expect(identidadeMembro({})).toBeNull();
  });
});

describe('interpretarParticipantes', () => {
  it('entrada (Baileys 7: participantes em objeto)', () => {
    expect(interpretarParticipantes({ id: G, author: LID, action: 'add', participants: [{ id: LID, phoneNumber: PN, admin: null }] })).toEqual({
      grupoJid: G,
      acao: 'entrou',
      participantes: ['5524999990000'],
    });
  });

  it('entrada (formato antigo: strings) e participantsData da Evolution', () => {
    expect(interpretarParticipantes({ id: G, action: 'add', participants: [LID], participantsData: [{ jid: LID, phoneNumber: '5524999990000' }] })).toMatchObject({
      acao: 'entrou',
      participantes: ['5524999990000'],
    });
  });

  it('remove pelo próprio participante = saiu; por outro = removido; sem autor = saiu', () => {
    expect(interpretarParticipantes({ id: G, author: LID, action: 'remove', participants: [{ id: LID, phoneNumber: PN }] })!.acao).toBe('saiu');
    expect(interpretarParticipantes({ id: G, author: 'x@lid', authorPn: PN, action: 'remove', participants: [{ id: LID, phoneNumber: PN }] })!.acao).toBe('saiu');
    expect(interpretarParticipantes({ id: G, author: ADMIN, action: 'remove', participants: [{ id: LID, phoneNumber: PN }] })!.acao).toBe('removido');
    expect(interpretarParticipantes({ id: G, action: 'remove', participants: [PN] })!.acao).toBe('saiu');
  });

  it('promote/demote; modify e ação desconhecida são ignorados', () => {
    expect(interpretarParticipantes({ id: G, action: 'promote', participants: [PN] })!.acao).toBe('promovido');
    expect(interpretarParticipantes({ id: G, action: 'demote', participants: [PN] })!.acao).toBe('rebaixado');
    expect(interpretarParticipantes({ id: G, action: 'modify', participants: [PN] })).toBeNull();
    expect(interpretarParticipantes({ id: G, action: 'xyz', participants: [PN] })).toBeNull();
  });

  it('grupo inválido, sem participantes ou só lixo → null; repetidos contam uma vez', () => {
    expect(interpretarParticipantes({ id: '5511@s.whatsapp.net', action: 'add', participants: [PN] })).toBeNull();
    expect(interpretarParticipantes({ id: G, action: 'add', participants: [] })).toBeNull();
    expect(interpretarParticipantes({ id: G, action: 'add', participants: ['lixo'] })).toBeNull();
    expect(interpretarParticipantes(null)).toBeNull();
    expect(interpretarParticipantes({ id: G, action: 'add', participants: [PN, { id: LID, phoneNumber: PN }] })!.participantes).toEqual(['5524999990000']);
  });
});

const AGORA = Date.parse('2026-10-26T15:00:00Z'); // 12:00 em Brasília
const diasAtras = (n: number, h = 0) => new Date(AGORA - n * 86_400_000 - h * 3_600_000).toISOString();

describe('retencao', () => {
  it('conta só entradas com pelo menos N dias; saída dentro de N dias derruba', () => {
    const ev: EventoMembro[] = [
      { action: 'entrou', participant_hash: 'a', at: diasAtras(10) },
      { action: 'entrou', participant_hash: 'b', at: diasAtras(10) },
      { action: 'saiu', participant_hash: 'b', at: diasAtras(8) }, // 2 dias depois
      { action: 'entrou', participant_hash: 'c', at: diasAtras(12) },
      { action: 'removido', participant_hash: 'c', at: diasAtras(1) }, // 11 dias depois: fica na D7
      { action: 'entrou', participant_hash: 'd', at: diasAtras(3) }, // nova demais
      { action: 'entrou', participant_hash: null, at: diasAtras(10) }, // sem identidade
    ];
    expect(retencao(ev, AGORA, 7)).toEqual({ taxa: 2 / 3, base: 3 });
    expect(retencao(ev, AGORA, 30)).toBeNull();
  });

  it('saída ANTES da entrada não conta (a pessoa voltou)', () => {
    const ev: EventoMembro[] = [
      { action: 'saiu', participant_hash: 'a', at: diasAtras(20) },
      { action: 'entrou', participant_hash: 'a', at: diasAtras(10) },
    ];
    expect(retencao(ev, AGORA, 7)).toEqual({ taxa: 1, base: 1 });
  });
});

describe('resumoMonitoramento', () => {
  it('série por dia de Brasília, totais, saldo, evasão e participantes', () => {
    const r = resumoMonitoramento({
      eventos: [
        { action: 'entrou', participant_hash: 'a', at: diasAtras(0, 1) },
        { action: 'entrou', participant_hash: 'b', at: diasAtras(1) },
        { action: 'saiu', participant_hash: 'c', at: diasAtras(1) },
        { action: 'removido', participant_hash: 'd', at: diasAtras(2) },
        { action: 'promovido', participant_hash: 'a', at: diasAtras(0, 1) },
        { action: 'entrou', participant_hash: 'e', at: diasAtras(9) }, // fora dos 7 dias
        // 26/10 02:00 UTC = 25/10 23:00 em Brasília
        { action: 'entrou', participant_hash: 'f', at: '2026-10-26T02:00:00Z' },
      ],
      fotos: [
        { day: '2026-10-10', participants: 40 },
        { day: '2026-10-24', participants: 50 },
      ],
      participantesAtual: 52,
      agoraMs: AGORA,
      dias: 7,
    });
    expect(r.serie.map((p) => p.dia)).toEqual(['2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25', '2026-10-26']);
    expect(r.serie.map((p) => [p.entradas, p.saidas])).toEqual([[0, 0], [0, 0], [0, 0], [0, 0], [0, 1], [2, 1], [1, 0]]);
    expect(r.serie.map((p) => p.participantes)).toEqual([40, 40, 40, 40, 50, 50, 52]);
    expect(r).toMatchObject({ entradas: 3, saidas: 2, saldo: 1, participantes: 52 });
    expect(r.evasao).toBeCloseTo(2 / 51); // início = 52 − 3 + 2
  });

  it('sem contagem nem fotos: participantes e evasão null', () => {
    const r = resumoMonitoramento({ eventos: [], fotos: [], participantesAtual: null, agoraMs: AGORA, dias: 30 });
    expect(r.serie).toHaveLength(30);
    expect(r.participantes).toBeNull();
    expect(r.evasao).toBeNull();
    expect(r.retencaoD7).toBeNull();
  });

  it('evento no futuro é ignorado; dias fora de 1–90 é ajustado', () => {
    const r = resumoMonitoramento({ eventos: [{ action: 'entrou', participant_hash: 'a', at: new Date(AGORA + 60_000).toISOString() }], fotos: [], participantesAtual: 1, agoraMs: AGORA, dias: 500 });
    expect(r.dias).toBe(90);
    expect(r.entradas).toBe(0);
  });
});
