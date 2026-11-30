import { describe, expect, it } from 'vitest';
import { lerConfig, lerFlagOtimizacao } from '../src/config';

const BASE = {
  SUPABASE_URL: 'https://x.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'k',
  CREDENTIALS_KEY: Buffer.alloc(32, 1).toString('base64'),
  PUBLIC_API_URL: 'https://api.exemplo.invalid/',
};

describe('lerConfig — WhatsApp', () => {
  it('sem EVOLUTION_API_KEY o worker sobe igual (WhatsApp desligado, Telegram segue)', () => {
    const c = lerConfig({ ...BASE });
    expect(c.evolution).toBeUndefined();
    expect(c.urlWebhookWa).toBe('http://if-worker:3000');
  });

  it('com a chave, usa http://evolution:8080 por padrão', () => {
    expect(lerConfig({ ...BASE, EVOLUTION_API_KEY: 'abc' }).evolution).toEqual({ url: 'http://evolution:8080', apiKey: 'abc' });
    expect(lerConfig({ ...BASE, EVOLUTION_API_KEY: 'abc', EVOLUTION_URL: 'http://outra:9090/' }).evolution?.url).toBe('http://outra:9090');
  });
});

describe('lerConfig — coleta do Mercado Livre', () => {
  it('padrão 12 h; ML_COLETA_INTERVALO_HORAS ajusta; valor inválido volta ao padrão', () => {
    expect(lerConfig({ ...BASE }).mlColetaIntervaloHoras).toBe(12);
    expect(lerConfig({ ...BASE, ML_COLETA_INTERVALO_HORAS: '24' }).mlColetaIntervaloHoras).toBe(24);
    expect(lerConfig({ ...BASE, ML_COLETA_INTERVALO_HORAS: '0.5' }).mlColetaIntervaloHoras).toBe(0.5);
    for (const ruim of ['0', '-3', 'abc', '']) expect(lerConfig({ ...BASE, ML_COLETA_INTERVALO_HORAS: ruim }).mlColetaIntervaloHoras).toBe(12);
  });
});

describe('lerConfig — licenças de acesso (item 4a)', () => {
  it('sem LICENSE_HMAC_KEY o worker sobe igual (licenças desligadas)', () => {
    expect(lerConfig({ ...BASE }).licencaChave).toBeUndefined();
    expect(lerConfig({ ...BASE, LICENSE_HMAC_KEY: '   ' }).licencaChave).toBeUndefined();
  });
  it('chave de 32 caracteres ou mais é aceita; mais curta derruba o boot com a explicação', () => {
    const boa = 'a'.repeat(32);
    expect(lerConfig({ ...BASE, LICENSE_HMAC_KEY: boa }).licencaChave).toBe(boa);
    expect(() => lerConfig({ ...BASE, LICENSE_HMAC_KEY: 'a'.repeat(31) })).toThrow(/LICENSE_HMAC_KEY curta demais/);
  });
});

describe('lerFlagOtimizacao — padrão desligado, valor inválido = false', () => {
  it('vazio, 0, false, nao, não, off → false', () => {
    for (const v of [undefined, '', '0', 'false', 'nao', 'não', 'off']) expect(lerFlagOtimizacao(v, 'TESTE')).toBe(false);
  });
  it('1, true, sim, on → true', () => {
    for (const v of ['1', 'true', 'sim', 'on']) expect(lerFlagOtimizacao(v, 'TESTE')).toBe(true);
  });
  it('valor não reconhecido → false (diferente de lerFlag que trata como true)', () => {
    expect(lerFlagOtimizacao('banana', 'TESTE')).toBe(false);
    expect(lerFlagOtimizacao('YES', 'TESTE')).toBe(false);
  });
  it('CORTE_AVISOS_DIFERENCA lida por lerConfig', () => {
    expect(lerConfig({ ...BASE }).corteAvisosDiferenca).toBe(false);
    expect(lerConfig({ ...BASE, CORTE_AVISOS_DIFERENCA: '1' }).corteAvisosDiferenca).toBe(true);
    expect(lerConfig({ ...BASE, CORTE_AVISOS_DIFERENCA: 'banana' }).corteAvisosDiferenca).toBe(false);
  });
});
