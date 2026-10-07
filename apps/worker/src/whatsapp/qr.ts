// Último QR / código de pareamento de cada conta, em memória do processo (um worker só).
// Chega pelo webhook QRCODE_UPDATED (a Evolution gera um QR novo a cada ~20–45 s) e pelas
// respostas de instance/create e instance/connect. O painel lê por POST /wa/estado.
// Vale 60 s: QR mais velho que isso o WhatsApp já recusa.

export interface QrGuardado {
  base64: string | null;
  pairingCode: string | null;
  em: number;
}

export class CacheQr {
  private qrs = new Map<string, QrGuardado>();
  constructor(private readonly validadeMs = 60_000) {}

  guardar(contaId: string, qr: { base64: string | null; pairingCode: string | null }, agora: number): void {
    const antes = this.qrs.get(contaId);
    // O webhook do QR pode chegar sem o código de pareamento (vem 1 s depois): mantém o último código.
    const pairingCode = qr.pairingCode ?? (antes && agora - antes.em < this.validadeMs ? antes.pairingCode : null);
    this.qrs.set(contaId, { base64: qr.base64 ?? null, pairingCode, em: agora });
    if (this.qrs.size > 10_000) this.qrs.clear();
  }

  ler(contaId: string, agora: number): QrGuardado | null {
    const q = this.qrs.get(contaId);
    if (!q) return null;
    if (agora - q.em > this.validadeMs) {
      this.qrs.delete(contaId);
      return null;
    }
    return q;
  }

  limpar(contaId: string): void {
    this.qrs.delete(contaId);
  }
}
