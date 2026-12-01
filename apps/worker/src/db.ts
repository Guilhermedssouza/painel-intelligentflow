// Acesso ao banco pelo worker. O cliente usa a service_role, que IGNORA o RLS.
// Por isso TODA função aqui recebe `contaId` (vindo do JWT pelo middleware de src/conta.ts,
// nunca do corpo da requisição) e filtra por account_id. Não crie consulta sem esse filtro.
// Exceções: telegramPorConta e whatsappPorConta, usadas pelos webhooks /tg/:accountId e
// /wa/webhook/:accountId, autenticados pelo segredo do webhook daquela conta
// (ver src/telegram/webhook.ts e src/whatsapp/webhook.ts); e recuperarEnviandoPreso (src/dbFila.ts),
// que roda no boot do worker, antes de haver conta, sobre os itens de TODAS as contas.
// Grupos, fila e histórico: src/dbGrupos.ts e src/dbFila.ts (mesma regra).
// Administração da plataforma: src/admin/db.ts enxerga TODAS as contas de propósito, mas só roda atrás de platform_admins (src/admin/rotas.ts).

import { deBytea, paraBytea, type Cifrado } from './cripto';

/** Subconjunto do SupabaseClient que o worker usa (o teste troca por um banco em memória). */
export interface Db {
  from(tabela: string): any;
  /** Chama uma função SQL (só a administração usa: `admin_uso_por_conta`). */
  rpc(nome: string, args?: Record<string, unknown>): PromiseLike<{ data: any; error: { code?: string; message: string } | null }>;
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

export function checar<T>(r: Resposta<T>): T {
  if (r.error) throw new ErroBanco(r.error.message, r.error.code);
  return r.data;
}

export const UNICO_VIOLADO = '23505';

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

// ===== WhatsApp: canal =====

export interface CanalWhatsapp {
  instancia: string;
  status: string;
  telefone: string | null;
  nome: string | null;
  foto: string | null;
  segredo: Cifrado | null;
}

const COLUNAS_WA =
  'instance_name, status, phone, profile_name, profile_picture_url, webhook_secret_ciphertext, webhook_secret_iv, webhook_secret_tag';

function lerCanalWa(linha: Record<string, unknown> | null): CanalWhatsapp | null {
  if (!linha) return null;
  const temSegredo = linha.webhook_secret_ciphertext && linha.webhook_secret_iv && linha.webhook_secret_tag;
  return {
    instancia: String(linha.instance_name),
    status: String(linha.status ?? 'desconectado'),
    telefone: (linha.phone as string | null) ?? null,
    nome: (linha.profile_name as string | null) ?? null,
    foto: (linha.profile_picture_url as string | null) ?? null,
    segredo: temSegredo
      ? {
          ciphertext: deBytea(linha.webhook_secret_ciphertext),
          iv: deBytea(linha.webhook_secret_iv),
          tag: deBytea(linha.webhook_secret_tag),
        }
      : null,
  };
}

/** Só para o webhook: a conta vem da URL e é conferida pelo segredo logo em seguida. Não cria linha. */
export async function whatsappPorConta(db: Db, contaId: string): Promise<CanalWhatsapp | null> {
  return lerCanalWa(checar(await db.from('channel_whatsapp').select(COLUNAS_WA).eq('account_id', contaId).maybeSingle()));
}

/** Lê só o status do WhatsApp (CORTE_COLUNAS): monitorarWhatsapp precisa apenas disso. */
export async function statusWhatsappPorConta(db: Db, contaId: string): Promise<string | null> {
  const r = checar(await db.from('channel_whatsapp').select('status').eq('account_id', contaId).maybeSingle()) as { status: string } | null;
  return r?.status ?? null;
}

/**
 * Canal WhatsApp da conta. Se a linha ainda não existe (o cadastro grava o nome só em
 * accounts.whatsapp_instance), cria com esse nome. Conta sem nome de instância → null.
 */
export async function canalWhatsapp(db: Db, contaId: string): Promise<CanalWhatsapp | null> {
  const atual = await whatsappPorConta(db, contaId);
  if (atual) return atual;
  const conta = checar(await db.from('accounts').select('whatsapp_instance').eq('id', contaId).maybeSingle()) as {
    whatsapp_instance: string | null;
  } | null;
  if (!conta?.whatsapp_instance) return null;
  const r = await db.from('channel_whatsapp').insert({ account_id: contaId, instance_name: conta.whatsapp_instance, status: 'desconectado' });
  if (r.error?.code !== UNICO_VIOLADO) checar(r); // corrida com outra requisição: a linha já existe
  return whatsappPorConta(db, contaId);
}

export async function salvarSegredoWa(db: Db, contaId: string, segredo: Cifrado): Promise<void> {
  checar(
    await db
      .from('channel_whatsapp')
      .update({
        webhook_secret_ciphertext: paraBytea(segredo.ciphertext),
        webhook_secret_iv: paraBytea(segredo.iv),
        webhook_secret_tag: paraBytea(segredo.tag),
        updated_at: new Date().toISOString(),
      })
      .eq('account_id', contaId),
  );
}

/** Atualiza status (e, quando conectado, número, nome e foto). */
export async function atualizarStatusWa(
  db: Db,
  contaId: string,
  d: { status: string; telefone?: string | null; nome?: string | null; foto?: string | null },
): Promise<void> {
  const campos: Record<string, unknown> = { status: d.status, updated_at: new Date().toISOString() };
  if (d.status === 'conectado') {
    if (d.telefone) campos.phone = d.telefone;
    if (d.nome !== undefined && d.nome !== null) campos.profile_name = d.nome;
    if (d.foto !== undefined) campos.profile_picture_url = d.foto;
    if (d.telefone) campos.connected_at = new Date().toISOString();
  }
  checar(await db.from('channel_whatsapp').update(campos).eq('account_id', contaId));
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

export async function destinosWhatsapp(db: Db, contaId: string): Promise<Destino[]> {
  const r = await db.from('destinations').select('id, channel, external_id, name, active').eq('account_id', contaId).eq('channel', 'whatsapp');
  return checar(r) as Destino[];
}

export async function salvarDestinoWhatsapp(
  db: Db,
  contaId: string,
  d: { jid: string; nome: string; participantes: number | null },
): Promise<Destino> {
  const r = await db
    .from('destinations')
    .upsert(
      {
        account_id: contaId,
        channel: 'whatsapp',
        external_id: d.jid,
        name: d.nome,
        participants: d.participantes,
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

// ===== Credenciais de marketplace =====
// A tabela marketplace_credentials é fechada para o navegador (0001): o painel lê a view marketplace_status.

export interface CredencialSalva {
  publicos: Record<string, string>;
  segredo: Cifrado | null;
  status: string;
  last_test_at: string | null;
  last_error: string | null;
}

export async function credencialMarketplace(db: Db, contaId: string, marketplace: string): Promise<CredencialSalva | null> {
  const linha = checar(
    await db
      .from('marketplace_credentials')
      .select('public_fields, secret_ciphertext, secret_iv, secret_tag, status, last_test_at, last_error')
      .eq('account_id', contaId)
      .eq('marketplace', marketplace)
      .maybeSingle(),
  ) as Record<string, unknown> | null;
  if (!linha) return null;
  const temSegredo = linha.secret_ciphertext && linha.secret_iv && linha.secret_tag;
  return {
    publicos: (linha.public_fields as Record<string, string> | null) ?? {},
    segredo: temSegredo
      ? { ciphertext: deBytea(linha.secret_ciphertext), iv: deBytea(linha.secret_iv), tag: deBytea(linha.secret_tag) }
      : null,
    status: String(linha.status ?? 'nao_configurado'),
    last_test_at: (linha.last_test_at as string | null) ?? null,
    last_error: (linha.last_error as string | null) ?? null,
  };
}

/** Todas as credenciais de uma loja, de todas as contas (teste diário do worker). Sem segredo. */
export async function credenciaisDaLoja(db: Db, marketplace: string, status: string): Promise<{ account_id: string; last_test_at: string | null }[]> {
  return checar(
    await db.from('marketplace_credentials').select('account_id, last_test_at').eq('marketplace', marketplace).eq('status', status),
  ) as { account_id: string; last_test_at: string | null }[];
}

/** Teste passou: grava (ou troca) a credencial cifrada e marca conectado. */
export async function salvarCredencialMarketplace(
  db: Db,
  contaId: string,
  marketplace: string,
  d: { publicos: Record<string, string>; segredo: Cifrado; testadoEm: string },
): Promise<void> {
  checar(
    await db.from('marketplace_credentials').upsert(
      {
        account_id: contaId,
        marketplace,
        public_fields: d.publicos,
        secret_ciphertext: paraBytea(d.segredo.ciphertext),
        secret_iv: paraBytea(d.segredo.iv),
        secret_tag: paraBytea(d.segredo.tag),
        status: 'conectado',
        last_test_at: d.testadoEm,
        last_test_ok: true,
        last_error: null,
        updated_at: d.testadoEm,
      },
      { onConflict: 'account_id,marketplace' },
    ),
  );
}

/**
 * Resultado de teste numa credencial que JÁ existe. Nunca cria linha nem mexe no segredo.
 * Não mexe em updated_at: ele marca quando o segredo foi salvo (o painel mostra "•••• salvo em {data}").
 */
export async function registrarTesteMarketplace(
  db: Db,
  contaId: string,
  marketplace: string,
  d: { ok: boolean; erro: string | null; testadoEm: string; status?: string },
): Promise<void> {
  const campos: Record<string, unknown> = { last_test_at: d.testadoEm, last_test_ok: d.ok, last_error: d.erro };
  if (d.status) campos.status = d.status;
  checar(await db.from('marketplace_credentials').update(campos).eq('account_id', contaId).eq('marketplace', marketplace));
}

export async function apagarCredencialMarketplace(db: Db, contaId: string, marketplace: string): Promise<void> {
  checar(await db.from('marketplace_credentials').delete().eq('account_id', contaId).eq('marketplace', marketplace));
}
