// Acesso ao banco pelo worker. O cliente usa a service_role, que IGNORA o RLS.
// Por isso TODA função aqui recebe `contaId` (vindo do JWT pelo middleware de src/conta.ts,
// nunca do corpo da requisição) e filtra por account_id. Não crie consulta sem esse filtro.
// Única exceção: telegramPorConta, usada pelo webhook /tg/:accountId, que é autenticado
// pelo segredo do webhook daquela conta (ver src/telegram/webhook.ts).

import { deBytea, paraBytea, type Cifrado } from './cripto';

/** Subconjunto do SupabaseClient que o worker usa (o teste troca por um banco em memória). */
export interface Db {
  from(tabela: string): any;
}

interface Resposta<T> {
  data: T;
  error: { code?: string; message: string } | null;
}

export class ErroBanco extends Error {
  constructor(
    mensagem: string,
    readonly codigo?: string,
  ) {
    super(mensagem);
  }
}

function checar<T>(r: Resposta<T>): T {
  if (r.error) throw new ErroBanco(r.error.message, r.error.code);
  return r.data;
}

const UNICO_VIOLADO = '23505';

// ===== Contas =====

/** Conta do usuário logado. Hoje cada usuário tem uma conta só; com mais de uma, vale a de menor id. */
export async function contaDoUsuario(db: Db, userId: string): Promise<string | null> {
  const r = await db.from('account_members').select('account_id').eq('user_id', userId).order('account_id').limit(1).maybeSingle();
  return (checar(r) as { account_id: string } | null)?.account_id ?? null;
}

// ===== Telegram: canal =====

export interface CanalTelegram {
  bot_username: string | null;
  token: Cifrado | null;
  webhook_secret: string | null;
  status: string;
}

const COLUNAS_CANAL = 'bot_username, token_ciphertext, token_iv, token_tag, webhook_secret, status';

function lerCanal(linha: Record<string, unknown> | null): CanalTelegram | null {
  if (!linha) return null;
  const temToken = linha.token_ciphertext && linha.token_iv && linha.token_tag;
  return {
    bot_username: (linha.bot_username as string | null) ?? null,
    token: temToken
      ? { ciphertext: deBytea(linha.token_ciphertext), iv: deBytea(linha.token_iv), tag: deBytea(linha.token_tag) }
      : null,
    webhook_secret: (linha.webhook_secret as string | null) ?? null,
    status: String(linha.status ?? 'desconectado'),
  };
}

export async function canalTelegram(db: Db, contaId: string): Promise<CanalTelegram | null> {
  return lerCanal(checar(await db.from('channel_telegram').select(COLUNAS_CANAL).eq('account_id', contaId).maybeSingle()));
}

/** Só para o webhook: a conta vem da URL e é conferida pelo segredo logo em seguida. */
export const telegramPorConta = canalTelegram;

export async function salvarCanalTelegram(
  db: Db,
  contaId: string,
  d: { botUsername: string; token: Cifrado; webhookSecretHash: string },
): Promise<void> {
  checar(
    await db.from('channel_telegram').upsert(
      {
        account_id: contaId,
        bot_username: d.botUsername,
        token_ciphertext: paraBytea(d.token.ciphertext),
        token_iv: paraBytea(d.token.iv),
        token_tag: paraBytea(d.token.tag),
        webhook_secret: d.webhookSecretHash,
        status: 'conectado',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'account_id' },
    ),
  );
}

export async function limparCanalTelegram(db: Db, contaId: string): Promise<void> {
  checar(
    await db
      .from('channel_telegram')
      .update({
        bot_username: null,
        token_ciphertext: null,
        token_iv: null,
        token_tag: null,
        webhook_secret: null,
        status: 'desconectado',
        updated_at: new Date().toISOString(),
      })
      .eq('account_id', contaId),
  );
}

/** O mesmo bot conectado em outra conta? (O webhook de uma roubaria as atualizações da outra.) */
export async function botEmOutraConta(db: Db, contaId: string, botUsername: string): Promise<boolean> {
  const r = await db.from('channel_telegram').select('account_id').eq('bot_username', botUsername).neq('account_id', contaId).limit(1);
  return (checar(r) as unknown[]).length > 0;
}

// ===== Destinos =====

export interface Destino {
  id: string;
  channel: 'whatsapp' | 'telegram';
  external_id: string;
  name: string | null;
  active: boolean;
}

export async function destino(db: Db, contaId: string, id: string): Promise<Destino | null> {
  const r = await db
    .from('destinations')
    .select('id, channel, external_id, name, active')
    .eq('account_id', contaId)
    .eq('id', id)
    .maybeSingle();
  return checar(r) as Destino | null;
}

export async function salvarDestinoTelegram(
  db: Db,
  contaId: string,
  d: { chatId: string; nome: string; admin: boolean },
): Promise<Destino> {
  const r = await db
    .from('destinations')
    .upsert(
      {
        account_id: contaId,
        channel: 'telegram',
        external_id: d.chatId,
        name: d.nome,
        is_admin: d.admin,
        active: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'account_id,channel,external_id' },
    )
    .select('id, channel, external_id, name, active')
    .single();
  return checar(r) as Destino;
}

/** Bot saiu/foi removido do chat. Não cria linha nova. */
export async function desativarDestinoTelegram(db: Db, contaId: string, chatId: string): Promise<void> {
  checar(
    await db
      .from('destinations')
      .update({ active: false, updated_at: new Date().toISOString() })
      .eq('account_id', contaId)
      .eq('channel', 'telegram')
      .eq('external_id', chatId),
  );
}

/** Bot deixou de ser admin mas continua no grupo. Não cria linha nova. */
export async function rebaixarDestinoTelegram(db: Db, contaId: string, chatId: string): Promise<void> {
  checar(
    await db
      .from('destinations')
      .update({ is_admin: false, updated_at: new Date().toISOString() })
      .eq('account_id', contaId)
      .eq('channel', 'telegram')
      .eq('external_id', chatId),
  );
}

export async function desativarDestino(db: Db, contaId: string, id: string): Promise<void> {
  checar(
    await db.from('destinations').update({ active: false, updated_at: new Date().toISOString() }).eq('account_id', contaId).eq('id', id),
  );
}

/**
 * Grupo virou supergrupo: troca o chat_id do destino.
 * Se o supergrupo já existe como outro destino da conta (o bot foi readicionado), desativa o antigo e devolve false.
 */
export async function trocarChatId(db: Db, contaId: string, id: string, novoChatId: string): Promise<boolean> {
  const r = await db
    .from('destinations')
    .update({ external_id: novoChatId, updated_at: new Date().toISOString() })
    .eq('account_id', contaId)
    .eq('id', id);
  if (r.error?.code === UNICO_VIOLADO) {
    await desativarDestino(db, contaId, id);
    return false;
  }
  checar(r);
  return true;
}

// ===== Avisos =====

export async function criarAviso(
  db: Db,
  contaId: string,
  a: { nivel: 'critico' | 'atencao' | 'info'; codigo: string; mensagem: string; acaoRotulo?: string; acaoLink?: string },
): Promise<void> {
  const r = await db.from('alerts').insert({
    account_id: contaId,
    level: a.nivel,
    code: a.codigo,
    message: a.mensagem,
    action_label: a.acaoRotulo ?? null,
    action_href: a.acaoLink ?? null,
  });
  // Já existe aviso aberto com o mesmo código (índice alerts_abertos): não duplica.
  if (r.error?.code === UNICO_VIOLADO) return;
  checar(r);
}
