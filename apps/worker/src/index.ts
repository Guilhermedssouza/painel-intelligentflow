import { serve } from '@hono/node-server';
import { createClient } from '@supabase/supabase-js';
import { criarAdminAuth } from './admin/auth';
import { criarApp, criarServicoDoApp, type Deps } from './app';
import type { PedidoRodada } from './automacoes/agendador';
import { iniciarRelogioMemoria, iniciarRelogioPgBoss, type Relogio } from './automacoes/fila';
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

const depsApp: Deps = {
  db: supabase,
  // Valida o JWT no próprio Supabase Auth (assinatura, validade e sessão não revogada).
  validarToken: async (jwt) => {
    const { data, error } = await supabase.auth.getUser(jwt);
    if (!error) return data.user?.id ?? null;
    if (error.status && error.status < 500) return null; // token inválido/expirado → 401
    throw new Error(`Supabase Auth indisponível: ${error.message}`); // rede/servidor → 500, não "sessão expirou"
  },
  admin: criarAdminAuth(supabase),
  chamarTelegram: criarClienteTelegram(),
  imagem: { baixar: criarBaixarImagem(), upload: criarUploadFotoTelegram() },
  chave: config.chave,
  urlPublica: config.urlPublica,
  versao: config.versao,
  origens: config.origens,
  evolution: config.evolution ? criarApiEvolution(config.evolution) : undefined,
  urlWebhookWa: config.urlWebhookWa,
  linksHost: config.linksHost,
  intervaloColetaMlMs: config.mlColetaIntervaloHoras * 3_600_000,
};
// Automações: o mesmo serviço atende as rotas (Rodar agora, Pausar todas) e o agendador.
const automacoes = criarServicoDoApp(depsApp);
const app = criarApp({ ...depsApp, automacoes });
if (!config.evolution) console.warn('[worker] EVOLUTION_API_KEY não definida: WhatsApp desligado (Telegram segue normal).');

// Item preso em 'enviando' (o worker caiu no meio do envio) vira 'falhou'.
iniciarRecuperacao(supabase);

// Agendador: primeiro fecha as rodadas que ficaram presas (o processo caiu no meio), depois liga o relógio.
let relogio: Relogio | null = null;
async function iniciarAgendador() {
  await automacoes.recuperar().catch((e) => console.error(`[agendador] recuperação falhou: ${(e as Error).message}`));
  const opcoes = {
    tick: () => automacoes.tick(),
    rodada: (p: PedidoRodada) => automacoes.rodar(p.contaId, p.automacaoId, 'agenda', p.programada),
  };
  relogio = config.databaseUrl ? await iniciarRelogioPgBoss(config.databaseUrl, opcoes) : iniciarRelogioMemoria(opcoes);
  automacoes.usarFila(relogio.enfileirarRodada);
}
iniciarAgendador().catch((e) => {
  // Sem agendador o painel e o envio manual seguem; o log diz o motivo (ex.: DATABASE_URL errada).
  console.error(`[agendador] não iniciou: ${(e as Error).message}`);
});

const servidor = serve({ fetch: app.fetch, port: config.porta, hostname: '0.0.0.0' }, () => {
  console.log(`[worker] ouvindo na porta ${config.porta} (versão ${config.versao})`);
});

function encerrar(sinal: string) {
  console.log(`[worker] ${sinal} recebido, encerrando`);
  void relogio?.parar().catch(() => undefined);
  servidor.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => encerrar('SIGTERM'));
process.on('SIGINT', () => encerrar('SIGINT'));
