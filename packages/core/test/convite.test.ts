import { describe, expect, it } from 'vitest';
import { INTERVALO_CONVITE, LIMITE_MENSAGEM_CONVITE, linkConviteValido, montarMensagemConvite, vagaConvite, validarConvite } from '../src';

const G1 = 'dc000000-0000-4000-a000-000000000001';
const G2 = 'dc000000-0000-4000-a000-000000000002';
const OUTRA = 'dd000000-0000-4000-a000-000000000009';
const ctx = { gruposWhatsappAtivos: new Set([G1, G2]) };
const base = { active: true, destination_ids: [G1], message: 'Entra aí: {link}', hours: [12, 19] };

describe('validarConvite', () => {
  it('válido: normaliza horas (únicas, em ordem) e usa o intervalo padrão', () => {
    expect(validarConvite({ ...base, hours: [19, 12, 19], message: '  Oi\r\n{link}  ' }, ctx)).toEqual({
      ok: true,
      dados: { active: true, destination_ids: [G1], message: 'Oi\n{link}', image_url: null, interval_seconds: INTERVALO_CONVITE.padrao, hours: [12, 19] },
    });
  });

  it('sem {link}, vazia ou longa demais: erro', () => {
    expect(validarConvite({ ...base, message: 'sem a tag' }, ctx)).toMatchObject({ ok: false, erros: [expect.stringMatching(/\{link\}/)] });
    expect(validarConvite({ ...base, message: '  ' }, ctx).ok).toBe(false);
    expect(validarConvite({ ...base, message: '{link}' + 'x'.repeat(LIMITE_MENSAGEM_CONVITE) }, ctx).ok).toBe(false);
  });

  it('ligado exige grupo e horário; desligado salva sem eles', () => {
    expect(validarConvite({ ...base, destination_ids: [] }, ctx).ok).toBe(false);
    expect(validarConvite({ ...base, hours: [] }, ctx).ok).toBe(false);
    expect(validarConvite({ ...base, active: false, destination_ids: [], hours: [] }, ctx)).toMatchObject({ ok: true, dados: { active: false } });
  });

  it('grupo de outra conta, inativo ou formato errado: recusado', () => {
    expect(validarConvite({ ...base, destination_ids: [OUTRA] }, ctx).ok).toBe(false);
    expect(validarConvite({ ...base, active: false, destination_ids: [OUTRA] }, ctx).ok).toBe(false);
    expect(validarConvite({ ...base, destination_ids: ['abc'] }, ctx).ok).toBe(false);
  });

  it('horas fora de 0–23 ou não inteiras: recusadas', () => {
    expect(validarConvite({ ...base, hours: [24] }, ctx).ok).toBe(false);
    expect(validarConvite({ ...base, hours: [-1] }, ctx).ok).toBe(false);
    expect(validarConvite({ ...base, hours: [12.5] }, ctx).ok).toBe(false);
    expect(validarConvite({ ...base, hours: [0, 23] }, ctx).ok).toBe(true);
  });

  it('intervalo dentro dos limites', () => {
    expect(validarConvite({ ...base, interval_seconds: INTERVALO_CONVITE.min - 1 }, ctx).ok).toBe(false);
    expect(validarConvite({ ...base, interval_seconds: INTERVALO_CONVITE.max + 1 }, ctx).ok).toBe(false);
    expect(validarConvite({ ...base, interval_seconds: 45 }, ctx)).toMatchObject({ ok: true, dados: { interval_seconds: 45 } });
  });

  it('imagem só https', () => {
    expect(validarConvite({ ...base, image_url: 'http://x.com/a.jpg' }, ctx).ok).toBe(false);
    expect(validarConvite({ ...base, image_url: 'javascript:alert(1)' }, ctx).ok).toBe(false);
    expect(validarConvite({ ...base, image_url: 'https://x.com/a.jpg' }, ctx)).toMatchObject({ ok: true, dados: { image_url: 'https://x.com/a.jpg' } });
  });
});

describe('mensagem e link', () => {
  it('troca toda ocorrência de {link}', () => {
    expect(montarMensagemConvite('A {link} B {link}', 'https://chat.whatsapp.com/X')).toBe('A https://chat.whatsapp.com/X B https://chat.whatsapp.com/X');
  });

  it('só aceita o link oficial de convite', () => {
    expect(linkConviteValido('https://chat.whatsapp.com/AbCdEfGhIjKlMnOpQrStUv')).toBe('https://chat.whatsapp.com/AbCdEfGhIjKlMnOpQrStUv');
    expect(linkConviteValido('https://chat.whatsapp.com.evil.com/AbCdEfGhIjKlMnOpQrStUv')).toBeNull();
    expect(linkConviteValido('http://chat.whatsapp.com/AbCdEfGhIjKlMnOpQrStUv')).toBeNull();
    expect(linkConviteValido('https://chat.whatsapp.com/curto')).toBeNull();
    expect(linkConviteValido(null)).toBeNull();
  });
});

describe('vagaConvite (hora de Brasília)', () => {
  it('hora marcada → vaga AAAA-MM-DDTHH em BRT; não marcada → null', () => {
    // 15:05 UTC = 12:05 em Brasília
    expect(vagaConvite([12, 19], Date.parse('2026-10-26T15:05:00Z'))).toBe('2026-10-26T12');
    expect(vagaConvite([12, 19], Date.parse('2026-10-26T16:05:00Z'))).toBeNull();
  });

  it('virada do dia em Brasília: 02:30 UTC é 23:30 do dia anterior', () => {
    expect(vagaConvite([23], Date.parse('2026-10-27T02:30:00Z'))).toBe('2026-10-26T23');
    expect(vagaConvite([0], Date.parse('2026-10-27T03:10:00Z'))).toBe('2026-10-27T00');
  });
});
