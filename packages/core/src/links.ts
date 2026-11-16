// Links Inteligentes (Fase 9A): regras puras do redirecionador go.intelligentflow.app.br/<slug>.
// Uso: link curto para ENTRAR em canal/grupo (bio, story, anúncio). Nunca embrulha link de afiliado de produto.

export const SLUG_RESERVADOS = ['api', 'admin', 'www', 'go', 'l', 'r', 'login', 'painel', 'app', 'static', 'assets'] as const;

/** Anti-phishing: o destino só pode ser um destes hosts (comparação exata, sem subdomínio curinga). */
export const HOSTS_DESTINO_PERMITIDOS = [
  'chat.whatsapp.com',
  'wa.me',
  't.me',
  'telegram.me',
  'whatsapp.com',
  'instagram.com',
  'www.instagram.com',
  'painel-intelligentflow.netlify.app',
  'painel.intelligentflow.app.br',
  'intelligentflow.apponline.app.br',
] as const;

export const ROTACOES_LINK = ['unico', 'aleatorio'] as const;
export type RotacaoLink = (typeof ROTACOES_LINK)[number];
export const MAX_DESTINOS_LINK = 5;
export const CHAVES_UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;
export type ChaveUtm = (typeof CHAVES_UTM)[number];
export type UtmLink = Partial<Record<ChaveUtm, string>>;
export interface DestinoUrl {
  type: 'url';
  url: string;
}

const MAX_UTM = 100;
const MAX_REFERRER = 300;
const MAX_UA = 300;
const MAX_NOME = 80;

type Resultado<T> = { ok: true; valor: T } | { ok: false; erro: string };

export function validarSlug(entrada: unknown): Resultado<string> {
  if (typeof entrada !== 'string') return { ok: false, erro: 'Informe o endereço do link.' };
  const slug = entrada.trim().toLowerCase();
  if (!/^[a-z0-9-]{3,40}$/.test(slug)) return { ok: false, erro: 'O endereço deve ter de 3 a 40 caracteres, só letras minúsculas, números e hífen.' };
  if (slug.startsWith('-') || slug.endsWith('-')) return { ok: false, erro: 'O endereço não pode começar nem terminar com hífen.' };
  if ((SLUG_RESERVADOS as readonly string[]).includes(slug)) return { ok: false, erro: 'Esse endereço é reservado. Escolha outro.' };
  return { ok: true, valor: slug };
}

export function validarDestino(entrada: unknown): Resultado<DestinoUrl> {
  if (!entrada || typeof entrada !== 'object') return { ok: false, erro: 'Destino inválido.' };
  const d = entrada as Record<string, unknown>;
  if (d.type !== 'url') return { ok: false, erro: 'Nesta versão o destino só pode ser uma URL.' };
  if (typeof d.url !== 'string' || d.url.length > 500) return { ok: false, erro: 'Informe a URL do destino.' };
  let u: URL;
  try {
    u = new URL(d.url.trim());
  } catch {
    return { ok: false, erro: 'A URL do destino não é válida.' };
  }
  if (u.protocol !== 'https:') return { ok: false, erro: 'O destino precisa começar com https://.' };
  if (u.username || u.password) return { ok: false, erro: 'A URL do destino não pode ter usuário ou senha.' };
  if (u.port) return { ok: false, erro: 'A URL do destino não pode ter porta.' };
  if (!(HOSTS_DESTINO_PERMITIDOS as readonly string[]).includes(u.hostname.toLowerCase())) {
    return { ok: false, erro: `Destino não permitido (${u.hostname}). Use um link de grupo/canal do WhatsApp, Telegram ou Instagram.` };
  }
  return { ok: true, valor: { type: 'url', url: u.toString() } };
}

export function validarDestinos(entrada: unknown): Resultado<DestinoUrl[]> {
  if (!Array.isArray(entrada) || entrada.length < 1) return { ok: false, erro: 'Informe pelo menos um destino.' };
  if (entrada.length > MAX_DESTINOS_LINK) return { ok: false, erro: `Use no máximo ${MAX_DESTINOS_LINK} destinos.` };
  const lista: DestinoUrl[] = [];
  for (const [i, d] of entrada.entries()) {
    const r = validarDestino(d);
    if (!r.ok) return { ok: false, erro: entrada.length > 1 ? `Destino ${i + 1}: ${r.erro}` : r.erro };
    lista.push(r.valor);
  }
  return { ok: true, valor: lista };
}

/** Só as 5 chaves utm_*, valor em texto, aparado e cortado em 100 caracteres. Vazio não entra. */
export function utmDaQuery(query: URLSearchParams | Record<string, unknown> | null | undefined): UtmLink {
  const saida: UtmLink = {};
  if (!query) return saida;
  const ler = (k: string): unknown => (query instanceof URLSearchParams ? query.get(k) : Object.hasOwn(query, k) ? query[k] : undefined);
  for (const k of CHAVES_UTM) {
    const v = ler(k);
    if (typeof v !== 'string') continue;
    const limpo = semControle(v).trim().slice(0, MAX_UTM);
    if (limpo) saida[k] = limpo;
  }
  return saida;
}

/** UTM gravado no clique: o da requisição vence, o padrão do link preenche o que faltou. */
export function utmDoClique(query: URLSearchParams, padraoDoLink: unknown): UtmLink | null {
  const r = { ...utmDaQuery(padraoDoLink as Record<string, unknown>), ...utmDaQuery(query) };
  return Object.keys(r).length ? r : null;
}

export function validarUtmPadrao(entrada: unknown): Resultado<UtmLink> {
  if (entrada === undefined || entrada === null) return { ok: true, valor: {} };
  if (typeof entrada !== 'object' || Array.isArray(entrada)) return { ok: false, erro: 'UTM inválido.' };
  for (const [k, v] of Object.entries(entrada)) {
    if (!(CHAVES_UTM as readonly string[]).includes(k)) return { ok: false, erro: `Parâmetro ${k} não é aceito. Use só utm_source, utm_medium, utm_campaign, utm_content e utm_term.` };
    if (typeof v !== 'string' || v.length > MAX_UTM) return { ok: false, erro: `${k} deve ser um texto de até ${MAX_UTM} caracteres.` };
  }
  return { ok: true, valor: utmDaQuery(entrada as Record<string, unknown>) };
}

export interface DadosLink {
  name: string;
  slug: string;
  targets: DestinoUrl[];
  rotation: RotacaoLink;
  utm: UtmLink;
}

/** Valida o corpo de criar/editar. `exigirSlug: false` na edição (o endereço não muda depois de criado). */
export function validarLink(corpo: unknown, opcoes: { exigirSlug: boolean }): { ok: true; dados: Omit<DadosLink, 'slug'> & { slug?: string } } | { ok: false; erro: string } {
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) return { ok: false, erro: 'Requisição inválida.' };
  const b = corpo as Record<string, unknown>;
  const nome = typeof b.name === 'string' ? b.name.trim() : '';
  if (!nome) return { ok: false, erro: 'Dê um nome ao link.' };
  if (nome.length > MAX_NOME) return { ok: false, erro: `O nome pode ter até ${MAX_NOME} caracteres.` };
  let slug: string | undefined;
  if (opcoes.exigirSlug) {
    const s = validarSlug(b.slug);
    if (!s.ok) return s;
    slug = s.valor;
  }
  const destinos = validarDestinos(b.targets);
  if (!destinos.ok) return destinos;
  if (b.rotation === 'enche_e_passa') return { ok: false, erro: 'A rotação "enche e passa" ainda não está disponível (em breve).' };
  const rotacao = b.rotation ?? 'unico';
  if (!(ROTACOES_LINK as readonly unknown[]).includes(rotacao)) return { ok: false, erro: 'Rotação inválida.' };
  const utm = validarUtmPadrao(b.utm);
  if (!utm.ok) return utm;
  return { ok: true, dados: { name: nome, slug, targets: destinos.valor, rotation: rotacao as RotacaoLink, utm: utm.valor } };
}

/** `sorteio` em [0, 1). Rotação desconhecida cai no primeiro destino (nunca fica sem destino). Lista vazia → null. */
export function escolherDestino<T>(destinos: readonly T[], rotacao: string, sorteio: number): T | null {
  if (!destinos.length) return null;
  if (rotacao === 'aleatorio') {
    const i = Math.min(destinos.length - 1, Math.max(0, Math.floor(sorteio * destinos.length)));
    return destinos[i]!;
  }
  return destinos[0]!;
}

export type DispositivoClique = 'mobile' | 'desktop' | 'bot';

// Robôs de prévia de link (WhatsApp, Telegram, Facebook…) e rastreadores: não contam como clique de gente.
const RE_BOT =
  /bot\b|bot\/|crawler|spider|slurp|facebookexternalhit|facebot|whatsapp\/|telegrambot|twitterbot|slackbot|discordbot|linkedinbot|skypeuripreview|preview|headless|curl\/|wget\/|python-requests|go-http-client|okhttp\/|axios\/|node-fetch|java\//i;
const RE_MOBILE = /android|iphone|ipad|ipod|mobile|opera mini|iemobile/i;

/** Regra simples de UA. UA vazio = bot (navegador de verdade sempre manda UA). */
export function deviceDoUserAgent(ua: string | null | undefined): DispositivoClique {
  if (!ua || !ua.trim()) return 'bot';
  if (RE_BOT.test(ua)) return 'bot';
  return RE_MOBILE.test(ua) ? 'mobile' : 'desktop';
}

/**
 * O que foi contado (link_clicks.kind, migration 0022): `visita` = abriu o link; `botao` = clicou no botão da página
 * ponte. Cliques hoje / 7 dias / total e a estatística usam SÓ `visita`; o botão é contado à parte.
 */
export const TIPOS_CLIQUE = ['visita', 'botao'] as const;
export type TipoClique = (typeof TIPOS_CLIQUE)[number];

/** Linha de link_clicks. Sem IP, de propósito (LGPD): não existe campo para ele. */
export interface CliqueParaGravar {
  kind: TipoClique;
  utm: UtmLink | null;
  referrer: string | null;
  user_agent: string | null;
  device: DispositivoClique;
  country: null;
}

function semControle(s: string): string {
  return s.replace(/[\u0000-\u001f\u007f]/g, '');
}

function cortar(v: string | null | undefined, max: number): string | null {
  if (!v) return null;
  const limpo = semControle(v).trim().slice(0, max);
  return limpo || null;
}

export function montarClique(p: { tipo: TipoClique; query: URLSearchParams; utmPadrao: unknown; referrer?: string | null; userAgent?: string | null }): CliqueParaGravar {
  return {
    kind: p.tipo,
    utm: utmDoClique(p.query, p.utmPadrao),
    referrer: cortar(p.referrer, MAX_REFERRER),
    user_agent: cortar(p.userAgent, MAX_UA),
    device: deviceDoUserAgent(p.userAgent),
    country: null,
  };
}

/** ISO do início (00:00 em Brasília) do dia `diasAtras` dias antes de `agoraMs`. Mesma janela de `serieSeteDias`. */
export function inicioDiaBrtIso(agoraMs: number, diasAtras: number): string {
  const dia = new Date(agoraMs - 3 * 3_600_000 - diasAtras * 86_400_000).toISOString().slice(0, 10);
  return new Date(Date.parse(`${dia}T00:00:00Z`) + 3 * 3_600_000).toISOString();
}

/** Conta cliques por rótulo (ordem decrescente). Chave ausente vira `semRotulo`. */
export function contarPor<T>(linhas: readonly T[], chave: (l: T) => string | null | undefined, semRotulo: string): { rotulo: string; total: number }[] {
  const m = new Map<string, number>();
  for (const l of linhas) {
    const k = chave(l) || semRotulo;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].map(([rotulo, total]) => ({ rotulo, total })).sort((a, b) => b.total - a.total || a.rotulo.localeCompare(b.rotulo));
}
