import { describe, expect, it } from 'vitest';
import { configDaAutomacao, monitorarWhatsapp, type DepsAgendador } from '../src/automacoes/agendador';
import { statusWhatsappPorConta, type Db } from '../src/db';
import { peakHoursDoGrupo } from '../src/dbGrupos';
import { A, B } from './cenario';
import { BancoFalso } from './bancoFalso';

const T0 = Date.parse('2026-11-30T12:00:00-03:00');

function banco() {
  const b = new BancoFalso();
  b.linhas('accounts').push({ id: A.conta }, { id: B.conta });
  return b;
}

// --- statusWhatsappPorConta (unitário) ---

describe('statusWhatsappPorConta', () => {
  it('retorna o status quando a conta existe', async () => {
    const b = banco();
    b.linhas('channel_whatsapp').push({ account_id: A.conta, instance_name: 'if-a', status: 'conectado' });
    const s = await statusWhatsappPorConta(b as unknown as Db, A.conta);
    expect(s).toBe('conectado');
  });

  it('retorna null quando a conta não tem WhatsApp', async () => {
    const b = banco();
    const s = await statusWhatsappPorConta(b as unknown as Db, A.conta);
    expect(s).toBeNull();
  });

  it('não vê linha de outra conta', async () => {
    const b = banco();
    b.linhas('channel_whatsapp').push({ account_id: B.conta, instance_name: 'if-b', status: 'conectado' });
    const s = await statusWhatsappPorConta(b as unknown as Db, A.conta);
    expect(s).toBeNull();
  });
});

// --- peakHoursDoGrupo (unitário) ---

describe('peakHoursDoGrupo', () => {
  it('retorna peak_hours do grupo', async () => {
    const b = banco();
    const gId = 'c0000000-0000-4000-a000-000000000001';
    b.linhas('dispatch_groups').push({ id: gId, account_id: A.conta, peak_hours: [9, 12, 18], active: true });
    const ph = await peakHoursDoGrupo(b as unknown as Db, A.conta, gId);
    expect(ph).toEqual([9, 12, 18]);
  });

  it('retorna null quando o grupo não existe', async () => {
    const b = banco();
    const ph = await peakHoursDoGrupo(b as unknown as Db, A.conta, 'c0000000-0000-4000-a000-000000000099');
    expect(ph).toBeNull();
  });

  it('não vê grupo de outra conta', async () => {
    const b = banco();
    const gId = 'c0000000-0000-4000-a000-000000000002';
    b.linhas('dispatch_groups').push({ id: gId, account_id: B.conta, peak_hours: [10], active: true });
    const ph = await peakHoursDoGrupo(b as unknown as Db, A.conta, gId);
    expect(ph).toBeNull();
  });
});

// --- monitorarWhatsapp com corteColunas ---

function montarMonitor(corteColunas: boolean) {
  const b = banco();
  b.linhas('automations').push(
    { id: 'a0000000-0000-4000-a000-000000000001', account_id: A.conta, dispatch_enabled: true, send_whatsapp: true, kind: 'grupo', interval_min: 60, window_start: '08:00', window_end: '22:00' },
  );
  b.linhas('channel_whatsapp').push({ account_id: A.conta, instance_name: 'if-a', status: 'desconectado' });
  const deps: Pick<DepsAgendador, 'db' | 'agora' | 'corteColunas'> = {
    db: b as unknown as Db,
    agora: () => T0,
    corteColunas,
  };
  return { b, deps };
}

describe('monitorarWhatsapp com corteColunas', () => {
  it('flag ligada: abre alerta quando WhatsApp desconectado', async () => {
    const { b, deps } = montarMonitor(true);
    await monitorarWhatsapp(deps);
    const alertas = b.linhas('alerts').filter((a) => a.code === 'wa_desconectado');
    expect(alertas).toHaveLength(1);
    expect(alertas[0]).toMatchObject({ account_id: A.conta, level: 'critico' });
  });

  it('flag ligada: resolve alerta quando WhatsApp reconecta', async () => {
    const { b, deps } = montarMonitor(true);
    await monitorarWhatsapp(deps);
    b.linhas('channel_whatsapp').find((l) => l.account_id === A.conta)!.status = 'conectado';
    await monitorarWhatsapp(deps);
    const abertos = b.linhas('alerts').filter((a) => a.code === 'wa_desconectado' && a.resolved_at == null);
    expect(abertos).toHaveLength(0);
  });

  it('flag desligada: mesmo comportamento (fallback)', async () => {
    const { b, deps } = montarMonitor(false);
    await monitorarWhatsapp(deps);
    const alertas = b.linhas('alerts').filter((a) => a.code === 'wa_desconectado');
    expect(alertas).toHaveLength(1);
  });

  it('flag ligada: consulta channel_whatsapp (não usa whatsappPorConta com select *)', async () => {
    const { b, deps } = montarMonitor(true);
    b.consultas.length = 0;
    await monitorarWhatsapp(deps);
    const consultas = b.consultas.filter((c) => c.tabela === 'channel_whatsapp');
    expect(consultas.length).toBeGreaterThanOrEqual(1);
    expect(consultas.every((c) => c.op === 'select')).toBe(true);
  });
});

// --- configDaAutomacao com corteColunas ---

describe('configDaAutomacao com corteColunas', () => {
  it('flag ligada: retorna peak_hours do grupo via peakHoursDoGrupo', async () => {
    const b = banco();
    const gId = 'c0000000-0000-4000-a000-000000000010';
    b.linhas('dispatch_groups').push({ id: gId, account_id: A.conta, peak_hours: [9, 15, 21], active: true });
    const a = { id: 'a0000000-0000-4000-a000-000000000010', account_id: A.conta, kind: 'grupo' as const, group_id: gId, interval_min: 60, window_start: '08:00', window_end: '22:00' };
    const cfg = await configDaAutomacao(b as unknown as Db, a as any, true);
    expect(cfg.horasGrupo).toEqual([9, 15, 21]);
  });

  it('flag desligada: retorna peak_hours via grupoDaConta (fallback)', async () => {
    const b = banco();
    const gId = 'c0000000-0000-4000-a000-000000000011';
    b.linhas('dispatch_groups').push({ id: gId, account_id: A.conta, peak_hours: [10, 14], active: true, name: 'Grupo teste' });
    const a = { id: 'a0000000-0000-4000-a000-000000000011', account_id: A.conta, kind: 'grupo' as const, group_id: gId, interval_min: 60, window_start: '08:00', window_end: '22:00' };
    const cfg = await configDaAutomacao(b as unknown as Db, a as any, false);
    expect(cfg.horasGrupo).toEqual([10, 14]);
  });

  it('automação sem grupo: retorna só o intervalo (flag irrelevante)', async () => {
    const b = banco();
    const a = { id: 'a0000000-0000-4000-a000-000000000012', account_id: A.conta, kind: 'manual' as const, group_id: null, interval_min: 30, window_start: '06:00', window_end: '23:00' };
    const cfg = await configDaAutomacao(b as unknown as Db, a as any, true);
    expect(cfg).toEqual({ intervaloMin: 30, janelaInicio: '06:00', janelaFim: '23:00' });
    expect(cfg.horasGrupo).toBeUndefined();
  });

  it('grupo inexistente: retorna horasGrupo vazio (flag ligada)', async () => {
    const b = banco();
    const a = { id: 'a0000000-0000-4000-a000-000000000013', account_id: A.conta, kind: 'grupo' as const, group_id: 'c0000000-0000-4000-a000-000000000099', interval_min: 60, window_start: '08:00', window_end: '22:00' };
    const cfg = await configDaAutomacao(b as unknown as Db, a as any, true);
    expect(cfg.horasGrupo).toEqual([]);
  });
});
