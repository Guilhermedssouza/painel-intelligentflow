// Duas contas (A e B) com bot conectado, instância de WhatsApp e destinos, prontas para os testes.

import type { ClienteApiMl } from '../src/marketplaces/apiMl';
import { randomBytes } from 'node:crypto';
import type { AdminAuth } from '../src/admin/auth';
import { criarApp, criarServicoDoApp, type Deps } from '../src/app';
import type { ArmazenamentoImagens } from '../src/links/armazenamento';
import { cifrar, paraBytea } from '../src/cripto';
import { contextoToken } from '../src/telegram/rotas';
import { hashSegredo } from '../src/telegram/segredo';
import { BancoFalso } from './bancoFalso';
import { telegramFalso, type Resposta } from './telegramFalso';
import { criarApiEvolution } from '../src/whatsapp/evolution';
import type { Adaptadores } from '../src/marketplaces/registro';
import type { FerramentasImagem } from '../src/telegram/envio';
import { CHAVE_EVOLUTION, evolutionFalsa, type OpcoesEvolutionFalsa } from './evolutionFalsa';

export const CHAVE_LICENCA_TESTE = 'chave-de-teste-das-licencas-0123456789abcdef';
export const A = { user: '0a000000-0000-4000-a000-000000000001', conta: 'aaaaaaaa-0000-4000-a000-000000000001', jwt: 'jwt-da-a' };
export const B = { user: '0b000000-0000-4000-a000-000000000002', conta: 'bbbbbbbb-0000-4000-a000-000000000002', jwt: 'jwt-da-b' };
export const DESTINO_A = 'da000000-0000-4000-a000-000000000001';
export const DESTINO_B = 'db000000-0000-4000-a000-000000000002';
export const TOKEN_A = '1111111:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA_a';
export const TOKEN_B = '2222222:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB_b';
export const SEGREDO_A = 'segredo-webhook-da-conta-a';
export const SEGREDO_B = 'segredo-webhook-da-conta-b';
export const INSTANCIA_A = 'if-aaaaaaaa';
export const INSTANCIA_B = 'if-bbbbbbbb';
export const GRUPO_WA_A = 'dc000000-0000-4000-a000-000000000001';
export const GRUPO_WA_B = 'dd000000-0000-4000-a000-000000000002';
export const JID_A = '120363000000000001@g.us';
export const JID_B = '120363000000000002@g.us';

export function cenario(
  respostas: Record<string, Resposta | Resposta[]> = {},
  opcoes: {
    agora?: () => number;
    evolution?: OpcoesEvolutionFalsa;
    semEvolution?: boolean;
    gruposWa?: boolean;
    adaptadores?: Adaptadores;
    imagem?: FerramentasImagem;
    aleatorio?: () => number;
    /** Espera entre posts da rodada (o teste avança o relógio). */
    esperarRodada?: (ms: number, sinal: AbortSignal) => Promise<void>;
    timeoutMarketplaceMs?: number;
    /** API oficial do ML falsa (7A.7): sem ela o item de catálogo fica adiado, nunca sai sem conferência. */
    apiMl?: ClienteApiMl;
    fetchLinkCurto?: typeof fetch;
    prazoLinkCurtoMs?: number;
    linksHost?: string;
    armazenamentoImagens?: ArmazenamentoImagens;
    limiteCliquesPorMinuto?: number;
    /** Supabase Auth falso da administração (ver admin.test.ts). */
    admin?: AdminAuth;
    /** Estado do agendador para o /health (ver conta.test.ts). */
    estadoAgendador?: () => 'iniciando' | 'rodando' | 'falhou';
    /** Plano da conta A (padrão 'owner', ilimitado, como a conta do dono). A B é sempre 'owner'. */
    planoA?: 'owner' | 'trial' | 'basico' | 'profissional';
    /** ADMIN_EXIGE_AAL2 (padrão desligado). */
    adminExigeAal2?: boolean;
    /** CORTE_LEITURA_POR_TICK: avaliarAvisos lê automation_runs, dispatches e automation_groups em lote. */
    corteLeituraPorTick?: boolean;
    /** Troca o validador de token (testes do aal usam o de verdade, com um Supabase falso). */
    validarToken?: Deps['validarToken'];
    /** aal da sessão de cada JWT do cenário (padrão aal1: só senha). */
    aal?: 'aal1' | 'aal2';
    /** Chave do HMAC das licenças (padrão: uma chave de teste; null = sem chave, rotas de licença dão 503). */
    chaveLicenca?: string | null;
    /** CORTE_AVISOS_DIFERENCA: avaliarAvisos lê os alertas abertos uma vez e só age na diferença. */
    corteAvisosDiferenca?: boolean;
    /** CORTE_COLUNAS (padrão desligado). */
    corteColunas?: boolean;
  } = {},
) {
  const chave = randomBytes(32);
  const banco = new BancoFalso();
  const tg = telegramFalso(respostas);
  const evo = evolutionFalsa(opcoes.evolution);

  banco.linhas('account_members').push(
    { account_id: A.conta, user_id: A.user, role: 'owner' },
    { account_id: B.conta, user_id: B.user, role: 'owner' },
  );
  for (const [conta, token, segredo, bot] of [
    [A.conta, TOKEN_A, SEGREDO_A, 'bot_da_a'],
    [B.conta, TOKEN_B, SEGREDO_B, 'bot_da_b'],
  ] as const) {
    const c = cifrar(token, chave, contextoToken(conta));
    banco.linhas('channel_telegram').push({
      account_id: conta,
      bot_username: bot,
      token_ciphertext: paraBytea(c.ciphertext),
      token_iv: paraBytea(c.iv),
      token_tag: paraBytea(c.tag),
      webhook_secret: hashSegredo(segredo),
      status: 'conectado',
    });
  }
  banco.linhas('destinations').push(
    { id: DESTINO_A, account_id: A.conta, channel: 'telegram', external_id: '-100111', name: 'Grupo da A', active: true, is_admin: true },
    { id: DESTINO_B, account_id: B.conta, channel: 'telegram', external_id: '-100222', name: 'Grupo da B', active: true, is_admin: true },
  );

  // WhatsApp: nome da instância só em accounts (como o gatilho de cadastro faz); a linha de
  // channel_whatsapp da A já existe (migration 0005), a da B o worker cria sob demanda.
  banco.linhas('accounts').push({ id: A.conta, whatsapp_instance: INSTANCIA_A, plan_id: opcoes.planoA ?? 'owner' }, { id: B.conta, whatsapp_instance: INSTANCIA_B, plan_id: 'owner' });
  // Planos como no banco real (0001/0017): limites aplicados no servidor desde 30/10/2026.
  const tudo = ['transmissao', 'monitoramento', 'links', 'paginas_ponte', 'campanhas'];
  banco.linhas('plans').push(
    { id: 'owner', name: 'Dono', max_groups: null, max_marketplaces: null, max_dispatches_day: null, min_interval_min: 15, features: tudo },
    { id: 'trial', name: 'Teste Gratuito', max_groups: 1, max_marketplaces: 1, max_dispatches_day: 50, min_interval_min: 60, features: [] },
    { id: 'basico', name: 'Básico', max_groups: 3, max_marketplaces: 3, max_dispatches_day: 50, min_interval_min: 60, features: [] },
    { id: 'profissional', name: 'Profissional', max_groups: 10, max_marketplaces: 4, max_dispatches_day: null, min_interval_min: 15, features: ['transmissao', 'monitoramento'] },
  );
  banco.linhas('channel_whatsapp').push({ account_id: A.conta, instance_name: INSTANCIA_A, status: 'desconectado' });
  // Grupos WA (um por conta) só quando o teste pede: os testes do Telegram contam os destinos.
  if (opcoes.gruposWa) {
    banco.linhas('destinations').push(
      { id: GRUPO_WA_A, account_id: A.conta, channel: 'whatsapp', external_id: JID_A, name: 'Ofertas WA da A', active: true },
      { id: GRUPO_WA_B, account_id: B.conta, channel: 'whatsapp', external_id: JID_B, name: 'Ofertas WA da B', active: true },
    );
  }

  // "Enviar agora" roda em segundo plano: o teste espera por ele com aguardarEnvios().
  const emSegundoPlano: Promise<unknown>[] = [];
  const esperas: number[] = [];

  const usuarios: Record<string, string> = { [A.jwt]: A.user, [B.jwt]: B.user };
  const depsApp: Deps = {
    db: banco,
    validarToken: opcoes.validarToken ?? (async (jwt) => (usuarios[jwt] ? { userId: usuarios[jwt]!, aal: opcoes.aal ?? 'aal1' } : null)),
    adminExigeAal2: opcoes.adminExigeAal2,
    admin: opcoes.admin,
    chamarTelegram: tg.chamar,
    chave,
    urlPublica: 'https://api.exemplo.invalid',
    versao: 'teste',
    agora: opcoes.agora,
    evolution: opcoes.semEvolution ? undefined : criarApiEvolution({ url: 'http://evolution:8080', apiKey: CHAVE_EVOLUTION, fetchFn: evo.fetchFn }),
    esperar: async () => undefined,
    adaptadores: opcoes.adaptadores ?? {},
    imagem: opcoes.imagem,
    segundoPlano: (p) => void emSegundoPlano.push(p),
    esperarEnvio: async (ms) => void esperas.push(ms),
    aleatorio: opcoes.aleatorio ?? (() => 0.5),
    esperarRodada: opcoes.esperarRodada,
    timeoutMarketplaceMs: opcoes.timeoutMarketplaceMs,
    apiMl: opcoes.apiMl,
    fetchLinkCurto: opcoes.fetchLinkCurto,
    prazoLinkCurtoMs: opcoes.prazoLinkCurtoMs,
    linksHost: opcoes.linksHost,
    armazenamentoImagens: opcoes.armazenamentoImagens,
    limiteCliquesPorMinuto: opcoes.limiteCliquesPorMinuto,
    estadoAgendador: opcoes.estadoAgendador,
    chaveLicenca: opcoes.chaveLicenca === null ? undefined : (opcoes.chaveLicenca ?? CHAVE_LICENCA_TESTE),
    corteAvisosDiferenca: opcoes.corteAvisosDiferenca,
    corteColunas: opcoes.corteColunas,
    corteLeituraPorTick: opcoes.corteLeituraPorTick,
  };
  const automacoes = criarServicoDoApp(depsApp);
  const app = criarApp({ ...depsApp, automacoes });
  const aguardarEnvios = async () => {
    while (emSegundoPlano.length) await emSegundoPlano.shift();
  };

  /** Requisição autenticada como `quem` (A ou B). */
  const pedir = (quem: { jwt: string } | null, metodo: string, caminho: string, corpo?: unknown, headers: Record<string, string> = {}) =>
    app.request(caminho, {
      method: metodo,
      headers: {
        ...(quem ? { authorization: `Bearer ${quem.jwt}` } : {}),
        ...(corpo !== undefined ? { 'content-type': 'application/json' } : {}),
        ...headers,
      },
      body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
    });

  const canal = (conta: string) => banco.linhas('channel_telegram').find((l) => l.account_id === conta)!;
  const destino = (id: string) => banco.linhas('destinations').find((l) => l.id === id)!;

  const canalWa = (conta: string) => banco.linhas('channel_whatsapp').find((l) => l.account_id === conta);

  return { app, banco, tg, evo, chave, pedir, canal, canalWa, destino, aguardarEnvios, esperas, automacoes };
}
