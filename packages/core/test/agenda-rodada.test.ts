import { describe, expect, it } from 'vitest';
import {
  CATEGORIAS_GERAIS_ALIEXPRESS,
  TETOS_PADRAO,
  automacaoNova,
  decidirTick,
  deveriaPausar,
  dentroDaJanela,
  janelaAtual,
  modoAgenda,
  ordenarComVariedade,
  podeReceber,
  previaRodadas,
  proximaCategoria,
  proximaRodada,
  rotuloHora,
  sequenciasLongas,
  sortearIntervaloMs,
  validarAutomacao,
  validarTetos,
  type ConfigAgenda,
} from '../src';

/** Instante em Brasília (UTC−3). */
const brt = (iso: string) => Date.parse(`${iso}-03:00`);
const cfg = (extra: Partial<ConfigAgenda> = {}): ConfigAgenda => ({ intervaloMin: 180, janelaInicio: '08:00', janelaFim: '22:00', ...extra });

describe('next_cycle_at ancorado no horário programado', () => {
  it('3h a partir das 08:00: 08, 11, 14, 17, 20 e no dia seguinte 08', () => {
    let t = brt('2026-10-07T07:00:00');
    const horas: string[] = [];
    for (let i = 0; i < 6; i++) horas.push(rotuloHora((t = proximaRodada(cfg(), t))));
    expect(horas).toEqual(['08h', '11h', '14h', '17h', '20h', '08h']);
    expect(t).toBe(brt('2026-10-08T08:00:00'));
  });
  it('atraso não desloca: rodada das 08:00 que terminou 08:40 → próxima continua 11:00', () => {
    const d = decidirTick(cfg(), brt('2026-10-07T08:00:00'), brt('2026-10-07T08:40:00'));
    expect(d).toEqual({ acao: 'rodar', programada: brt('2026-10-07T08:00:00'), proxima: brt('2026-10-07T11:00:00') });
  });
  it('worker parado das 08:00 às 12:30: roda UMA vez às 12:30 e a próxima é 14:00 (não acumula)', () => {
    const d = decidirTick(cfg(), brt('2026-10-07T08:00:00'), brt('2026-10-07T12:30:00'));
    expect(d).toMatchObject({ acao: 'rodar', proxima: brt('2026-10-07T14:00:00') });
  });
  it('ainda não venceu → espera; sem próxima gravada → só agenda', () => {
    expect(decidirTick(cfg(), brt('2026-10-07T11:00:00'), brt('2026-10-07T10:59:00'))).toEqual({ acao: 'esperar' });
    expect(decidirTick(cfg(), null, brt('2026-10-07T09:00:00'))).toEqual({ acao: 'agendar', proxima: brt('2026-10-07T11:00:00') });
  });
  it('vencida mas agora fora da janela → pula e reagenda para a janela seguinte', () => {
    const d = decidirTick(cfg(), brt('2026-10-07T20:00:00'), brt('2026-10-07T23:10:00'));
    expect(d).toEqual({ acao: 'pular', motivo: 'fora_da_janela', proxima: brt('2026-10-08T08:00:00') });
  });
  it('15 min é o mínimo', () => {
    expect(() => proximaRodada(cfg({ intervaloMin: 10 }), brt('2026-10-07T09:00:00'))).toThrow(/15/);
    expect(rotuloHora(proximaRodada(cfg({ intervaloMin: 15 }), brt('2026-10-07T09:01:00')))).toBe('09h15');
  });
});

describe('janela BRT, inclusive virando o dia', () => {
  const noite = cfg({ janelaInicio: '22:00', janelaFim: '02:00', intervaloMin: 60 });
  it('22:00–02:00: 23:30 e 01:30 dentro; 02:00 e 21:59 fora', () => {
    expect(dentroDaJanela(noite, brt('2026-10-07T23:30:00'))).toBe(true);
    expect(dentroDaJanela(noite, brt('2026-10-08T01:30:00'))).toBe(true);
    expect(dentroDaJanela(noite, brt('2026-10-08T02:00:00'))).toBe(false);
    expect(dentroDaJanela(noite, brt('2026-10-07T21:59:00'))).toBe(false);
  });
  it('a janela das 01:30 é a que começou ONTEM às 22:00 e termina hoje às 02:00 (fim da rodada)', () => {
    expect(janelaAtual(noite, brt('2026-10-08T01:30:00'))).toEqual({ inicioMs: brt('2026-10-07T22:00:00'), fimMs: brt('2026-10-08T02:00:00') });
  });
  it('rodadas 22, 23, 00, 01 e depois só na outra noite', () => {
    let t = brt('2026-10-07T21:00:00');
    const horas: string[] = [];
    for (let i = 0; i < 5; i++) horas.push(rotuloHora((t = proximaRodada(noite, t))));
    expect(horas).toEqual(['22h', '23h', '00h', '01h', '22h']);
  });
  it('início = fim → o dia inteiro', () => {
    expect(dentroDaJanela(cfg({ janelaInicio: '00:00', janelaFim: '00:00' }), brt('2026-10-07T03:17:00'))).toBe(true);
  });
  it('fuso: 08:00 de Brasília é 11:00 UTC', () => {
    expect(new Date(proximaRodada(cfg(), Date.parse('2026-10-07T10:00:00Z'))).toISOString()).toBe('2026-10-07T11:00:00.000Z');
  });
});

describe('horários específicos do grupo (peak_hours)', () => {
  it('marcados viram os horários das rodadas e o intervalo é ignorado', () => {
    const c = cfg({ intervaloMin: 30, horasGrupo: [12, 9, 18] });
    expect(modoAgenda(c)).toEqual({ modo: 'horas', horas: [9, 12, 18] });
    expect(previaRodadas(c, brt('2026-10-07T10:00:00'), 4)).toBe('Próximas rodadas: 12h, 18h, 09h, 12h…');
  });
  it('horas fora da janela são ignoradas; se NENHUMA cai na janela, volta ao intervalo (nunca zero rodadas)', () => {
    expect(modoAgenda(cfg({ horasGrupo: [6, 9, 23] }))).toEqual({ modo: 'horas', horas: [9] });
    const c = cfg({ horasGrupo: [3, 23] });
    expect(modoAgenda(c)).toEqual({ modo: 'intervalo', horasForaDaJanela: true });
    expect(rotuloHora(proximaRodada(c, brt('2026-10-07T09:00:00')))).toBe('11h');
  });
  it('vazio = segue o intervalo', () => {
    expect(modoAgenda(cfg({ horasGrupo: [] }))).toEqual({ modo: 'intervalo', horasForaDaJanela: false });
    expect(previaRodadas(cfg(), brt('2026-10-07T07:00:00'), 3)).toBe('Próximas rodadas: 08h, 11h, 14h…');
  });
});

describe('itens por rodada por canal e tetos por destino', () => {
  const porRodada = { telegram: 10, whatsapp: 3 };
  it('o 4º item da rodada vai só para o Telegram (WhatsApp com 3 por rodada)', () => {
    const tg = { canal: 'telegram' as const, nestaRodada: 3, ultimaHora: 3, hoje: 3 };
    const wa = { canal: 'whatsapp' as const, nestaRodada: 3, ultimaHora: 3, hoje: 3 };
    expect(podeReceber(tg, porRodada, TETOS_PADRAO, 3)).toEqual({ ok: true });
    expect(podeReceber(wa, porRodada, TETOS_PADRAO, 3)).toEqual({ ok: false, motivo: 'itens_por_rodada' });
  });
  it('teto por hora e por dia do destino somam tudo o que saiu (as contagens vêm do banco)', () => {
    expect(podeReceber({ canal: 'whatsapp', nestaRodada: 0, ultimaHora: 6, hoje: 6 }, porRodada, TETOS_PADRAO, 6)).toEqual({ ok: false, motivo: 'teto_hora' });
    expect(podeReceber({ canal: 'telegram', nestaRodada: 0, ultimaHora: 0, hoje: 60 }, porRodada, TETOS_PADRAO, 0)).toEqual({ ok: false, motivo: 'teto_dia' });
    expect(podeReceber({ canal: 'telegram', nestaRodada: 0, ultimaHora: 15, hoje: 20 }, porRodada, TETOS_PADRAO, 0)).toEqual({ ok: false, motivo: 'teto_hora' });
  });
  it('teto da instância do WhatsApp (20/h somando os grupos) não vale para o Telegram', () => {
    expect(podeReceber({ canal: 'whatsapp', nestaRodada: 0, ultimaHora: 1, hoje: 1 }, porRodada, TETOS_PADRAO, 20)).toEqual({ ok: false, motivo: 'teto_instancia' });
    expect(podeReceber({ canal: 'telegram', nestaRodada: 0, ultimaHora: 1, hoje: 1 }, porRodada, TETOS_PADRAO, 20)).toEqual({ ok: true });
  });
  it('intervalo entre posts dentro da faixa', () => {
    expect(sortearIntervaloMs(60, 180, () => 0)).toBe(60_000);
    expect(sortearIntervaloMs(60, 180, () => 0.5)).toBe(120_000);
    expect(sortearIntervaloMs(120, 300, () => 0.9999999)).toBeLessThanOrEqual(300_000);
  });
  it('pausa após 3 falhas SEGUIDAS no destino', () => {
    expect(deveriaPausar(['falhou', 'falhou', 'falhou'])).toBe(true);
    expect(deveriaPausar(['falhou', 'falhou', 'enviado', 'falhou'])).toBe(false);
    expect(deveriaPausar(['falhou', 'falhou'])).toBe(false);
  });
});

describe('modo geral: rodízio de categorias da AliExpress', () => {
  it('nunca repete a anterior e passa por todas', () => {
    let atual: string | null = null;
    const vistas: string[] = [];
    for (let i = 0; i < CATEGORIAS_GERAIS_ALIEXPRESS.length * 2; i++) {
      const prox = proximaCategoria(atual);
      expect(prox).not.toBe(atual);
      vistas.push(prox);
      atual = prox;
    }
    expect(new Set(vistas).size).toBe(CATEGORIAS_GERAIS_ALIEXPRESS.length);
    expect(proximaCategoria(null)).toBe('fone');
    expect(proximaCategoria('categoria que saiu da lista')).toBe('fone');
  });
});

describe('regra de variedade', () => {
  const it_ = (origem: string, marketplace = 'aliexpress') => ({ origem, marketplace });
  it('no máximo 2 seguidos da mesma origem quando dá para intercalar', () => {
    const r = ordenarComVariedade([it_('fone'), it_('fone'), it_('fone'), it_('fone'), it_('pet'), it_('pet')]);
    expect(sequenciasLongas(r)).toBe(0);
    expect(r.map((x) => x.origem)).toEqual(['fone', 'fone', 'pet', 'fone', 'fone', 'pet']);
  });
  it('intercala lojas quando o grupo tem mais de uma', () => {
    const r = ordenarComVariedade([it_('a', 'shopee'), it_('b', 'shopee'), it_('c', 'shopee'), it_('d', 'aliexpress'), it_('e', 'aliexpress')]);
    expect(r.map((x) => x.marketplace)).toEqual(['shopee', 'aliexpress', 'shopee', 'aliexpress', 'shopee']);
  });
  it('uma origem só (nicho de uma palavra): não corta posts, segue na ordem', () => {
    const r = ordenarComVariedade([it_('fone'), it_('fone'), it_('fone')]);
    expect(r).toHaveLength(3);
  });
});

describe('validação da automação e dos tetos', () => {
  const g = '00000000-0000-4000-8000-000000000001';
  it('padrões do dono: 3h, 08:00–22:00, TG 10 / WA 3, TG 60–180 s, WA 120–300 s, WhatsApp desligado', () => {
    expect(automacaoNova()).toMatchObject({ interval_min: 180, window_start: '08:00', window_end: '22:00', items_per_round_tg: 10, items_per_round_wa: 3, gap_tg_min_s: 60, gap_tg_max_s: 180, gap_wa_min_s: 120, gap_wa_max_s: 300, send_whatsapp: false });
  });
  it('não aceita menos de 15 min nem intervalo fora da lista', () => {
    for (const interval_min of [5, 10, 14, 25, 90]) expect(validarAutomacao({ group_id: g, interval_min }).ok).toBe(false);
    for (const interval_min of [15, 20, 30, 45, 60, 120, 180, 240, 300]) expect(validarAutomacao({ group_id: g, interval_min }).ok).toBe(true);
  });
  it('intervalo entre posts abaixo do piso é recusado; janela em HH:MM', () => {
    expect(validarAutomacao({ group_id: g, gap_tg_min_s: 30 }).ok).toBe(false);
    expect(validarAutomacao({ group_id: g, gap_wa_min_s: 60 }).ok).toBe(false);
    expect(validarAutomacao({ group_id: g, window_start: '25:00' }).ok).toBe(false);
    const ok = validarAutomacao({ group_id: g, window_start: '8:00:00', window_end: '22:00' });
    expect(ok.ok && ok.dados.window_start).toBe('08:00');
  });
  it('tetos: padrões 60/25 por dia, 15/6 por hora, 20 por instância; faixa validada', () => {
    expect(validarTetos({})).toEqual({ ok: true, dados: { cap_hour_tg: 15, cap_hour_wa: 6, cap_day_tg: 60, cap_day_wa: 25, cap_hour_wa_instance: 20 } });
    expect(validarTetos({ cap_day_tg: 0 }).ok).toBe(false);
    expect(validarTetos({ cap_day_tg: 30 }).ok).toBe(true);
  });
});
