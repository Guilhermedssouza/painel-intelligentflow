import { lerChave } from './cripto';

export interface Config {
  porta: number;
  versao: string;
  supabaseUrl: string;
  serviceRoleKey: string;
  chave: Buffer;
  urlPublica: string;
  origens?: string[];
  /** WhatsApp (Fase 2B). Sem EVOLUTION_API_KEY o worker sobe igual, só sem WhatsApp. */
  evolution?: { url: string; apiKey: string };
  urlWebhookWa: string;
  /** Postgres do Supabase direto (pooler em modo SESSÃO, porta 5432) para o pg-boss. Sem ela: agendador em memória. */
  databaseUrl?: string;
  /** Host público do redirecionador de links (LINKS_HOST). Vazio = redirecionador desligado. */
  linksHost?: string;
  /** Intervalo mínimo entre coletas do Mercado Livre por grupo, em horas (ML_COLETA_INTERVALO_HORAS, padrão 12). */
  mlColetaIntervaloHoras: number;
  /** API OFICIAL do Mercado Livre (7A.7): credencial do SISTEMA para conferir o preço de catálogo. Sem ela, item de catálogo não é postado. */
  meliApi?: { clientId: string; clientSecret: string };
  /** ADMIN_EXIGE_AAL2: as rotas /admin exigem sessão aal2 (senha + autenticador). Padrão desligado; vazio = desligado. */
  adminExigeAal2: boolean;
  /** Chave do HMAC das licenças de acesso (LICENSE_HMAC_KEY, ≥ 32 caracteres). Sem ela as rotas de licença respondem 503. */
  licencaChave?: string;
  /** CORTE_AVISOS_DIFERENCA: avaliarAvisos lê os alertas abertos uma vez e só age na diferença. Padrão desligado. */
  corteAvisosDiferenca: boolean;
  /** CORTE_COLUNAS: monitorarWhatsapp lê só status; configDaAutomacao lê só peak_hours do grupo. Padrão desligado. */
  corteColunas: boolean;
  /** CORTE_LEITURA_POR_TICK: avaliarAvisosDaConta lê automation_runs, dispatches e automation_groups em lote por conta. */
  corteLeituraPorTick: boolean;
}

export const LICENCA_CHAVE_MIN = 32;

/** Horas positivas (aceita fração); vazio ou inválido volta ao padrão. */
function lerHoras(valor: string | undefined, padrao: number): number {
  const n = Number(valor);
  return valor && Number.isFinite(n) && n > 0 ? n : padrao;
}

/** Flag ligada/desligada para otimizações (padrão DESLIGADO; valor inválido = desligado e avisa no log). */
export function lerFlagOtimizacao(valor: string | undefined, nome: string): boolean {
  const v = (valor ?? '').trim().toLowerCase();
  if (['', '0', 'false', 'nao', 'não', 'off'].includes(v)) return false;
  if (['1', 'true', 'sim', 'on'].includes(v)) return true;
  console.warn(`[worker] ${nome} com valor não reconhecido "${valor}": tratado como DESLIGADO. Use 1/true para ligar.`);
  return false;
}

/**
 * Flag de otimização: padrão DESLIGADO (valor inválido = desligado + warn).
 * Diferente de `lerFlag` (que trata valor inválido como LIGADO, para segurança).
 */
export function lerFlagOtimizacao(valor: string | undefined, nome: string): boolean {
  const v = (valor ?? '').trim().toLowerCase();
  if (['', '0', 'false', 'nao', 'não', 'off'].includes(v)) return false;
  if (['1', 'true', 'sim', 'on'].includes(v)) return true;
  console.warn(`[worker] ${nome} com valor não reconhecido "${valor}": tratado como DESLIGADO. Use 1/true para ligar.`);
  return false;
}

/**
 * Flag ligada/desligada. Vazio, 0, false, nao/não/off = desligada (é o rollback). 1, true, sim, on = ligada.
 * Qualquer outro texto = LIGADA (falha para o lado seguro: o /admin fica mais trancado, não mais aberto) e avisa no log.
 */
export function lerFlag(valor: string | undefined, nome: string): boolean {
  const v = (valor ?? '').trim().toLowerCase();
  if (['', '0', 'false', 'nao', 'não', 'off'].includes(v)) return false;
  if (!['1', 'true', 'sim', 'on'].includes(v)) console.warn(`[worker] ${nome} com valor não reconhecido: tratado como LIGADO. Use 1/true para ligar e vazio para desligar.`);
  return true;
}

/** Lê e valida o ambiente. Falta algo → erro com a lista do que falta (o container para e mostra no log). */
export function lerConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const faltando = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'CREDENTIALS_KEY', 'PUBLIC_API_URL'].filter((k) => !env[k]);
  if (faltando.length) throw new Error(`variáveis faltando no .env: ${faltando.join(', ')}`);
  const licencaChave = env.LICENSE_HMAC_KEY?.trim() || undefined;
  if (licencaChave && licencaChave.length < LICENCA_CHAVE_MIN) {
    throw new Error(`LICENSE_HMAC_KEY curta demais (mínimo ${LICENCA_CHAVE_MIN} caracteres). Gere uma com: openssl rand -hex 32`);
  }
  const meliId = env.MELI_API_CLIENT_ID?.trim();
  const meliSecret = env.MELI_API_CLIENT_SECRET?.trim();
  if (!!meliId !== !!meliSecret) throw new Error('MELI_API_CLIENT_ID e MELI_API_CLIENT_SECRET precisam vir juntos (falta um deles).');
  return {
    porta: Number(env.PORT ?? 3000),
    versao: env.APP_VERSION ?? 'dev',
    supabaseUrl: env.SUPABASE_URL!,
    serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY!,
    chave: lerChave(env.CREDENTIALS_KEY),
    urlPublica: env.PUBLIC_API_URL!.replace(/\/+$/, ''),
    origens: env.CORS_ORIGINS ? env.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
    evolution: env.EVOLUTION_API_KEY
      ? { url: (env.EVOLUTION_URL || 'http://evolution:8080').replace(/\/+$/, ''), apiKey: env.EVOLUTION_API_KEY }
      : undefined,
    urlWebhookWa: (env.WA_WEBHOOK_URL || 'http://if-worker:3000').replace(/\/+$/, ''),
    databaseUrl: env.DATABASE_URL || undefined,
    linksHost: env.LINKS_HOST?.trim().toLowerCase() || undefined,
    mlColetaIntervaloHoras: lerHoras(env.ML_COLETA_INTERVALO_HORAS, 12),
    meliApi: meliId && meliSecret ? { clientId: meliId, clientSecret: meliSecret } : undefined,
    adminExigeAal2: lerFlag(env.ADMIN_EXIGE_AAL2, 'ADMIN_EXIGE_AAL2'),
    licencaChave,
    corteAvisosDiferenca: lerFlagOtimizacao(env.CORTE_AVISOS_DIFERENCA, 'CORTE_AVISOS_DIFERENCA'),
    corteColunas: lerFlagOtimizacao(env.CORTE_COLUNAS, 'CORTE_COLUNAS'),
    corteLeituraPorTick: lerFlagOtimizacao(env.CORTE_LEITURA_POR_TICK, 'CORTE_LEITURA_POR_TICK'),
  };
}
