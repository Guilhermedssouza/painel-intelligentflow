import { describe, expect, it } from 'vitest';
import { interpretarEventoWa, mapearEstado, telefoneDoJid } from '../src/whatsapp/eventos';
import { QR_PNG } from './evolutionFalsa';

const INST = 'if-aaaaaaaa';
// Formato real da Evolution 2.3.7 (webhook.controller.ts + whatsapp.baileys.service.ts).
const evento = (event: string, data: unknown, instance = INST) => ({
  event,
  instance,
  data,
  destination: 'http://if-worker:3000/wa/webhook/x',
  date_time: '2026-10-07T12:00:00.000Z',
  sender: '5511999999999@s.whatsapp.net',
  server_url: 'http://localhost:8080',
  apikey: null,
});

describe('mapearEstado', () => {
  it('open/connecting/close da Evolution → conectado/conectando/desconectado', () => {
    expect(mapearEstado('open')).toBe('conectado');
    expect(mapearEstado('connecting')).toBe('conectando');
    expect(mapearEstado('close')).toBe('desconectado');
  });
  it('refused (limite de QR), inexistente ou desconhecido → desconectado', () => {
    expect(mapearEstado('refused')).toBe('desconectado');
    expect(mapearEstado(null)).toBe('desconectado');
    expect(mapearEstado('qualquer')).toBe('desconectado');
  });
});

describe('telefoneDoJid', () => {
  it('tira o @s.whatsapp.net e o :aparelho', () => {
    expect(telefoneDoJid('5511987654321@s.whatsapp.net')).toBe('5511987654321');
    expect(telefoneDoJid('5511987654321:12@s.whatsapp.net')).toBe('5511987654321');
    expect(telefoneDoJid('abc@lid')).toBeNull();
    expect(telefoneDoJid(undefined)).toBeNull();
  });
});

describe('QRCODE_UPDATED', () => {
  it('QR com imagem PNG e código de pareamento', () => {
    const a = interpretarEventoWa(evento('qrcode.updated', { qrcode: { instance: INST, pairingCode: 'WZYEH1YY', code: '2@x', base64: QR_PNG } }), INST);
    expect(a).toEqual({ tipo: 'qr', base64: QR_PNG, pairingCode: 'WZYEH1YY' });
  });

  it('QR sem código de pareamento (modo QR)', () => {
    const a = interpretarEventoWa(evento('qrcode.updated', { qrcode: { instance: INST, pairingCode: null, code: '2@x', base64: QR_PNG } }), INST);
    expect(a).toEqual({ tipo: 'qr', base64: QR_PNG, pairingCode: null });
  });

  it('aceita o nome do evento no formato de enum (QRCODE_UPDATED)', () => {
    expect(interpretarEventoWa(evento('QRCODE_UPDATED', { qrcode: { base64: QR_PNG } }), INST).tipo).toBe('qr');
  });

  it('limite de QR atingido (sem qrcode) → qr_esgotado', () => {
    const a = interpretarEventoWa(evento('qrcode.updated', { message: 'QR code limit reached, please login again', statusCode: 500 }), INST);
    expect(a).toEqual({ tipo: 'qr_esgotado' });
  });

  it('imagem que não é PNG em data URL não passa para o painel', () => {
    const a = interpretarEventoWa(evento('qrcode.updated', { qrcode: { base64: 'https://site-malicioso.invalid/x.png' } }), INST);
    expect(a.tipo).toBe('ignorar');
    const b = interpretarEventoWa(evento('qrcode.updated', { qrcode: { base64: 'data:image/png;base64,"><script>' } }), INST);
    expect(b.tipo).toBe('ignorar');
  });
});

describe('CONNECTION_UPDATE', () => {
  it('open → conectado com número, nome e foto', () => {
    const a = interpretarEventoWa(
      evento('connection.update', {
        instance: INST,
        wuid: '5511987654321@s.whatsapp.net',
        profileName: 'Ofertas BR',
        profilePictureUrl: 'https://pps.whatsapp.net/v/foto.jpg',
        state: 'open',
        statusReason: 200,
      }),
      INST,
    );
    expect(a).toEqual({ tipo: 'estado', status: 'conectado', telefone: '5511987654321', nome: 'Ofertas BR', foto: 'https://pps.whatsapp.net/v/foto.jpg' });
  });

  it('connecting → conectando', () => {
    const a = interpretarEventoWa(evento('connection.update', { instance: INST, state: 'connecting', statusReason: 200 }), INST);
    expect(a).toEqual({ tipo: 'estado', status: 'conectando', telefone: null, nome: null, foto: null });
  });

  it('close → desconectado', () => {
    const a = interpretarEventoWa(evento('connection.update', { instance: INST, state: 'close', statusReason: 401 }), INST);
    expect(a).toEqual({ tipo: 'estado', status: 'desconectado', telefone: null, nome: null, foto: null });
  });

  it('refused (limite de QR) → desconectado', () => {
    const a = interpretarEventoWa(evento('connection.update', { instance: INST, state: 'refused', statusReason: 428 }), INST);
    expect(a).toMatchObject({ tipo: 'estado', status: 'desconectado' });
  });

  it('foto que não é https é descartada', () => {
    const a = interpretarEventoWa(
      evento('connection.update', { instance: INST, state: 'open', wuid: '5511987654321@s.whatsapp.net', profilePictureUrl: 'javascript:alert(1)' }),
      INST,
    );
    expect(a).toMatchObject({ tipo: 'estado', foto: null });
  });
});

describe('instância de outra conta', () => {
  it('evento com o nome de outra instância → recusar', () => {
    expect(interpretarEventoWa(evento('connection.update', { instance: 'if-bbbbbbbb', state: 'open' }, 'if-bbbbbbbb'), INST)).toEqual({
      tipo: 'recusar',
      motivo: 'instância de outra conta',
    });
  });
  it('nome certo por fora mas outro dentro de data → recusar', () => {
    expect(interpretarEventoWa(evento('connection.update', { instance: 'if-bbbbbbbb', state: 'open' }), INST).tipo).toBe('recusar');
    expect(interpretarEventoWa(evento('qrcode.updated', { qrcode: { instance: 'if-bbbbbbbb', base64: QR_PNG } }), INST).tipo).toBe('recusar');
  });
  it('sem nome de instância → recusar', () => {
    expect(interpretarEventoWa({ event: 'connection.update', data: { state: 'open' } }, INST).tipo).toBe('recusar');
  });
});

describe('eventos não usados', () => {
  it('MESSAGES_UPSERT e outros → ignorar', () => {
    expect(interpretarEventoWa(evento('messages.upsert', { key: {} }), INST).tipo).toBe('ignorar');
    expect(interpretarEventoWa(null, INST).tipo).toBe('ignorar');
  });
});
