// Cliente mínimo da Bot API do Telegram (https://core.telegram.org/bots/api).
// O token vai na URL: NUNCA logar a URL nem o erro bruto do fetch.

export interface ParametrosErro {
  migrate_to_chat_id?: number;
  retry_after?: number;
}

export class ErroTelegram extends Error {
  constructor(
    /** Código HTTP do Telegram (400, 401, 403, 429...). 0 = não conseguiu falar com o Telegram. */
    readonly codigo: number,
    readonly descricao: string,
    readonly parametros: ParametrosErro = {},
  ) {
    super(`Telegram ${codigo}: ${descricao}`);
  }
}

export type ChamarTelegram = <T = unknown>(token: string, metodo: string, params?: Record<string, unknown>) => Promise<T>;

/** Imagem baixada pelo worker (para mandar ao Telegram como upload quando ele recusa a URL). */
export interface ImagemBaixada {
  bytes: Uint8Array;
  tipo: string;
  nome: string;
}

/** sendPhoto com a foto como arquivo (multipart). Mesmos erros do ChamarTelegram. */
export type UploadFotoTelegram = (token: string, chatId: string, foto: ImagemBaixada, legendaHtml?: string) => Promise<{ message_id: number }>;

async function lerResposta<T>(resposta: Response): Promise<T> {
  const corpo = (await resposta.json().catch(() => null)) as
    | { ok: true; result: T }
    | { ok: false; error_code?: number; description?: string; parameters?: ParametrosErro }
    | null;
  if (corpo?.ok) return corpo.result;
  throw new ErroTelegram(
    corpo?.error_code ?? resposta.status,
    corpo?.description ?? `resposta inesperada (HTTP ${resposta.status})`,
    corpo?.parameters ?? {},
  );
}

export function criarUploadFotoTelegram(fetchFn: typeof fetch = fetch, base = 'https://api.telegram.org'): UploadFotoTelegram {
  return async (token, chatId, foto, legendaHtml) => {
    const form = new FormData();
    form.set('chat_id', chatId);
    if (legendaHtml) {
      form.set('caption', legendaHtml);
      form.set('parse_mode', 'HTML');
    }
    form.set('photo', new Blob([foto.bytes as unknown as ArrayBuffer], { type: foto.tipo }), foto.nome);
    let resposta: Response;
    try {
      resposta = await fetchFn(`${base}/bot${token}/sendPhoto`, { method: 'POST', body: form, signal: AbortSignal.timeout(30_000) });
    } catch {
      throw new ErroTelegram(0, 'Não foi possível falar com o Telegram. Tente de novo em instantes.');
    }
    return lerResposta<{ message_id: number }>(resposta);
  };
}

export function criarClienteTelegram(fetchFn: typeof fetch = fetch, base = 'https://api.telegram.org'): ChamarTelegram {
  return async <T>(token: string, metodo: string, params: Record<string, unknown> = {}) => {
    let resposta: Response;
    try {
      resposta = await fetchFn(`${base}/bot${token}/${metodo}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new ErroTelegram(0, 'Não foi possível falar com o Telegram. Tente de novo em instantes.');
    }
    return lerResposta<T>(resposta);
  };
}

// ===== Tipos da Bot API usados aqui =====

export type TipoChat = 'private' | 'group' | 'supergroup' | 'channel';

export interface Chat {
  id: number;
  type: TipoChat;
  title?: string;
  username?: string;
  permissions?: { can_send_messages?: boolean };
}

export interface ChatMember {
  status: 'creator' | 'administrator' | 'member' | 'restricted' | 'left' | 'kicked';
  user: { id: number; is_bot: boolean; username?: string };
  can_post_messages?: boolean;
  can_send_messages?: boolean;
}

export interface ChatMemberUpdated {
  chat: Chat;
  date: number;
  old_chat_member: ChatMember;
  new_chat_member: ChatMember;
}

export interface Update {
  update_id: number;
  my_chat_member?: ChatMemberUpdated;
}

export interface Usuario {
  id: number;
  is_bot: boolean;
  username?: string;
  first_name: string;
}

/** O id do bot é o número antes do ":" no token. */
export function idDoBot(token: string): number {
  return Number(token.split(':')[0]);
}
