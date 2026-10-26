// Convite Automático (docs/01-ESPECIFICACAO-TELAS.md §8): mensagem de convite postada nos grupos de WhatsApp nos horários
// marcados, com o link OFICIAL de convite de cada grupo (pego na Evolution na hora do envio). Regras puras: o worker valida
// de novo (é ele que vale) e o painel usa as mesmas funções para avisar rápido.

export const TAG_LINK_CONVITE = '{link}';
export const LIMITE_MENSAGEM_CONVITE = 1000;
export const MAX_IMAGEM_CONVITE = 500;
/** Intervalo entre um grupo e o próximo, em segundos (a tela recomenda 30+). */
export const INTERVALO_CONVITE = { min: 30, max: 600, padrao: 30 } as const;
export const MENSAGEM_CONVITE_PADRAO = '🔥 *Chama a galera!* Manda esse link pra quem curte promoção: {link}';

export interface DadosConvite {
  active: boolean;
  destination_ids: string[];
  message: string;
  image_url: string | null;
  interval_seconds: number;
  hours: number[];
}

export interface ResultadoGrupoConvite {
  destination_id: string;
  nome: string;
  ok: boolean;
  erro?: string;
  em: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Só https, sem usuário/senha, até 500 caracteres. */
function imagemHttps(v: string): string | null {
  if (v.length > MAX_IMAGEM_CONVITE) return null;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Valida o que o painel manda. `gruposWhatsappAtivos`: ids dos destinos de WhatsApp ATIVOS da conta (o worker consulta;
 * destino de outra conta nunca está aqui). Desligado, salva igual (para guardar o rascunho), mas os ids continuam conferidos.
 */
export function validarConvite(entrada: unknown, ctx: { gruposWhatsappAtivos: ReadonlySet<string> }): { ok: true; dados: DadosConvite } | { ok: false; erros: string[] } {
  const e = (entrada && typeof entrada === 'object' && !Array.isArray(entrada) ? entrada : {}) as Record<string, unknown>;
  const erros: string[] = [];

  const active = e.active === true;

  const message = typeof e.message === 'string' ? e.message.replace(/\r\n?/g, '\n').trim() : '';
  if (!message) erros.push('Escreva a mensagem do convite.');
  else if (message.length > LIMITE_MENSAGEM_CONVITE) erros.push(`A mensagem passa de ${LIMITE_MENSAGEM_CONVITE} caracteres (tem ${message.length}).`);
  else if (!message.includes(TAG_LINK_CONVITE)) erros.push('Coloque a tag {link} na mensagem: é ali que entra o link de convite de cada grupo.');

  let destination_ids: string[] = [];
  if (e.destination_ids !== undefined && e.destination_ids !== null) {
    if (!Array.isArray(e.destination_ids) || e.destination_ids.some((d) => typeof d !== 'string' || !UUID.test(d))) erros.push('Grupo inválido.');
    else {
      destination_ids = [...new Set(e.destination_ids as string[])];
      if (destination_ids.some((d) => !ctx.gruposWhatsappAtivos.has(d))) erros.push('Um dos grupos não existe ou está inativo. Atualize a lista e escolha de novo.');
    }
  }
  if (active && destination_ids.length === 0) erros.push('Escolha pelo menos um grupo de WhatsApp.');

  let image_url: string | null = null;
  if (typeof e.image_url === 'string' && e.image_url.trim()) {
    image_url = imagemHttps(e.image_url.trim());
    if (!image_url) erros.push(`A imagem precisa ser um link https:// de até ${MAX_IMAGEM_CONVITE} caracteres.`);
  }

  let interval_seconds: number = INTERVALO_CONVITE.padrao;
  if (e.interval_seconds !== undefined && e.interval_seconds !== null && e.interval_seconds !== '') {
    const n = Number(e.interval_seconds);
    if (!Number.isInteger(n) || n < INTERVALO_CONVITE.min || n > INTERVALO_CONVITE.max) {
      erros.push(`Intervalo entre grupos: um número inteiro entre ${INTERVALO_CONVITE.min} e ${INTERVALO_CONVITE.max} segundos.`);
    } else interval_seconds = n;
  }

  let hours: number[] = [];
  if (e.hours !== undefined && e.hours !== null) {
    if (!Array.isArray(e.hours) || e.hours.some((h) => !Number.isInteger(h) || (h as number) < 0 || (h as number) > 23)) erros.push('Horário inválido.');
    else hours = [...new Set(e.hours as number[])].sort((a, b) => a - b);
  }
  if (active && hours.length === 0) erros.push('Marque pelo menos um horário.');

  if (erros.length) return { ok: false, erros };
  return { ok: true, dados: { active, destination_ids, message, image_url, interval_seconds, hours } };
}

/** Troca toda ocorrência de {link} pelo link do grupo. */
export function montarMensagemConvite(mensagem: string, link: string): string {
  return mensagem.split(TAG_LINK_CONVITE).join(link);
}

/** Só aceita o link oficial de convite do WhatsApp (o que a Evolution devolve em inviteUrl). */
export function linkConviteValido(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const m = /^https:\/\/chat\.whatsapp\.com\/([A-Za-z0-9]{20,24})$/.exec(v.trim());
  return m ? `https://chat.whatsapp.com/${m[1]}` : null;
}

/**
 * Horário de Brasília (UTC−3) "AAAA-MM-DDTHH" se a hora atual está marcada; senão null. É a "vaga" do envio: o worker grava a
 * última vaga enviada e só envia de novo quando muda (um envio por hora marcada, mesmo com o tick a cada minuto).
 */
export function vagaConvite(horas: readonly number[], agoraMs: number): string | null {
  const brt = new Date(agoraMs - 3 * 3_600_000);
  const hora = brt.getUTCHours();
  if (!horas.includes(hora)) return null;
  return brt.toISOString().slice(0, 13);
}
