// Link curto do Disparar (Shopee e AliExpress): segue o redirecionamento SÓ para os hosts abaixo, no máximo 2 saltos, sem
// seguir sozinho (`redirect: 'manual'`, para olhar cada `Location`), com prazo total de 5 s. O endereço final precisa passar em
// `identificarProduto` (host e formato permitidos); qualquer outro destino é "ainda não suportado".
// NÃO CONFIRMADO ao vivo: se `s.shopee.com.br` e `a.aliexpress.com` respondem com `Location` (podem redirecionar por
// JavaScript). Se não responderem, o resultado é "sem_location" e o Disparar segue recusando o link curto.
// Nunca registra o endereço completo no log (pode trazer identificadores do afiliado): só o host e o motivo.

import { identificarProduto } from '@intelligentflow/core';
import { log } from '../log';

/** Únicos hosts que o servidor aceita ABRIR (e seguir). Qualquer outro host nunca recebe uma requisição. */
export const HOSTS_LINK_CURTO: readonly string[] = ['s.shopee.com.br', 'a.aliexpress.com'];
export const MAX_SALTOS = 2;
export const PRAZO_LINK_CURTO_MS = 5_000;

export type MotivoFalhaLink = 'destino' | 'loop' | 'saltos' | 'sem_location' | 'timeout' | 'rede';

export type ResultadoLinkCurto = { ok: true; url: string } | { ok: false; motivo: MotivoFalhaLink };

export const ehHostDeLinkCurto = (host: string): boolean => HOSTS_LINK_CURTO.includes(host.toLowerCase());

/** `true` quando o endereço é de um host que sabemos resolver (https obrigatório). */
export function ehLinkCurtoResolvivel(entrada: string): boolean {
  try {
    const u = new URL(entrada.trim());
    return u.protocol === 'https:' && ehHostDeLinkCurto(u.hostname);
  } catch {
    return false;
  }
}

export async function resolverLinkCurto(entrada: string, o: { fetchFn?: typeof fetch; prazoMs?: number } = {}): Promise<ResultadoLinkCurto> {
  const fetchFn = o.fetchFn ?? fetch;
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), o.prazoMs ?? PRAZO_LINK_CURTO_MS);
  const visitados = new Set<string>();
  let atual: URL;
  try {
    atual = new URL(entrada.trim());
  } catch {
    return { ok: false, motivo: 'destino' };
  }
  if (atual.protocol !== 'https:' || !ehHostDeLinkCurto(atual.hostname)) return { ok: false, motivo: 'destino' };
  visitados.add(atual.href);
  try {
    for (let salto = 0; salto < MAX_SALTOS; salto++) {
      let resposta: Response;
      try {
        // Sem corpo, sem cookie, sem credencial: é um GET anônimo a um host da lista.
        resposta = await fetchFn(atual.href, { method: 'GET', redirect: 'manual', signal: controle.signal, headers: { accept: 'text/html', 'user-agent': 'Mozilla/5.0 (compatible; IntelligentFlow)' } });
      } catch {
        const motivo: MotivoFalhaLink = controle.signal.aborted ? 'timeout' : 'rede';
        log.aviso(`[manual] link curto: ${motivo} em ${atual.hostname}`);
        return { ok: false, motivo };
      }
      void resposta.body?.cancel().catch(() => undefined);
      const local = resposta.status >= 300 && resposta.status < 400 ? resposta.headers.get('location') : null;
      if (!local) {
        log.aviso(`[manual] link curto: sem Location (HTTP ${resposta.status}) em ${atual.hostname}`);
        return { ok: false, motivo: 'sem_location' };
      }
      let proximo: URL;
      try {
        proximo = new URL(local, atual);
      } catch {
        return { ok: false, motivo: 'destino' };
      }
      if (proximo.protocol !== 'https:') return { ok: false, motivo: 'destino' };
      // Chegou numa página de produto permitida? Acabou.
      if (identificarProduto(proximo.href).ok) return { ok: true, url: proximo.href };
      // Só continua se o próximo salto também for um host da lista; qualquer outro destino é recusado SEM abrir.
      if (!ehHostDeLinkCurto(proximo.hostname)) {
        log.aviso(`[manual] link curto: destino fora da lista (${proximo.hostname})`);
        return { ok: false, motivo: 'destino' };
      }
      if (visitados.has(proximo.href)) return { ok: false, motivo: 'loop' };
      visitados.add(proximo.href);
      atual = proximo;
    }
    return { ok: false, motivo: 'saltos' };
  } finally {
    clearTimeout(relogio);
  }
}
