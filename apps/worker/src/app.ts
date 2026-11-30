import { MAX_IMAGEM_BYTES } from '@intelligentflow/core';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { exigirConta, exigirRecursoDoPlano, type ComConta, type ValidarToken } from './conta';
import { log, redigirTexto } from './log';
import type { AdminAuth } from './admin/auth';
import { rotasAdmin } from './admin/rotas';
import { rotasBusca } from './busca/rotas';
import { EnvioPorConta, rotasFila } from './fila/rotas';
import { rotasManual } from './manual/rotas';
import { rotasGrupos } from './grupos/rotas';
import { rotasHistorico } from './historico/rotas';
import { rotasTransmissao } from './transmissao/rotas';
import { rotasConvite } from './convite/rotas';
import { rotasCampanhas } from './campanhas/rotas';
import { criarLimitesLicenca, rotasAssinatura, rotasLicencaPublica } from './licencas/rotas';
import { rotasMonitoramento } from './monitoramento/rotas';
import { rotasLinks } from './links/rotas';
import { rotasRedirect } from './links/redirect';
import { rotasPaginasPonte } from './links/rotasPaginas';
import type { ArmazenamentoImagens } from './links/armazenamento';
import type { FerramentasImagem } from './telegram/envio';
import { criarAdaptadores, type Adaptadores } from './marketplaces/registro';
import type { ClienteApiMl } from './marketplaces/apiMl';
import { criarRebuscador } from './marketplaces/lojaPronta';
import { rotasAutomacoes } from './automacoes/rotas';
import { criarServicoAutomacoes, type ServicoAutomacoes } from './automacoes/servico';
import { rotasMarketplaces } from './marketplaces/rotas';
import type { Db } from './db';
import type { ChamarTelegram } from './telegram/api';
import { rotasTelegram } from './telegram/rotas';
import { LimiteTeste } from './telegram/teste';
import { rotasWebhook } from './telegram/webhook';
import type { ApiEvolution } from './whatsapp/evolution';
import { CacheQr } from './whatsapp/qr';
import { rotasWhatsapp } from './whatsapp/rotas';
import { rotasWebhookWa } from './whatsapp/webhook';

/** Só o painel (produção e dev local) chama o worker pelo navegador. */
export const ORIGENS_PADRAO = [
  'https://painel-intelligentflow.netlify.app',
  'https://painel.intelligentflow.app.br',
  'https://intelligentflow.apponline.app.br',
  'http://localhost:5173',
];

export interface Deps {
  db: Db;
  validarToken: ValidarToken;
  /** Supabase Auth (service_role) para a administração. Sem ele, as rotas /admin respondem 503. */
  admin?: AdminAuth;
  chamarTelegram: ChamarTelegram;
  chave: Buffer;
  urlPublica: string;
  versao: string;
  origens?: string[];
  agora?: () => number;
  /** ADMIN_EXIGE_AAL2: as rotas /admin só aceitam sessão aal2 (senha + autenticador). Padrão desligado. */
  adminExigeAal2?: boolean;
  /** Chave do HMAC das licenças (LICENSE_HMAC_KEY). Sem ela as rotas de licença respondem 503. */
  chaveLicenca?: string;
  /** Cliente da Evolution API. Sem ele, as rotas /wa respondem 503 e o Telegram segue normal. */
  evolution?: ApiEvolution;
  /** Base do webhook da Evolution na rede interna (padrão http://if-worker:3000). */
  urlWebhookWa?: string;
  /** Espera entre tentativas na Evolution (o teste troca). */
  esperar?: (ms: number) => Promise<void>;
  /** Adaptadores de marketplace (o teste troca por versões com fetch falso). */
  adaptadores?: Adaptadores;
  /** Plano B da foto no Telegram (baixar a imagem e subir como arquivo). Sem ele, só texto. */
  imagem?: FerramentasImagem;
  /** Onde o "Enviar agora" em segundo plano é registrado (o teste espera por ele). */
  segundoPlano?: (p: Promise<unknown>) => void;
  /** Espera entre destinos de WhatsApp no envio (o teste troca por uma que não espera). */
  esperarEnvio?: (ms: number) => Promise<void>;
  /** [0, 1): sorteio do intervalo de 8–20 s (o teste fixa). */
  aleatorio?: () => number;
  /** Automações (rodadas, agendador). Sem ele o app cria um (o index.ts pluga o pg-boss nele). */
  automacoes?: ServicoAutomacoes;
  /** Espera entre posts da rodada (o teste avança o relógio em vez de esperar). */
  esperarRodada?: (ms: number, sinal: AbortSignal) => Promise<void>;
  /** Prazo por chamada à loja dentro da rodada (padrão 35 s; o teste encurta). */
  timeoutMarketplaceMs?: number;
  /** API oficial do ML para conferir o preço de catálogo (7A.7). Ausente (testes): item de catálogo fica adiado, nunca sai sem conferência. */
  apiMl?: ClienteApiMl;
  /** Rede e prazo do link curto do Disparar (o teste troca; padrão: fetch e 5 s). */
  fetchLinkCurto?: typeof fetch;
  prazoLinkCurtoMs?: number;
  /** Storage das imagens das Páginas Ponte. Sem ele, o envio de imagem responde 503 (o campo de link continua valendo). */
  armazenamentoImagens?: ArmazenamentoImagens;
  /** Host público do redirecionador de links (LINKS_HOST, ex.: go.intelligentflow.app.br). Sem ele, o redirecionador fica desligado. */
  linksHost?: string;
  /** Cliques por IP por minuto no redirecionador (padrão 60; o teste baixa). */
  limiteCliquesPorMinuto?: number;
  /** Intervalo mínimo entre coletas do Mercado Livre por grupo (padrão 12 h). */
  intervaloColetaMlMs?: number;
  /** CORTE_COLUNAS: monitorarWhatsapp lê só status; configDaAutomacao lê só peak_hours. Padrão desligado. */
  corteColunas?: boolean;
  /** CORTE_LEITURA_POR_TICK: avaliarAvisos lê automation_runs, dispatches e automation_groups em lote. */
  corteLeituraPorTick?: boolean;
  /**
   * Estado do agendador para o /health. 'falhou' devolve 503: sem isso o container ficava "healthy" com o agendador parado
   * (visto em 30/10 com a senha do banco errada) e nenhuma rodada acontecia. Ausente = não informado (testes, só envio manual).
   */
  estadoAgendador?: () => 'iniciando' | 'rodando' | 'falhou';
  /** CORTE_AVISOS_DIFERENCA: avaliarAvisos lê os alertas abertos uma vez e só age na diferença. */
  corteAvisosDiferenca?: boolean;
}

/** Peças do envio compartilhadas pelo "Enviar agora" e pelas rodadas da automação. */
export function depsDeEnvio(deps: Deps, adaptadores: Adaptadores) {
  const agora = deps.agora ?? Date.now;
  return {
    db: deps.db,
    chave: deps.chave,
    chamarTelegram: deps.chamarTelegram,
    imagem: deps.imagem,
    evolution: deps.evolution,
    esperar: deps.esperarEnvio ?? esperarPadrao,
    aleatorio: deps.aleatorio ?? Math.random,
    agora,
    rebuscar: criarRebuscador(deps.db, deps.chave, adaptadores, deps.timeoutMarketplaceMs),
    precoCatalogoMl: deps.apiMl ? (id: string) => deps.apiMl!.precoDoCatalogo(id) : undefined,
  };
}

export function criarServicoDoApp(deps: Deps): ServicoAutomacoes {
  const adaptadores = deps.adaptadores ?? criarAdaptadores();
  return criarServicoAutomacoes({ ...depsDeEnvio(deps, adaptadores), adaptadores, esperarRodada: deps.esperarRodada, segundoPlano: deps.segundoPlano, timeoutMarketplaceMs: deps.timeoutMarketplaceMs, intervaloColetaMlMs: deps.intervaloColetaMlMs, urlWebhookWa: (deps.urlWebhookWa ?? 'http://if-worker:3000').replace(/\/+$/, ''), corteAvisosDiferenca: deps.corteAvisosDiferenca, corteColunas: deps.corteColunas, corteLeituraPorTick: deps.corteLeituraPorTick });
}

const iniciadoEm = Date.now();
export type { ServicoAutomacoes };
const esperarPadrao = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Tarefa em segundo plano (Enviar agora, Rodar agora) que NUNCA falha em silêncio: o que escapar vai para o log.
 * `destino` (testes) recebe a promessa já protegida, para poder esperar por ela.
 */
export function segundoPlanoQueRegistra(destino?: (p: Promise<unknown>) => void): (p: Promise<unknown>) => void {
  return (p) => {
    const protegida = p.catch((e) => log.erro(`[segundo-plano] tarefa falhou: ${(e as Error)?.name ?? 'Error'}: ${(e as Error)?.message ?? String(e)}`));
    (destino ?? ((x) => void x))(protegida);
  };
}

export function criarApp(deps: Deps): Hono {
  const app = new Hono();
  const agora = deps.agora ?? Date.now;
  // Um limite só para "Enviar mensagem de teste": 1 a cada 10 s por conta, somando Telegram e WhatsApp.
  const limiteTeste = new LimiteTeste(10_000);
  const qrs = new CacheQr();

  // Redirecionador público (Fase 9A): no Host LINKS_HOST só ele responde; no host da API nada muda.
  const segundoPlanoLinks = segundoPlanoQueRegistra(deps.segundoPlano);
  if (deps.linksHost) {
    const host = deps.linksHost.toLowerCase();
    const redirect = rotasRedirect({ db: deps.db, agora, aleatorio: deps.aleatorio ?? Math.random, segundoPlano: segundoPlanoLinks, host, limitePorMinuto: deps.limiteCliquesPorMinuto });
    app.use('*', async (c, next) => {
      const h = (c.req.header('host') ?? new URL(c.req.url).host).toLowerCase().replace(/:\d+$/, '');
      if (h === host) return redirect.fetch(c.req.raw);
      await next();
    });
  }

  app.use('*', secureHeaders());
  // 64 KB para tudo, menos o envio de imagem da Página Ponte (até 1 MB + folga; a rota dá a mensagem certa para o que passar do limite).
  app.use('*', (c, next) =>
    bodyLimit({
      maxSize: c.req.path === '/imagens-ponte' ? MAX_IMAGEM_BYTES + 1024 : 64 * 1024,
      onError: (ctx) => ctx.json({ ok: false, erro: 'Requisição grande demais.' }, 413),
    })(c, next),
  );

  app.get('/health', (c) => {
    c.header('cache-control', 'no-store');
    // Público: diz só o estado do agendador, nunca o motivo (o motivo fica no log do worker).
    const agendador = deps.estadoAgendador?.();
    const ok = agendador !== 'falhou';
    return c.json(
      {
        ok,
        servico: 'intelligentflow-worker',
        versao: deps.versao,
        uptime_s: Math.round((Date.now() - iniciadoEm) / 1000),
        agora: new Date().toISOString(),
        ...(agendador ? { agendador } : {}),
      },
      ok ? 200 : 503,
    );
  });

  // Webhooks: públicos (autenticação própria), sem CORS.
  app.route('/', rotasWebhook({ db: deps.db }));
  app.route('/', rotasWebhookWa({ db: deps.db, chave: deps.chave, qrs, agora }));

  // Cadastro por licença: público (a licença é a credencial), com CORS e limite de tentativas próprios.
  const limitesLicenca = criarLimitesLicenca();
  app.route('/', rotasLicencaPublica({ db: deps.db, admin: deps.admin, chaveLicenca: deps.chaveLicenca, agora, limites: limitesLicenca, origens: deps.origens ?? ORIGENS_PADRAO }));

  // Rotas do painel: CORS + JWT do Supabase + conta.
  const painel = new Hono<ComConta>();
  painel.use(
    '*',
    cors({
      origin: deps.origens ?? ORIGENS_PADRAO,
      allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowHeaders: ['authorization', 'content-type'],
      maxAge: 600,
    }),
  );
  painel.use('*', exigirConta({ db: deps.db, validarToken: deps.validarToken, agora }));
  // Recursos de plano (Transmissão, Monitoramento, Links, Páginas Ponte) bloqueados na API, não só esmaecidos na tela.
  painel.use('*', exigirRecursoDoPlano(deps.db, deps.agora ?? Date.now));
  painel.route(
    '/',
    rotasTelegram({
      db: deps.db,
      chamar: deps.chamarTelegram,
      chave: deps.chave,
      urlPublica: deps.urlPublica,
      limiteTeste,
      agora,
    }),
  );
  painel.route(
    '/',
    rotasWhatsapp({
      db: deps.db,
      evolution: deps.evolution,
      chave: deps.chave,
      urlWebhook: (deps.urlWebhookWa ?? 'http://if-worker:3000').replace(/\/+$/, ''),
      qrs,
      limiteTeste,
      limiteConvite: new LimiteTeste(60_000),
      agora,
      esperar: deps.esperar,
    }),
  );
  const adaptadores = deps.adaptadores ?? criarAdaptadores();
  painel.route('/', rotasMarketplaces({ db: deps.db, chave: deps.chave, adaptadores, agora }));
  painel.route('/', rotasGrupos({ db: deps.db, agora }));
  painel.route('/', rotasConvite({ db: deps.db, evolution: deps.evolution, agora, esperar: deps.esperarEnvio ?? esperarPadrao, segundoPlano: segundoPlanoQueRegistra(deps.segundoPlano) }));
  painel.route(
    '/',
    rotasTransmissao({ db: deps.db, chave: deps.chave, chamarTelegram: deps.chamarTelegram, evolution: deps.evolution, agora, esperar: deps.esperarEnvio ?? esperarPadrao, segundoPlano: segundoPlanoQueRegistra(deps.segundoPlano) }),
  );
  painel.route('/', rotasBusca({ db: deps.db, chave: deps.chave, adaptadores, agora }));
  const segundoPlano = segundoPlanoQueRegistra(deps.segundoPlano);
  const envios = new EnvioPorConta();
  const depsFila = { ...depsDeEnvio({ ...deps, adaptadores }, adaptadores), segundoPlano, envios };
  painel.route('/', rotasFila(depsFila));
  painel.route('/', rotasManual({ ...depsFila, adaptadores, fetchFn: deps.fetchLinkCurto, prazoLinkCurtoMs: deps.prazoLinkCurtoMs }));
  const servico = deps.automacoes ?? criarServicoDoApp({ ...deps, adaptadores });
  painel.route('/', rotasAutomacoes({ db: deps.db, agora, servico, segundoPlano }));
  painel.route('/', rotasHistorico({ db: deps.db }));
  painel.route('/', rotasLinks({ db: deps.db, agora, linksHost: deps.linksHost }));
  painel.route('/', rotasPaginasPonte({ db: deps.db, agora, armazenamento: deps.armazenamentoImagens }));
  painel.route('/', rotasMonitoramento({ db: deps.db, agora }));
  painel.route('/', rotasCampanhas({ db: deps.db, agora }));
  painel.route('/', rotasAssinatura({ db: deps.db, chaveLicenca: deps.chaveLicenca, agora, limites: limitesLicenca }));
  painel.route('/', rotasAdmin({ db: deps.db, admin: deps.admin, exigeAal2: deps.adminExigeAal2, evolution: deps.evolution, agora, chaveLicenca: deps.chaveLicenca }));
  app.route('/', painel);

  app.notFound((c) => c.json({ ok: false, erro: 'rota não encontrada' }, 404));
  app.onError((e, c) => {
    // Nunca logar corpo de requisição nem token: só o nome e a mensagem do erro.
    console.error(redigirTexto(`[worker] erro em ${c.req.method} ${c.req.path}: ${e.name}: ${e.message}`));
    return c.json({ ok: false, erro: 'Erro interno no worker. Tente de novo; se continuar, veja os logs.' }, 500);
  });
  return app;
}
