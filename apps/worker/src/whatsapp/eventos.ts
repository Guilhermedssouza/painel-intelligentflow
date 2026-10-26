// Interpreta os eventos do webhook da Evolution (v2.3.7, webhookByEvents false, base64 false).
// Formato (src/api/integrations/event/webhook/webhook.controller.ts da tag):
//   { event: "qrcode.updated" | "connection.update", instance: "if-xxxxxxxx", data: {...}, date_time, sender, server_url, apikey }
// - qrcode.updated → data.qrcode = { instance, pairingCode, code, base64 }
//   (limite de QR atingido → data = { message, statusCode }, sem qrcode)
// - connection.update → data = { instance, state: open|connecting|close|refused, statusReason, wuid?, profileName?, profilePictureUrl? }
// - group-participants.update → data = { id: "<grupo>@g.us", author, action, participants, participantsData? }
//   (formato e cuidados em packages/core/src/monitoramento.ts)

import { interpretarParticipantes, type EventoParticipantes } from '@intelligentflow/core';

export type StatusWa = 'conectado' | 'conectando' | 'desconectado';

/** Estado da Evolution → status gravado em channel_whatsapp (o painel mostra em caixa alta). */
export function mapearEstado(estado: string | null | undefined): StatusWa {
  if (estado === 'open') return 'conectado';
  if (estado === 'connecting') return 'conectando';
  return 'desconectado'; // close, refused (limite de QR), inexistente
}

export type AcaoWa =
  | { tipo: 'qr'; base64: string | null; pairingCode: string | null }
  | { tipo: 'qr_esgotado' }
  | { tipo: 'estado'; status: StatusWa; telefone: string | null; nome: string | null; foto: string | null }
  | { tipo: 'participantes'; evento: EventoParticipantes }
  | { tipo: 'ignorar'; motivo: string }
  | { tipo: 'recusar'; motivo: string };

const PREFIXO_QR = 'data:image/png;base64,';

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** "5511999999999@s.whatsapp.net" (ou com ":12" do aparelho) → "5511999999999". */
export function telefoneDoJid(jid: unknown): string | null {
  const t = texto(jid);
  if (!t) return null;
  const n = t.split('@')[0]!.split(':')[0]!;
  return /^\d{8,15}$/.test(n) ? n : null;
}

/**
 * Evento → ação. `instanciaEsperada` é o nome da instância da conta da URL (vindo do banco):
 * evento de outra instância é recusado, mesmo com o segredo certo.
 */
export function interpretarEventoWa(corpo: unknown, instanciaEsperada: string): AcaoWa {
  if (!corpo || typeof corpo !== 'object') return { tipo: 'ignorar', motivo: 'corpo inválido' };
  const c = corpo as { event?: unknown; instance?: unknown; data?: unknown };
  if (c.instance !== instanciaEsperada) return { tipo: 'recusar', motivo: 'instância de outra conta' };
  const evento = typeof c.event === 'string' ? c.event.replace(/[.-]/g, '_').toUpperCase() : '';
  const data = (c.data && typeof c.data === 'object' ? c.data : {}) as Record<string, unknown>;

  if (evento === 'QRCODE_UPDATED') {
    const qr = data.qrcode as { base64?: unknown; pairingCode?: unknown; instance?: unknown } | undefined;
    if (!qr || typeof qr !== 'object') return { tipo: 'qr_esgotado' };
    if (qr.instance !== undefined && qr.instance !== instanciaEsperada) return { tipo: 'recusar', motivo: 'instância de outra conta' };
    const b64 = texto(qr.base64);
    // Só aceita PNG em data URL: o painel põe isso direto num <img>.
    const base64 = b64 && b64.startsWith(PREFIXO_QR) && /^[A-Za-z0-9+/=]+$/.test(b64.slice(PREFIXO_QR.length)) ? b64 : null;
    const codigo = texto(qr.pairingCode);
    const pairingCode = codigo && /^[A-Z0-9-]{4,16}$/i.test(codigo) ? codigo : null;
    if (!base64 && !pairingCode) return { tipo: 'ignorar', motivo: 'QR sem imagem nem código' };
    return { tipo: 'qr', base64, pairingCode };
  }

  if (evento === 'CONNECTION_UPDATE') {
    if (data.instance !== undefined && data.instance !== instanciaEsperada) return { tipo: 'recusar', motivo: 'instância de outra conta' };
    const estado = texto(data.state);
    if (!estado) return { tipo: 'ignorar', motivo: 'connection.update sem state' };
    const status = mapearEstado(estado);
    const foto = texto(data.profilePictureUrl);
    return {
      tipo: 'estado',
      status,
      telefone: status === 'conectado' ? telefoneDoJid(data.wuid) : null,
      nome: status === 'conectado' ? texto(data.profileName) : null,
      foto: status === 'conectado' && foto && /^https:\/\//.test(foto) ? foto : null,
    };
  }

  if (evento === 'GROUP_PARTICIPANTS_UPDATE') {
    const ev = interpretarParticipantes(data);
    return ev ? { tipo: 'participantes', evento: ev } : { tipo: 'ignorar', motivo: 'group-participants.update em formato inesperado ou ação não usada' };
  }

  return { tipo: 'ignorar', motivo: `evento ${evento || 'sem nome'} não usado` };
}
