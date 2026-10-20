// HTTP dos adaptadores: timeout de 15 s por chamada e 1 nova tentativa só em erro de rede, timeout ou 5xx.
// 4xx não repete (a loja respondeu; repetir não muda nada e gasta limite de chamadas).

import { ErroMarketplace, type FetchFn } from './tipos';

export const TIMEOUT_MS = 15_000;

export interface OpcoesHttp {
  fetchFn?: FetchFn;
  timeoutMs?: number;
  /** Nome da loja para a mensagem de erro. */
  loja: string;
  /** Tentativas máximas (padrão 2). POST que cria algo no servidor usa 1: um timeout ambíguo pode ter criado o recurso. */
  tentativas?: number;
}

/**
 * Faz a chamada e devolve o JSON. `montar` é chamado a cada tentativa (a Shopee assina com o horário).
 * Lança ErroMarketplace('temporario') em rede/timeout/5xx depois da última tentativa.
 */
export async function chamarJson(montar: () => { url: string; init?: RequestInit }, o: OpcoesHttp): Promise<{ status: number; json: unknown }> {
  const fetchFn = o.fetchFn ?? fetch;
  let ultimo = '';
  for (let tentativa = 1; tentativa <= (o.tentativas ?? 2); tentativa++) {
    const { url, init } = montar();
    let r: Response;
    try {
      r = await fetchFn(url, { ...init, signal: AbortSignal.timeout(o.timeoutMs ?? TIMEOUT_MS) });
    } catch (e) {
      const nome = (e as Error)?.name;
      ultimo = nome === 'TimeoutError' || nome === 'AbortError' ? 'timeout' : 'rede';
      continue;
    }
    if (r.status >= 500) {
      ultimo = `HTTP ${r.status}`;
      await r.body?.cancel().catch(() => undefined);
      continue;
    }
    const json = await r.json().catch(() => null);
    return { status: r.status, json };
  }
  const motivo = ultimo === 'timeout' ? 'não respondeu em 15 s' : ultimo === 'rede' ? 'está inalcançável (erro de rede)' : `está com erro no servidor (${ultimo})`;
  throw new ErroMarketplace(`A ${o.loja} ${motivo}. Tente de novo em alguns minutos.`, 'temporario', ultimo);
}
