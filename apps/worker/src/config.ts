import { lerChave } from './cripto';

export interface Config {
  porta: number;
  versao: string;
  supabaseUrl: string;
  serviceRoleKey: string;
  chave: Buffer;
  urlPublica: string;
  origens?: string[];
}

/** Lê e valida o ambiente. Falta algo → erro com a lista do que falta (o container para e mostra no log). */
export function lerConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const faltando = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'CREDENTIALS_KEY', 'PUBLIC_API_URL'].filter((k) => !env[k]);
  if (faltando.length) throw new Error(`variáveis faltando no .env: ${faltando.join(', ')}`);
  return {
    porta: Number(env.PORT ?? 3000),
    versao: env.APP_VERSION ?? 'dev',
    supabaseUrl: env.SUPABASE_URL!,
    serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY!,
    chave: lerChave(env.CREDENTIALS_KEY),
    urlPublica: env.PUBLIC_API_URL!.replace(/\/+$/, ''),
    origens: env.CORS_ORIGINS ? env.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
  };
}
