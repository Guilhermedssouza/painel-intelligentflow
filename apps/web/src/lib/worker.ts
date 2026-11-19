import { supabase } from './supabase';

const base = (import.meta.env.VITE_WORKER_URL as string | undefined)?.replace(/\/+$/, '');

/** true quando VITE_WORKER_URL não foi definida (ex.: Netlify sem a variável). */
export const workerNaoConfigurado = !base;

export type RespostaWorker<T = object> = ({ ok: true } & T) | { ok: false; erro: string };

/**
 * Chama uma rota PÚBLICA do worker (sem token): cadastro por licença. Nunca lança.
 */
export async function chamarWorkerPublico<T = object>(caminho: string, corpo: unknown): Promise<RespostaWorker<T>> {
  if (!base) return { ok: false, erro: 'O endereço do worker (VITE_WORKER_URL) não está configurado no painel.' };
  try {
    const r = await fetch(`${base}${caminho}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
    const json = (await r.json().catch(() => null)) as RespostaWorker<T> | null;
    if (json && typeof json.ok === 'boolean') return json;
    return { ok: false, erro: `O worker respondeu de um jeito inesperado (HTTP ${r.status}).` };
  } catch {
    return { ok: false, erro: 'Não consegui falar com o worker. Ele está no ar? Tente de novo em instantes.' };
  }
}

/**
 * Chama o worker (https://api.intelligentflow.app.br) com o access_token do Supabase.
 * O worker descobre a conta pelo token; o painel nunca manda account_id.
 * Nunca lança: erro de rede vira { ok: false, erro }.
 */
export async function chamarWorker<T = object>(caminho: string, corpo?: unknown, metodo: 'GET' | 'POST' | 'DELETE' = 'POST'): Promise<RespostaWorker<T>> {
  if (!base) return { ok: false, erro: 'O endereço do worker (VITE_WORKER_URL) não está configurado no painel.' };
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { ok: false, erro: 'Sua sessão expirou. Entre de novo.' };
  try {
    const r = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: { authorization: `Bearer ${token}`, ...(corpo !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
    });
    const json = (await r.json().catch(() => null)) as RespostaWorker<T> | null;
    if (json && typeof json.ok === 'boolean') return json;
    return { ok: false, erro: `O worker respondeu de um jeito inesperado (HTTP ${r.status}).` };
  } catch {
    return { ok: false, erro: 'Não consegui falar com o worker. Ele está no ar? Tente de novo em instantes.' };
  }
}

/**
 * Envia a imagem da Página Ponte (corpo = os bytes). O worker confere o tipo real e o limite e devolve a URL pública.
 * Nunca lança: erro de rede vira { ok: false, erro }.
 */
export async function enviarImagemPonte(imagem: Blob): Promise<RespostaWorker<{ url: string }>> {
  if (!base) return { ok: false, erro: 'O endereço do worker (VITE_WORKER_URL) não está configurado no painel.' };
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { ok: false, erro: 'Sua sessão expirou. Entre de novo.' };
  try {
    const r = await fetch(`${base}/imagens-ponte`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' },
      body: imagem,
    });
    const json = (await r.json().catch(() => null)) as RespostaWorker<{ url: string }> | null;
    if (json && typeof json.ok === 'boolean') return json;
    return { ok: false, erro: `O worker respondeu de um jeito inesperado (HTTP ${r.status}).` };
  } catch {
    return { ok: false, erro: 'Não consegui falar com o worker. Ele está no ar? Tente de novo em instantes.' };
  }
}
