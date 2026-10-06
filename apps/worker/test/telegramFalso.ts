// Bot API do Telegram de mentira: registra as chamadas e responde conforme `respostas`.

import { ErroTelegram, type ChamarTelegram } from '../src/telegram/api';

export type Resposta = unknown | ErroTelegram | ((params: Record<string, unknown>) => unknown);

export function telegramFalso(respostas: Record<string, Resposta | Resposta[]> = {}) {
  const chamadas: { token: string; metodo: string; params: Record<string, unknown> }[] = [];
  const chamar: ChamarTelegram = async <T>(token: string, metodo: string, params: Record<string, unknown> = {}) => {
    chamadas.push({ token, metodo, params });
    let r = respostas[metodo];
    if (Array.isArray(r)) r = r.length > 1 ? r.shift() : r[0];
    if (typeof r === 'function') r = (r as (p: Record<string, unknown>) => unknown)(params);
    if (r instanceof ErroTelegram) throw r;
    if (r === undefined) return true as T;
    return r as T;
  };
  return { chamar, chamadas };
}
