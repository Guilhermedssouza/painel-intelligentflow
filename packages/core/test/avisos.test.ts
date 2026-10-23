import { describe, expect, it } from 'vitest';
import {
  datasDosItensEnviados,
  diaBrt,
  FILA_VAZIA_MS,
  filaVazia,
  hrefInterno,
  mlAprovadosParados,
  ordenarAvisos,
  rodadaComErro,
  semDestinoEfetivo,
  mensagemSemDestinoEfetivo,
  type AutomacaoParaDestino,
  semGrupoAtivo,
  semMarketplace,
  serieSeteDias,
} from '../src/index';

const H = 60 * 60_000;
const AGORA = Date.parse('2026-10-22T15:00:00-03:00');

describe('sem_marketplace / sem_grupo_ativo', () => {
  it('abre só com zero', () => {
    expect(semMarketplace(0)).toBe(true);
    expect(semMarketplace(1)).toBe(false);
    expect(semGrupoAtivo(0)).toBe(true);
    expect(semGrupoAtivo(2)).toBe(false);
  });
});

describe('rodada_com_erro', () => {
  it('abre se a última rodada de alguma automação foi erro; sem erro resolve', () => {
    expect(rodadaComErro(['concluida', 'erro'])).toEqual({ abrir: true, automacoes: 1 });
    expect(rodadaComErro(['concluida', 'fim_da_janela', 'pausada'])).toEqual({ abrir: false, automacoes: 0 });
    expect(rodadaComErro([]).abrir).toBe(false);
  });
});

describe('fila_vazia', () => {
  const base = { ligada: true, pausadaGeral: false, janela: { inicioMs: AGORA - 7 * H }, agoraMs: AGORA, ultimoEnvioMs: AGORA - 6 * H };
  it('abre com 6 h exatas sem envio dentro da janela', () => {
    expect(filaVazia(base)).toBe(true);
    expect(filaVazia({ ...base, ultimoEnvioMs: AGORA - 6 * H + 1 })).toBe(false);
  });
  it('nunca envio: conta a partir da abertura da janela', () => {
    expect(filaVazia({ ...base, ultimoEnvioMs: null, janela: { inicioMs: AGORA - 5 * H } })).toBe(false);
    expect(filaVazia({ ...base, ultimoEnvioMs: null, janela: { inicioMs: AGORA - FILA_VAZIA_MS } })).toBe(true);
  });
  it('o silêncio da noite anterior não vale: janela abriu há 30 min', () => {
    expect(filaVazia({ ...base, ultimoEnvioMs: AGORA - 12 * H, janela: { inicioMs: AGORA - 30 * 60_000 } })).toBe(false);
  });
  it('não abre fora da janela, pausada por falhas/desligada nem com "Pausar todas"', () => {
    expect(filaVazia({ ...base, janela: null })).toBe(false);
    expect(filaVazia({ ...base, ligada: false })).toBe(false);
    expect(filaVazia({ ...base, pausadaGeral: true })).toBe(false);
  });
});

describe('ml_aprovados_parados', () => {
  const base = { gruposQueExigemAprovacao: 1, aprovadosAntigos: 2, enviosMlUltimas3h: 0, automacaoNaJanela: true };
  it('abre: aprovado antigo, nada do ML saindo, automação na janela', () => {
    expect(mlAprovadosParados(base)).toBe(true);
  });
  it('não abre sem grupo que exija aprovação, sem aprovado antigo, se o ML está saindo ou fora da janela', () => {
    expect(mlAprovadosParados({ ...base, gruposQueExigemAprovacao: 0 })).toBe(false);
    expect(mlAprovadosParados({ ...base, aprovadosAntigos: 0 })).toBe(false);
    expect(mlAprovadosParados({ ...base, enviosMlUltimas3h: 1 })).toBe(false);
    expect(mlAprovadosParados({ ...base, automacaoNaJanela: false })).toBe(false);
  });
});

describe('serieSeteDias', () => {
  it('devolve 7 pontos em ordem, hoje por último, dia sem envio = 0', () => {
    const s = serieSeteDias([], AGORA);
    expect(s).toHaveLength(7);
    expect(s.map((p) => p.dia)).toEqual(['2026-10-16', '2026-10-17', '2026-10-18', '2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22']);
    expect(s.every((p) => p.total === 0)).toBe(true);
    expect(s[6]!.rotulo).toBe('22/10');
  });
  it('fronteira de meia-noite BRT: 23:59:59 BRT é um dia, 00:00:00 BRT é o seguinte', () => {
    const s = serieSeteDias(['2026-10-22T02:59:59Z', '2026-10-22T03:00:00Z', '2026-10-22T03:00:01Z'], AGORA);
    expect(s[5]!).toMatchObject({ dia: '2026-10-21', total: 1 });
    expect(s[6]!).toMatchObject({ dia: '2026-10-22', total: 2 });
  });
  it('21:30 BRT já é 00:30 UTC do dia seguinte e continua no dia certo', () => {
    expect(diaBrt(Date.parse('2026-10-23T00:30:00Z'))).toBe('2026-10-22');
    expect(serieSeteDias(['2026-10-23T00:30:00Z'], AGORA)[6]!.total).toBe(1);
  });
  it('ignora fora dos 7 dias, futuro além de hoje e datas inválidas', () => {
    const s = serieSeteDias(['2026-10-15T20:00:00Z', '2026-10-23T12:00:00Z', 'lixo'], AGORA);
    expect(s.reduce((a, p) => a + p.total, 0)).toBe(0);
  });
  it('o dia mais antigo (6 dias atrás) entra', () => {
    expect(serieSeteDias(['2026-10-16T03:00:00Z'], AGORA)[0]!.total).toBe(1);
    expect(serieSeteDias(['2026-10-16T02:59:59Z'], AGORA)[0]!.total).toBe(0);
  });
});

describe('datasDosItensEnviados', () => {
  it('item com 2 destinos conta 1 (a data do primeiro envio); soma igual a contarItensEnviados', () => {
    const d = datasDosItensEnviados([
      { marketplace: 'shopee', external_id: '1', created_at: '2026-10-22T13:00:05Z' },
      { marketplace: 'shopee', external_id: '1', created_at: '2026-10-22T13:00:00Z' },
      { marketplace: 'shopee', external_id: '2', created_at: '2026-10-21T13:00:00Z' },
    ]);
    expect(d.sort()).toEqual(['2026-10-21T13:00:00Z', '2026-10-22T13:00:00Z']);
  });
});

describe('tela Avisos: ordem e link', () => {
  it('crítico, atenção, informação; dentro do nível, o mais novo primeiro; não muda o original', () => {
    const l = [
      { id: 1, level: 'info', created_at: '2026-10-22T10:00:00Z' },
      { id: 2, level: 'critico', created_at: '2026-10-20T10:00:00Z' },
      { id: 3, level: 'atencao', created_at: '2026-10-22T09:00:00Z' },
      { id: 4, level: 'critico', created_at: '2026-10-21T10:00:00Z' },
    ];
    expect(ordenarAvisos(l).map((a) => a.id)).toEqual([4, 2, 3, 1]);
    expect(l[0]!.id).toBe(1);
  });
  it('só caminho interno vira link', () => {
    expect(hrefInterno('/canais')).toBe('/canais');
    expect(hrefInterno('/automacoes?x=1')).toBe('/automacoes?x=1');
    for (const ruim of ['https://evil.com', 'javascript:alert(1)', '//evil.com', '/\\evil.com', 'canais', '', ' /canais', '/a\nb', null, undefined]) {
      expect(hrefInterno(ruim as never)).toBeNull();
    }
  });
});

describe('semDestinoEfetivo', () => {
  const g = (nome: string, telegramAtivo: boolean, whatsappAtivo: boolean) => ({ nome, telegramAtivo, whatsappAtivo });
  const auto = (extra: Partial<AutomacaoParaDestino> = {}): AutomacaoParaDestino => ({ ligada: true, sendWhatsapp: false, grupos: [g('Achadinhos', false, true)], ...extra });

  it('abre quando só há WhatsApp e a automação não envia no WhatsApp (o caso de 23/10), com o nome do grupo', () => {
    expect(semDestinoEfetivo([auto()])).toEqual({ abrir: true, grupo: 'Achadinhos' });
    expect(mensagemSemDestinoEfetivo('Achadinhos')).toContain('o grupo "Achadinhos" só tem destino de WhatsApp');
  });
  it('abre também quando o grupo não tem nenhum destino ativo', () => {
    expect(semDestinoEfetivo([auto({ grupos: [g('Vazio', false, false)], sendWhatsapp: true })]).abrir).toBe(true);
  });
  it('não abre com Telegram ativo, ou com WhatsApp ativo e "Enviar no WhatsApp" ligado', () => {
    expect(semDestinoEfetivo([auto({ grupos: [g('A', true, false)] })]).abrir).toBe(false);
    expect(semDestinoEfetivo([auto({ sendWhatsapp: true })]).abrir).toBe(false);
  });
  it('não abre com a automação desligada/pausada (ligada=false) nem sem grupos', () => {
    expect(semDestinoEfetivo([auto({ ligada: false })]).abrir).toBe(false);
    expect(semDestinoEfetivo([auto({ grupos: [] })]).abrir).toBe(false);
    expect(semDestinoEfetivo([]).abrir).toBe(false);
  });
  it('Mix: basta UM grupo com destino efetivo; sem nenhum, abre', () => {
    expect(semDestinoEfetivo([auto({ grupos: [g('A', false, true), g('B', true, false)] })]).abrir).toBe(false);
    expect(semDestinoEfetivo([auto({ grupos: [g('A', false, true), g('B', false, false)] })])).toEqual({ abrir: true, grupo: 'A' });
  });
  it('várias automações: uma boa não esconde a ruim', () => {
    expect(semDestinoEfetivo([auto({ grupos: [g('Bom', true, false)] }), auto({ grupos: [g('Ruim', false, true)] })])).toEqual({ abrir: true, grupo: 'Ruim' });
  });
});
