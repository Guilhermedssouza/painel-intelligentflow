import { serve } from '@hono/node-server';
import { createClient } from '@supabase/supabase-js';
import { criarAdminAuth } from './admin/auth';
import { criarApp, criarServicoDoApp, type Deps } from './app';
import type { PedidoRodada } from './automacoes/agendador';
import { iniciarRelogioMemoria, iniciarRelogioPgBoss, type Relogio } from './automacoes/fila';
import { lerConfig, type Config } from './config';
import { criarValidarToken } from './sessao';
import { criarClienteApiMl } from './marketplaces/apiMl';
import { criarBaixarImagem } from './envio/imagem';
import { iniciarRecuperacao } from './fila/recuperar';
import { criarClienteTelegram, criarUploadFotoTelegram } from './telegram/api';
import { criarApiEvolution } from './whatsapp/evolution';
import { criarArmazenamentoSupabase } from './links/armazenamento';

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
  // Valida o JWT no próprio Supabase Auth (assinatura, validade e sessão não revogada) e lê o aal do mesmo token (sessao.ts).
  validarToken: criarValidarToken(supabase),
  adminExigeAal2: config.adminExigeAal2,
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
  armazenamentoImagens: criarArmazenamentoSupabase(supabase, config.supabaseUrl),
  chaveLicenca: config.licencaChave,
  intervaloColetaMlMs: config.mlColetaIntervaloHoras * 3_600_000,
  corteColunas: config.corteColunas,
  apiMl: criarClienteApiMl({ credencial: config.meliApi }),
  corteAvisosDiferenca: config.corteAvisosDiferenca,
  corteLeituraPorTick: config.corteLeituraPorTick,
};
// Automações: o mesmo serviço atende as rotas (Rodar agora, Pausar todas) e o agendador.
const automacoes = criarServicoDoApp(depsApp);
const app = criarApp({ ...depsApp, automacoes, estadoAgendador: () => estadoAgendador });
console.log(`[worker] ADMIN_EXIGE_AAL2: ${config.adminExigeAal2 ? 'LIGADO (o /admin exige o código do autenticador)' : 'desligado'}`);
console.log(`[worker] CORTE_AVISOS_DIFERENCA: ${config.corteAvisosDiferenca ? 'LIGADO' : 'desligado'}`);
console.log(`[worker] CORTE_COLUNAS: ${config.corteColunas ? 'LIGADO' : 'desligado'}`);
console.log(`[worker] CORTE_LEITURA_POR_TICK: ${config.corteLeituraPorTick ? 'LIGADO (avisos leem em lote por conta)' : 'desligado'}`);


if (!config.licencaChave) console.warn('[worker] LICENSE_HMAC_KEY não definida: cadastro e renovação por licença desligados (as demais rotas seguem normais).');
if (!config.evolution) console.warn('[worker] EVOLUTION_API_KEY não definida: WhatsApp desligado (Telegram segue normal).');

// Item preso em 'enviando' (o worker caiu no meio do envio) vira 'falhou'.
iniciarRecuperacao(supabase);

// Agendador: primeiro fecha as rodadas que ficaram presas (o processo caiu no meio), depois liga o relógio.
// Se não iniciar (ex.: DATABASE_URL errada, pooler bloqueado), o /health responde 503 e tenta de novo a cada 5 min
// (não antes: o pooler do Supabase renova o bloqueio se a senha errada insistir dentro de ~2 min).
let relogio: Relogio | null = null;
let estadoAgendador: 'iniciando' | 'rodando' | 'falhou' = 'iniciando';
const NOVA_TENTATIVA_AGENDADOR_MS = 5 * 60_000;
async function iniciarAgendador() {
  await automacoes.recuperar().catch((e) => console.error(`[agendador] recuperação falhou: ${(e as Error).message}`));
  const opcoes = {
    tick: () => automacoes.tick(),
    rodada: (p: PedidoRodada) => automacoes.rodar(p.contaId, p.automacaoId, 'agenda', p.programada),
  };
  relogio = config.databaseUrl ? await iniciarRelogioPgBoss(config.databaseUrl, opcoes) : iniciarRelogioMemoria(opcoes);
  automacoes.usarFila(relogio.enfileirarRodada);
}
function tentarAgendador() {
  iniciarAgendador()
    .then(() => {
      estadoAgendador = 'rodando';
    })
    .catch((e) => {
      // Sem agendador o painel e o envio manual seguem; o log diz o motivo (ex.: DATABASE_URL errada).
      estadoAgendador = 'falhou';
      console.error(`[agendador] não iniciou: ${(e as Error).message}. Nova tentativa em 5 min.`);
      setTimeout(tentarAgendador, NOVA_TENTATIVA_AGENDADOR_MS).unref();
    });
}
tentarAgendador();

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
