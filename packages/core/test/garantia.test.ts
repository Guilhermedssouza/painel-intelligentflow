// Item 4c, G — data da venda e prazo de reembolso (7 dias corridos a partir da compra). Os nomes citam o critério.
import { describe, expect, it } from 'vitest';
import { DIAS_REEMBOLSO, prazoReembolso, validarDataDaVenda, validarNovaLicenca } from '../src';

/** Instante às 12:00 de Brasília do dia. */
const meioDia = (dia: string) => Date.parse(`${dia}T15:00:00Z`);

describe('G2 limites do reembolso (venda em 2026-11-10)', () => {
  const prazo = (hoje: string) => prazoReembolso({ sold_on: '2026-11-10', created_at: '2026-11-01T12:00:00Z' }, meioDia(hoje));
  it('o prazo é de 7 dias corridos', () => {
    expect(DIAS_REEMBOLSO).toBe(7);
  });
  it('no dia da venda, no dia 1 e no dia 7: dentro', () => {
    for (const hoje of ['2026-11-10', '2026-11-11', '2026-11-17']) expect(prazo(hoje).dentro, hoje).toBe(true);
  });
  it('dia 8: fora; e depois também', () => {
    expect(prazo('2026-11-18').dentro).toBe(false);
    expect(prazo('2026-11-18').diasDeAtraso).toBe(1);
    expect(prazo('2027-03-01').dentro).toBe(false);
  });
  it('último dia do reembolso é venda + 7 (inclusive) e a origem é a venda, não a geração', () => {
    const p = prazo('2026-11-12');
    expect(p).toMatchObject({ base: '2026-11-10', origem: 'venda', ate: '2026-11-17' });
  });
  it('fim de mês e de ano', () => {
    expect(prazoReembolso({ sold_on: '2026-12-28' }, meioDia('2027-01-04')).dentro).toBe(true);
    expect(prazoReembolso({ sold_on: '2026-12-28' }, meioDia('2027-01-05')).dentro).toBe(false);
    expect(prazoReembolso({ sold_on: '2028-02-25' }, meioDia('2028-03-03')).dentro).toBe(true); // 2028 é bissexto: 25/02 + 7 = 03/03
    expect(prazoReembolso({ sold_on: '2028-02-25' }, meioDia('2028-03-04')).dentro).toBe(false);
  });
});

describe('G2 licença antiga (sem data de venda): vale o dia de geração em Brasília', () => {
  it('usa created_at em Brasília, não em UTC', () => {
    // 2026-11-10T02:00Z ainda é 09/11 em Brasília (23:00 de 09/11 BRT).
    const p = prazoReembolso({ sold_on: null, created_at: '2026-11-10T02:00:00Z' }, meioDia('2026-11-16'));
    expect(p).toMatchObject({ base: '2026-11-09', origem: 'geracao', ate: '2026-11-16', dentro: true });
    expect(prazoReembolso({ sold_on: null, created_at: '2026-11-10T02:00:00Z' }, meioDia('2026-11-17')).dentro).toBe(false);
  });
});

describe('G2 virada do dia em Brasília', () => {
  const venda = { sold_on: '2026-11-10' };
  it('23:59:59 BRT do dia 17 ainda está dentro; 00:00:00 BRT do dia 18 está fora', () => {
    expect(prazoReembolso(venda, Date.parse('2026-11-18T02:59:59Z')).dentro).toBe(true);
    expect(prazoReembolso(venda, Date.parse('2026-11-18T03:00:00Z')).dentro).toBe(false);
  });
});

describe('G2 dado quebrado falha fechando (fora do prazo)', () => {
  it('data malformada, impossível ou sem nenhuma data', () => {
    for (const l of [{ sold_on: 'ontem' }, { sold_on: '2026-02-30' }, { sold_on: null, created_at: 'lixo' }, { sold_on: null, created_at: null }, {}]) {
      const p = prazoReembolso(l, meioDia('2026-11-16'));
      expect(p.dentro, JSON.stringify(l)).toBe(false);
      expect(p.ate).toBeNull();
    }
  });
});

describe('G3 data da venda ao gerar a licença', () => {
  const hoje = '2026-11-16';
  it('ausente, nula ou vazia = hoje (dia de Brasília, mesmo de madrugada em UTC)', () => {
    for (const v of [undefined, null, '']) expect(validarDataDaVenda(v, meioDia(hoje))).toEqual({ ok: true, valor: hoje });
    // 01:00 UTC de 17/11 ainda é 16/11 em Brasília
    expect(validarDataDaVenda(undefined, Date.parse('2026-11-17T01:00:00Z'))).toEqual({ ok: true, valor: '2026-11-16' });
  });
  it('hoje e o passado valem; amanhã não', () => {
    expect(validarDataDaVenda('2026-11-16', meioDia(hoje)).ok).toBe(true);
    expect(validarDataDaVenda('2026-11-09', meioDia(hoje)).ok).toBe(true);
    const futura = validarDataDaVenda('2026-11-17', meioDia(hoje));
    expect(futura).toMatchObject({ ok: false });
    expect(futura.ok === false && futura.erro).toMatch(/futuro/);
  });
  it('formato ruim, data impossível e época absurda são recusados', () => {
    for (const v of ['16/11/2026', '2026-13-01', '2026-02-30', 20261116, 'hoje', '2019-01-01']) expect(validarDataDaVenda(v, meioDia(hoje)).ok, String(v)).toBe(false);
  });
  it('o corpo de gerar leva a data junto: padrão hoje, e uma futura derruba a geração', () => {
    const base = { plano: 'basico', dias: 30, valida_ate: '2026-12-16', rotulo: 'Maria' };
    expect(validarNovaLicenca(base, meioDia(hoje))).toMatchObject({ ok: true, valor: { vendidaEm: hoje } });
    expect(validarNovaLicenca({ ...base, vendida_em: '2026-11-12' }, meioDia(hoje))).toMatchObject({ ok: true, valor: { vendidaEm: '2026-11-12' } });
    expect(validarNovaLicenca({ ...base, vendida_em: '2026-11-20' }, meioDia(hoje)).ok).toBe(false);
  });
});
