import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { exigirConta, type ComConta, type ValidarToken } from './conta';
import type { Db } from './db';
import type { ChamarTelegram } from './telegram/api';
import { rotasTelegram } from './telegram/rotas';
import { LimiteTeste } from './telegram/teste';
import { rotasWebhook } from './telegram/webhook';

/** Só o painel (produção e dev local) chama o worker pelo navegador. */
export const ORIGENS_PADRAO = ['https://painel-intelligentflow.netlify.app', 'http://localhost:5173'];

export interface Deps {
  db: Db;
  validarToken: ValidarToken;
  chamarTelegram: ChamarTelegram;
  chave: Buffer;
  urlPublica: string;
  versao: string;
  origens?: string[];
  agora?: () => number;
}

const iniciadoEm = Date.now();

export function criarApp(deps: Deps): Hono {
  const app = new Hono();
  const agora = deps.agora ?? Date.now;

  app.use('*', secureHeaders());
  app.use('*', bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ ok: false, erro: 'Requisição grande demais.' }, 413) }));

  app.get('/health', (c) => {
    c.header('cache-control', 'no-store');
    return c.json({
      ok: true,
      servico: 'intelligentflow-worker',
      versao: deps.versao,
      uptime_s: Math.round((Date.now() - iniciadoEm) / 1000),
      agora: new Date().toISOString(),
    });
  });

  // Webhooks: públicos (autenticação própria), sem CORS.
  app.route('/', rotasWebhook({ db: deps.db }));

  // Rotas do painel: CORS + JWT do Supabase + conta.
  const painel = new Hono<ComConta>();
  painel.use(
    '*',
    cors({
      origin: deps.origens ?? ORIGENS_PADRAO,
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['authorization', 'content-type'],
      maxAge: 600,
    }),
  );
  painel.use('*', exigirConta({ db: deps.db, validarToken: deps.validarToken }));
  painel.route(
    '/',
    rotasTelegram({
      db: deps.db,
      chamar: deps.chamarTelegram,
      chave: deps.chave,
      urlPublica: deps.urlPublica,
      limiteTeste: new LimiteTeste(10_000),
      agora,
    }),
  );
  app.route('/', painel);

  app.notFound((c) => c.json({ ok: false, erro: 'rota não encontrada' }, 404));
  app.onError((e, c) => {
    // Nunca logar corpo de requisição nem token: só o nome e a mensagem do erro.
    console.error(`[worker] erro em ${c.req.method} ${c.req.path}: ${e.name}: ${e.message}`);
    return c.json({ ok: false, erro: 'Erro interno no worker. Tente de novo; se continuar, veja os logs.' }, 500);
  });
  return app;
}
