import { describe, expect, it, vi } from 'vitest';
import {
  atrasoJitterMs,
  folgaAteFimDaHora,
  lerJitterMaxSegundos,
  lerRodadasSimultaneas,
} from '../src/automacoes/parametros';

describe('RODADAS_SIMULTANEAS', () => {
  it('ausente → 4 sem aviso', () => {
    const avisar = vi.fn();
    expect(lerRodadasSimultaneas({}, avisar)).toBe(4);
    expect(avisar).not.toHaveBeenCalled();
  });
  it('valor válido é usado (limites 1 e 32 incluídos)', () => {
    const avisar = vi.fn();
    expect(lerRodadasSimultaneas({ RODADAS_SIMULTANEAS: '12' }, avisar)).toBe(12);
    expect(lerRodadasSimultaneas({ RODADAS_SIMULTANEAS: ' 1 ' }, avisar)).toBe(1);
    expect(lerRodadasSimultaneas({ RODADAS_SIMULTANEAS: '32' }, avisar)).toBe(32);
    expect(avisar).not.toHaveBeenCalled();
  });
  it.each(['', '  ', 'abc', '4.5', '-3', '1e1', '0x10'])('inválido %j → 4 com aviso', (v) => {
    const avisar = vi.fn();
    expect(lerRodadasSimultaneas({ RODADAS_SIMULTANEAS: v }, avisar)).toBe(4);
    expect(avisar).toHaveBeenCalledTimes(1);
  });
  it.each(['0', '33', '1000'])('fora da faixa %s → 4 com aviso', (v) => {
    const avisar = vi.fn();
    expect(lerRodadasSimultaneas({ RODADAS_SIMULTANEAS: v }, avisar)).toBe(4);
    expect(avisar).toHaveBeenCalledTimes(1);
  });
});

describe('JITTER_MAX_SEGUNDOS', () => {
  it('ausente → 120; 0 e 600 valem; 601 e lixo → 120 com aviso', () => {
    const avisar = vi.fn();
    expect(lerJitterMaxSegundos({}, avisar)).toBe(120);
    expect(lerJitterMaxSegundos({ JITTER_MAX_SEGUNDOS: '0' }, avisar)).toBe(0);
    expect(lerJitterMaxSegundos({ JITTER_MAX_SEGUNDOS: '600' }, avisar)).toBe(600);
    expect(avisar).not.toHaveBeenCalled();
    expect(lerJitterMaxSegundos({ JITTER_MAX_SEGUNDOS: '601' }, avisar)).toBe(120);
    expect(lerJitterMaxSegundos({ JITTER_MAX_SEGUNDOS: '' }, avisar)).toBe(120);
    expect(lerJitterMaxSegundos({ JITTER_MAX_SEGUNDOS: '-1' }, avisar)).toBe(120);
    expect(avisar).toHaveBeenCalledTimes(3);
  });
});

describe('atrasoJitterMs', () => {
  const hora = Date.UTC(2026, 10, 24, 12, 0, 0);
  it('mesmo id + mesma hora → mesmo atraso (qualquer minuto da hora)', () => {
    const a = atrasoJitterMs('auto-1', hora, 120);
    expect(atrasoJitterMs('auto-1', hora, 120)).toBe(a);
    expect(atrasoJitterMs('auto-1', hora + 10 * 60_000, 120)).toBe(a);
    expect(atrasoJitterMs('auto-1', hora + 3_599_000, 120)).toBe(a);
  });
  it('0 desliga o jitter', () => {
    expect(atrasoJitterMs('auto-1', hora, 0)).toBe(0);
  });
  it('fica em [0, max) e se distribui entre ids diferentes', () => {
    const ids = Array.from({ length: 200 }, (_, i) => `automacao-${i}`);
    const atrasos = ids.map((id) => atrasoJitterMs(id, hora, 120));
    for (const x of atrasos) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(120_000);
    }
    expect(new Set(atrasos).size).toBeGreaterThan(150);
    // espalhado pelos quatro quartos da faixa
    for (let q = 0; q < 4; q++) expect(atrasos.filter((x) => x >= q * 30_000 && x < (q + 1) * 30_000).length).toBeGreaterThan(20);
  });
  it('muda de uma hora para outra (não prende a automação no mesmo ponto)', () => {
    const horas = Array.from({ length: 24 }, (_, i) => atrasoJitterMs('auto-1', hora + i * 3_600_000, 120));
    expect(new Set(horas).size).toBeGreaterThan(10);
  });
  it('respeita o limite (fim da hora/janela/rodada seguinte) e nunca passa dele', () => {
    for (let i = 0; i < 100; i++) expect(atrasoJitterMs(`a${i}`, hora, 600, 5_000)).toBeLessThan(5_000);
    expect(atrasoJitterMs('a', hora, 600, 0)).toBe(0);
  });
  it('folga até o fim da hora nunca cruza para a hora seguinte', () => {
    const programada = hora + 59 * 60_000 + 30_000; // 12:59:30
    expect(programada + folgaAteFimDaHora(programada)).toBe(hora + 3_600_000 - 1);
    expect(programada + atrasoJitterMs('a', programada, 600, folgaAteFimDaHora(programada))).toBeLessThan(hora + 3_600_000);
  });
});
