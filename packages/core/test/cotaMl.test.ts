import { describe, expect, it } from 'vitest';
import { cotaMlDaRodada, limitarMl } from '../src';

/** Instante em Brasília (UTC−3). */
const brt = (iso: string) => Date.parse(`${iso}-03:00`);
const agenda = { intervaloMin: 180, janelaInicio: '08:00', janelaFim: '22:00' };
const H = 3_600_000;

describe('cotaMlDaRodada', () => {
  it('11h com 10 ML e coleta às 20h: rodadas 11, 14, 17, 20 → 3 por rodada (não 10 de uma vez)', () => {
    expect(cotaMlDaRodada({ estoque: 10, agoraMs: brt('2026-10-30T11:00:20'), agenda, limiteMs: brt('2026-10-30T19:45:35') + 15 * 60_000 })).toBe(3);
  });

  it('20h (coleta) com 4 ML velhos e próxima coleta às 08h: hoje 20h e amanhã 08h → 2 agora', () => {
    expect(cotaMlDaRodada({ estoque: 4, agoraMs: brt('2026-10-30T20:00:20'), agenda, limiteMs: brt('2026-10-31T08:00:35') })).toBe(2);
  });

  it('estoque pequeno: nunca 0 se há ML', () => {
    expect(cotaMlDaRodada({ estoque: 1, agoraMs: brt('2026-10-30T11:00:00'), agenda, limiteMs: brt('2026-10-30T20:00:00') })).toBe(1);
  });

  it('sem estoque: 0', () => {
    expect(cotaMlDaRodada({ estoque: 0, agoraMs: brt('2026-10-30T11:00:00'), agenda, limiteMs: brt('2026-10-30T20:00:00') })).toBe(0);
  });

  it('sem limite conhecido (nunca coletou) ou limite no passado: não limita', () => {
    expect(cotaMlDaRodada({ estoque: 7, agoraMs: brt('2026-10-30T11:00:00'), agenda, limiteMs: null })).toBe(7);
    expect(cotaMlDaRodada({ estoque: 7, agoraMs: brt('2026-10-30T11:00:00'), agenda, limiteMs: brt('2026-10-30T10:00:00') })).toBe(7);
  });

  it('última rodada antes do limite usa o resto', () => {
    expect(cotaMlDaRodada({ estoque: 5, agoraMs: brt('2026-10-30T20:00:00'), agenda, limiteMs: brt('2026-10-30T20:30:00') })).toBe(5);
  });

  it('intervalo curto divide mais', () => {
    const a = { intervaloMin: 60, janelaInicio: '08:00', janelaFim: '22:00' };
    // 11h até 20h: 11..20 = 10 rodadas
    expect(cotaMlDaRodada({ estoque: 10, agoraMs: brt('2026-10-30T11:00:00'), agenda: a, limiteMs: brt('2026-10-30T20:00:00') + 60_000 })).toBe(1);
    expect(cotaMlDaRodada({ estoque: 10, agoraMs: brt('2026-10-30T11:00:00'), agenda: a, limiteMs: brt('2026-10-30T11:00:00') + 4 * H + 60_000 })).toBe(2);
  });
});

describe('limitarMl', () => {
  const it_ = (id: string, marketplace: string, position: number | null = null) => ({ id, marketplace, position, status: 'pendente', created_at: '2026-10-30T10:00:00Z' });

  it('deixa só a cota de ML, na ordem, e não mexe nas outras lojas', () => {
    const l = [it_('m1', 'mercadolivre'), it_('s1', 'shopee'), it_('m2', 'mercadolivre'), it_('m3', 'mercadolivre'), it_('a1', 'aliexpress')];
    expect(limitarMl(l, 2).map((i) => i.id)).toEqual(['m1', 's1', 'm2', 'a1']);
  });

  it('ML com ordem manual do dono sempre fica e não gasta a cota', () => {
    const l = [it_('mp', 'mercadolivre', 1), it_('m1', 'mercadolivre'), it_('m2', 'mercadolivre')];
    expect(limitarMl(l, 1).map((i) => i.id)).toEqual(['mp', 'm1']);
  });

  it('cota 0 tira todo ML sem ordem manual', () => {
    expect(limitarMl([it_('m1', 'mercadolivre'), it_('s1', 'shopee')], 0).map((i) => i.id)).toEqual(['s1']);
  });
});
