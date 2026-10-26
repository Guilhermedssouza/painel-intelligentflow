import { describe, expect, it } from 'vitest';
import {
  AGENDAMENTO_MAX_MS,
  INTERVALO_MIN_WHATSAPP,
  INTERVALO_TRANSMISSAO,
  LIMITE_TEXTO_TRANSMISSAO,
  destinosDaTransmissao,
  statusFinalTransmissao,
  textoTransmissaoTelegram,
  textoTransmissaoWhatsapp,
  validarTransmissao,
} from '../src';

const D1 = 'da000000-0000-4000-a000-000000000001';
const D2 = 'da000000-0000-4000-a000-000000000002';
const OUTRA = 'db000000-0000-4000-a000-000000000009';
const W1 = 'dc000000-0000-4000-a000-000000000001';
const AGORA = Date.parse('2026-10-26T12:00:00Z');
const ctx = { destinosTelegramAtivos: new Set([D1, D2]), agoraMs: AGORA };

describe('validarTransmissao', () => {
  it('mínimo válido: texto; destinos vazio = todos; envia agora; intervalo padrão', () => {
    expect(validarTransmissao({ text: '  Cupom relâmpago!\r\nCorre  ' }, ctx)).toEqual({
      ok: true,
      dados: { text: 'Cupom relâmpago!\nCorre', destination_ids: [], scheduled_at: null, interval_seconds: INTERVALO_TRANSMISSAO.padrao },
    });
  });

  it('texto vazio ou longo demais', () => {
    expect(validarTransmissao({ text: '   ' }, ctx)).toMatchObject({ ok: false, erros: ['Escreva a mensagem.'] });
    const r = validarTransmissao({ text: 'x'.repeat(LIMITE_TEXTO_TRANSMISSAO + 1) }, ctx);
    expect(r.ok).toBe(false);
    expect(validarTransmissao({ text: 'x'.repeat(LIMITE_TEXTO_TRANSMISSAO) }, ctx).ok).toBe(true);
  });

  it('destino de outra conta, inativo ou formato errado é recusado; repetido conta uma vez', () => {
    expect(validarTransmissao({ text: 'oi', destination_ids: [OUTRA] }, ctx).ok).toBe(false);
    expect(validarTransmissao({ text: 'oi', destination_ids: ['abc'] }, ctx).ok).toBe(false);
    expect(validarTransmissao({ text: 'oi', destination_ids: 'D1' }, ctx).ok).toBe(false);
    expect(validarTransmissao({ text: 'oi', destination_ids: [D1, D1] }, ctx)).toMatchObject({ ok: true, dados: { destination_ids: [D1] } });
  });

  it('sem nenhum destino ativo (nem Telegram nem WhatsApp): erro claro', () => {
    const r = validarTransmissao({ text: 'oi' }, { destinosTelegramAtivos: new Set(), agoraMs: AGORA });
    expect(r).toMatchObject({ ok: false });
    expect(r.ok ? [] : r.erros.join(' ')).toMatch(/Nenhum destino ativo/);
    // Só WhatsApp na conta: vale
    expect(validarTransmissao({ text: 'oi' }, { destinosTelegramAtivos: new Set(), destinosWhatsappAtivos: new Set([W1]), agoraMs: AGORA }).ok).toBe(true);
  });

  it('WhatsApp: aceita grupo da conta; intervalo mínimo e padrão sobem para 30 s quando algum grupo WA recebe', () => {
    const c = { ...ctx, destinosWhatsappAtivos: new Set([W1]) };
    // Lista vazia = todos, inclusive o grupo WA → padrão 30
    expect(validarTransmissao({ text: 'oi' }, c)).toMatchObject({ ok: true, dados: { interval_seconds: INTERVALO_MIN_WHATSAPP } });
    expect(validarTransmissao({ text: 'oi', destination_ids: [W1] }, c).ok).toBe(true);
    expect(validarTransmissao({ text: 'oi', destination_ids: [W1], interval_seconds: 29 }, c)).toMatchObject({ ok: false, erros: [expect.stringMatching(/WhatsApp.*30/)] });
    expect(validarTransmissao({ text: 'oi', interval_seconds: 10 }, c).ok).toBe(false); // todos inclui o WA
    // Só Telegram escolhido: continua valendo o mínimo de 5 s
    expect(validarTransmissao({ text: 'oi', destination_ids: [D1], interval_seconds: 5 }, c)).toMatchObject({ ok: true, dados: { interval_seconds: 5 } });
    expect(validarTransmissao({ text: 'oi', destination_ids: [D1] }, c)).toMatchObject({ ok: true, dados: { interval_seconds: INTERVALO_TRANSMISSAO.padrao } });
    // Grupo WA de outra conta não está no conjunto
    expect(validarTransmissao({ text: 'oi', destination_ids: [OUTRA] }, c).ok).toBe(false);
  });

  it('texto do WhatsApp sai como digitado (sem escape de HTML)', () => {
    expect(textoTransmissaoWhatsapp('*Cupom* <RELAMPAGO> & frete')).toBe('*Cupom* <RELAMPAGO> & frete');
  });

  it('intervalo: inteiro dentro dos limites', () => {
    expect(validarTransmissao({ text: 'oi', interval_seconds: INTERVALO_TRANSMISSAO.min }, ctx).ok).toBe(true);
    expect(validarTransmissao({ text: 'oi', interval_seconds: INTERVALO_TRANSMISSAO.max }, ctx).ok).toBe(true);
    expect(validarTransmissao({ text: 'oi', interval_seconds: INTERVALO_TRANSMISSAO.min - 1 }, ctx).ok).toBe(false);
    expect(validarTransmissao({ text: 'oi', interval_seconds: INTERVALO_TRANSMISSAO.max + 1 }, ctx).ok).toBe(false);
    expect(validarTransmissao({ text: 'oi', interval_seconds: 10.5 }, ctx).ok).toBe(false);
  });

  it('agendamento: pelo menos 1 min à frente e no máximo 30 dias; guarda em ISO', () => {
    expect(validarTransmissao({ text: 'oi', scheduled_at: new Date(AGORA + 30_000).toISOString() }, ctx).ok).toBe(false);
    expect(validarTransmissao({ text: 'oi', scheduled_at: new Date(AGORA - 3_600_000).toISOString() }, ctx).ok).toBe(false);
    expect(validarTransmissao({ text: 'oi', scheduled_at: new Date(AGORA + AGENDAMENTO_MAX_MS + 60_000).toISOString() }, ctx).ok).toBe(false);
    expect(validarTransmissao({ text: 'oi', scheduled_at: 'amanhã' }, ctx).ok).toBe(false);
    expect(validarTransmissao({ text: 'oi', scheduled_at: '2026-10-26T18:30:00-03:00' }, ctx)).toMatchObject({
      ok: true,
      dados: { scheduled_at: '2026-10-26T21:30:00.000Z' },
    });
    expect(validarTransmissao({ text: 'oi', scheduled_at: '' }, ctx)).toMatchObject({ ok: true, dados: { scheduled_at: null } });
  });
});

describe('texto e destinos', () => {
  it('texto do Telegram é escapado (nunca vira HTML)', () => {
    expect(textoTransmissaoTelegram('<b>oi</b> & <a href="x">link</a>')).toBe('&lt;b&gt;oi&lt;/b&gt; &amp; &lt;a href="x"&gt;link&lt;/a&gt;');
  });

  it('lista vazia = todos os ativos; senão só os escolhidos que continuam ativos, na ordem dos ativos', () => {
    const ativos = [{ id: D1 }, { id: D2 }];
    expect(destinosDaTransmissao([], ativos)).toEqual(ativos);
    expect(destinosDaTransmissao([D2, OUTRA], ativos)).toEqual([{ id: D2 }]);
    expect(destinosDaTransmissao([OUTRA], ativos)).toEqual([]);
  });

  it('status final: algum enviado = concluída; nenhum = falhou', () => {
    expect(statusFinalTransmissao([{ ok: false }, { ok: true }])).toBe('concluida');
    expect(statusFinalTransmissao([{ ok: false }])).toBe('falhou');
    expect(statusFinalTransmissao([])).toBe('falhou');
  });
});
