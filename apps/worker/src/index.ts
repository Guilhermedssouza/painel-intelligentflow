import { serve } from '@hono/node-server';
import { createClient } from '@supabase/supabase-js';
import { criarApp } from './app';
import { lerConfig, type Config } from './config';
import { criarBaixarImagem } from './envio/imagem';
import { iniciarRecuperacao } from './fila/recuperar';
import { criarClienteTelegram, criarUploadFotoTelegram } from './telegram/api';
import { criarApiEvolution } from './whatsapp/evolution';

let config: Config;
try {
  config = lerConfig();
} catch (e) {
  console.error(`[worker] não iniciou: ${(e as Error).message}`);
  process.exit(1);
}

// service_role: ignora RLS. Toda consulta filtra por account_id (ver src/db.ts).
const supabase = createClient(config.supabaseUrl, config.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

const app = criarApp({
  db: supabase,
  // Valida o JWT no próprio Supabase Auth (assinatura, validade e sessão não revogada).
  validarToken: async (jwt) => {
    const { data, error } = await supabase.auth.getUser(jwt);
    if (!error) return data.user?.id ?? null;
    if (error.status && error.status < 500) return null; // token inválido/expirado → 401
    throw new Error(`Supabase Auth indisponível: ${error.message}`); // rede/servidor → 500, não "sessão expirou"
  },
  chamarTelegram: criarClienteTelegram(),
  imagem: { baixar: criarBaixarImagem(), upload: criarUploadFotoTelegram() },
  chave: config.chave,
  urlPublica: config.urlPublica,
  versao: config.versao,
  origens: config.origens,
  evolution: config.evolution ? criarApiEvolution(config.evolution) : undefined,
  urlWebhookWa: config.urlWebhookWa,
});
if (!config.evolution) console.warn('[worker] EVOLUTION_API_KEY não definida: WhatsApp desligado (Telegram segue normal).');

// Item preso em 'enviando' (o worker caiu no meio do envio) vira 'falhou'.
iniciarRecuperacao(supabase);

const servidor = serve({ fetch: app.fetch, port: config.porta, hostname: '0.0.0.0' }, () => {
  console.log(`[worker] ouvindo na porta ${config.porta} (versão ${config.versao})`);
});

function encerrar(sinal: string) {
  console.log(`[worker] ${sinal} recebido, encerrando`);
  servidor.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => encerrar('SIGTERM'));
process.on('SIGINT', () => encerrar('SIGINT'));
