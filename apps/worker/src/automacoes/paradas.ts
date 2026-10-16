// Rodadas em andamento neste processo e o sinal para pará-las na hora ("Pausar todas", desligar a automação).
// O sinal acorda a espera entre posts; a rodada confere o banco antes de cada post (vale também entre processos).

export class Paradas {
  private rodando = new Map<string, Map<string, AbortController>>();

  registrar(contaId: string, automacaoId: string): AbortSignal {
    const c = new AbortController();
    const daConta = this.rodando.get(contaId) ?? new Map<string, AbortController>();
    daConta.set(automacaoId, c);
    this.rodando.set(contaId, daConta);
    return c.signal;
  }

  remover(contaId: string, automacaoId: string, sinal: AbortSignal): void {
    const daConta = this.rodando.get(contaId);
    if (daConta?.get(automacaoId)?.signal === sinal) daConta.delete(automacaoId);
    if (daConta && !daConta.size) this.rodando.delete(contaId);
  }

  /** Para uma rodada (desligou a automação). */
  parar(contaId: string, automacaoId: string, motivo: string): boolean {
    const c = this.rodando.get(contaId)?.get(automacaoId);
    c?.abort(motivo);
    return !!c;
  }

  /** "Pausar todas": para todas as rodadas da conta. Devolve quantas foram paradas. */
  pararConta(contaId: string, motivo: string): number {
    const daConta = this.rodando.get(contaId);
    for (const c of daConta?.values() ?? []) c.abort(motivo);
    return daConta?.size ?? 0;
  }

  emAndamento(contaId: string): string[] {
    return [...(this.rodando.get(contaId)?.keys() ?? [])];
  }
}

/** Espera de verdade entre posts, que termina antes se a rodada for parada. */
export function esperarComParada(ms: number, sinal: AbortSignal): Promise<void> {
  return new Promise((ok) => {
    if (sinal.aborted) return ok();
    const t = setTimeout(fim, ms);
    function fim() {
      clearTimeout(t);
      sinal.removeEventListener('abort', fim);
      ok();
    }
    sinal.addEventListener('abort', fim, { once: true });
  });
}
