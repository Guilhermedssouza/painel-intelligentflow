// Item 4c, G — data da venda e prazo de reembolso (7 dias corridos a partir da compra). Os nomes citam o critério.
import { describe, expect, it } from 'vitest';
import { avisoForaDoPrazo, confirmaForaDoPrazo, decidirReembolso, DIAS_REEMBOLSO, prazoReembolso, validarDataDaVenda, validarNovaLicenca, validarReembolso } from '../src';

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

describe('J4 reembolso: dentro do prazo segue; fora só com a palavra digitada', () => {
  const venda = { sold_on: '2026-11-10' };
  const decidir = (hoje: string, conf?: unknown) => decidirReembolso(prazoReembolso(venda, meioDia(hoje)), conf);
  it('dia 7 dentro: não pede confirmação; dia 8 fora: pede e não segue', () => {
    expect(decidir('2026-11-17')).toEqual({ ok: true, foraDoPrazo: false });
    const r = decidir('2026-11-18');
    expect(r).toMatchObject({ ok: false, exigeConfirmacao: true });
    expect(r.ok === false && r.erro).toMatch(/acabou em 17\/11\/2026 \(há 1 dia\)/);
    expect(r.ok === false && r.erro).toMatch(/digite REEMBOLSAR/);
  });
  it('fora do prazo com a palavra: segue e marca fora do prazo; maiúscula e espaços nas pontas não importam', () => {
    for (const c of ['REEMBOLSAR', 'reembolsar', '  Reembolsar  ']) expect(decidir('2026-12-30', c), c).toEqual({ ok: true, foraDoPrazo: true });
  });
  it('fora do prazo com palavra errada, vazia ou de outro tipo: não segue', () => {
    for (const c of ['reembolso', 'REEMBOLSAR!', '', null, undefined, 1, true]) expect(decidir('2026-12-30', c).ok, String(c)).toBe(false);
    expect(confirmaForaDoPrazo('REEMBOLSAR')).toBe(true);
    expect(confirmaForaDoPrazo(['REEMBOLSAR'])).toBe(false);
  });
  it('dentro do prazo, a palavra é irrelevante; dado quebrado exige a palavra e o aviso não mente a data', () => {
    expect(decidir('2026-11-12', 'qualquer')).toEqual({ ok: true, foraDoPrazo: false });
    const quebrado = decidirReembolso(prazoReembolso({ sold_on: 'lixo' }, meioDia('2026-11-16')), undefined);
    expect(quebrado.ok === false && quebrado.erro).toMatch(/não pode ser conferido/);
  });
  it('atraso no plural', () => {
    expect(avisoForaDoPrazo('2026-11-17', 5)).toMatch(/há 5 dias/);
  });
});

describe('J2 corpo do reembolso', () => {
  it('motivo e valor obrigatórios, aparados, com limite', () => {
    expect(validarReembolso({ motivo: '  Não gostou ', valor: ' R$ 49,90 ' })).toEqual({ ok: true, valor: { motivo: 'Não gostou', valor: 'R$ 49,90', confirmacao: null } });
    expect(validarReembolso({ motivo: 'x', valor: 'y', confirmacao: 'REEMBOLSAR' })).toMatchObject({ ok: true, valor: { confirmacao: 'REEMBOLSAR' } });
    for (const ruim of [{}, null, { motivo: '', valor: 'x' }, { motivo: 'x', valor: '  ' }, { motivo: 'x'.repeat(201), valor: 'y' }, { motivo: 'x', valor: 'y'.repeat(41) }, { motivo: 5, valor: 'y' }]) {
      expect(validarReembolso(ruim).ok, JSON.stringify(ruim)).toBe(false);
    }
    expect(validarReembolso({ motivo: 'x'.repeat(200), valor: 'y'.repeat(40) }).ok).toBe(true);
  });
});
