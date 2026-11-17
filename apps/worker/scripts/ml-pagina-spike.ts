// Fase 7A.7 (parte 1, DESCOBERTA) — spike de uso único: o preço da PÁGINA de catálogo do Mercado Livre bate com o do banco?
//
// NÃO é código de produção (regra 2 do CLAUDE.md): nada daqui é importado pelo worker. É SÓ LEITURA: lê `queue_items` e
// `marketplace_credentials` (GET no PostgREST), baixa páginas do ML e imprime. Não escreve no banco, não enfileira, não envia.
// Nunca imprime cookie, token, chave nem a credencial: toda saída passa por `limpar()` e as URLs saem sem `?query`.
//
// COMO RODAR NA VPS (copie e cole; o container if-worker já tem SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY e CREDENTIALS_KEY).
// O script é autossuficiente (só Node 22 + fetch) e NÃO mexe no checkout de produção nem no container em execução:
//
//   cd /opt/intelligentflow && git fetch origin claude/nifty-gates-hri97q && git show origin/claude/nifty-gates-hri97q:apps/worker/scripts/ml-pagina-spike.ts > /tmp/ml-pagina-spike.ts && docker cp /tmp/ml-pagina-spike.ts if-worker:/tmp/ml-pagina-spike.ts && docker exec if-worker node --experimental-strip-types /tmp/ml-pagina-spike.ts | tee ~/ml-pagina-spike-$(date +%F-%H%M).txt
//
// Depois de rodar, apague a cópia do container:   docker exec if-worker rm -f /tmp/ml-pagina-spike.ts
// A saída não tem segredo: pode colar inteira de volta na conversa.
//
// Opções (depois do nome do arquivo):
//   --conta <uuid>        conta dona da sessão do ML (obrigatório só se houver mais de uma loja ML conectada)
//   --itens 5             quantos itens de catálogo ler do banco (padrão 5)
//   --leituras 15         total de leituras seguidas COM sessão (as primeiras --itens são a comparação; o resto repete os itens) (padrão 15)
//   --pausa-ms 2500       pausa entre leituras (padrão 2500 ms)
//   --sem-anonimo         pula a rodada SEM cookie (a que mostra se o preço depende de estar logado)
//   --html-amostra        grava em /tmp o trecho do HTML ao redor do preço de cada item (PODE ter dado pessoal da conta: confira antes de enviar)
//   --autoteste           roda só o extrator contra amostras SINTÉTICAS (sem rede, sem banco); serve para conferir o script
//
// Segurança da conta de afiliado: o script PARA sozinho no primeiro 429, no primeiro CAPTCHA/verificação, ou em 2 respostas 403 seguidas.

import { createDecipheriv } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const HOST_OK = /(^|\.)mercadolivre\.com\.br$/i;
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
const MAX_SALTOS = 5;
const TIMEOUT_MS = 20_000;

// ===== Segredos: nada sai sem passar por aqui =====

const segredos = new Set<string>();
/** Registra um valor secreto (e cada par do cookie) para ser apagado de qualquer texto impresso. */
function protegerSegredo(valor: string | undefined): void {
  if (valor && valor.length >= 6) segredos.add(valor);
}
function limpar(texto: string): string {
  let t = texto;
  for (const s of [...segredos].sort((a, b) => b.length - a.length)) t = t.split(s).join('[oculto]');
  return t;
}
const imprimir = (linha = ''): void => console.log(limpar(linha));

/** URL sem `?query` e sem `#fragmento` (podem carregar token). */
function urlSegura(url: string): string {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname}`;
  } catch {
    return '(url inválida)';
  }
}

// ===== Argumentos =====

interface Args {
  conta?: string;
  itens: number;
  leituras: number;
  pausaMs: number;
  anonimo: boolean;
  htmlAmostra: boolean;
  autoteste: boolean;
}
function lerArgs(argv: string[]): Args {
  const a: Args = { itens: 5, leituras: 15, pausaMs: 2500, anonimo: true, htmlAmostra: false, autoteste: false };
  const inteiro = (v: string | undefined, nome: string, min: number, max: number): number => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${nome} precisa ser um inteiro entre ${min} e ${max}.`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--conta') a.conta = argv[++i];
    else if (k === '--itens') a.itens = inteiro(argv[++i], '--itens', 1, 10);
    else if (k === '--leituras') a.leituras = inteiro(argv[++i], '--leituras', 1, 30);
    else if (k === '--pausa-ms') a.pausaMs = inteiro(argv[++i], '--pausa-ms', 500, 60_000);
    else if (k === '--sem-anonimo') a.anonimo = false;
    else if (k === '--html-amostra') a.htmlAmostra = true;
    else if (k === '--autoteste') a.autoteste = true;
    else throw new Error(`Opção desconhecida: ${k}`);
  }
  if (a.conta && !/^[0-9a-f-]{36}$/i.test(a.conta)) throw new Error('--conta precisa ser um UUID.');
  return a;
}

// ===== Banco (só leitura, PostgREST) =====

interface ItemBanco {
  id: string;
  external_id: string;
  url: string;
  price_cents: number;
  original_price_cents: number | null;
  discount_pct: number | null;
  created_at: string;
  status: string;
  source: string;
}

async function lerRest<T>(base: string, chave: string, caminho: string): Promise<T> {
  const r = await fetch(`${base}/rest/v1/${caminho}`, { method: 'GET', headers: { apikey: chave, authorization: `Bearer ${chave}`, accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!r.ok) throw new Error(`Banco respondeu HTTP ${r.status} em /${caminho.split('?')[0]}.`);
  return (await r.json()) as T;
}

const deBytea = (v: unknown): Buffer => {
  if (typeof v !== 'string' || !v.startsWith('\\x')) throw new Error('valor bytea inválido');
  return Buffer.from(v.slice(2), 'hex');
};

/** Mesma limpeza do adaptador (`validar`): tira "Cookie:", quebras de linha e pares com caractere fora de 0x20–0x7E. */
function cookieLimpo(bruto: string): string {
  const colado = bruto.replace(/^cookie:\s*/i, '').replace(/\s*[\r\n]+\s*/g, ' ').trim();
  return colado.split(';').map((p) => p.trim()).filter((p) => p && /^[\x20-\x7E]+$/.test(p)).join('; ');
}

async function abrirSessao(base: string, chaveSrv: string, conta: string | undefined): Promise<{ conta: string; cookie: string }> {
  const lojas = await lerRest<{ account_id: string; status: string }[]>(
    base,
    chaveSrv,
    `marketplace_credentials?select=account_id,status&marketplace=eq.mercadolivre${conta ? `&account_id=eq.${conta}` : ''}`,
  );
  if (!lojas.length) throw new Error('Nenhuma credencial do Mercado Livre encontrada.');
  const ativas = lojas.filter((l) => l.status === 'conectado');
  if (ativas.length !== 1) {
    throw new Error(
      `Preciso de exatamente 1 conta com o ML conectado (achei ${ativas.length}, de ${lojas.length} credenciais). Rode de novo com --conta <uuid>.`,
    );
  }
  const contaId = ativas[0]!.account_id;
  const [linha] = await lerRest<Record<string, unknown>[]>(
    base,
    chaveSrv,
    `marketplace_credentials?select=secret_ciphertext,secret_iv,secret_tag&marketplace=eq.mercadolivre&account_id=eq.${contaId}`,
  );
  if (!linha?.secret_ciphertext) throw new Error('A credencial do Mercado Livre está sem segredo salvo.');
  const chave = Buffer.from(process.env.CREDENTIALS_KEY ?? '', 'base64');
  if (chave.length !== 32) throw new Error('CREDENTIALS_KEY ausente ou com tamanho errado neste ambiente.');
  let obj: { cookie?: string };
  try {
    const dc = createDecipheriv('aes-256-gcm', chave, deBytea(linha.secret_iv));
    dc.setAAD(Buffer.from(`marketplace_credentials.secret:mercadolivre:${contaId}`, 'utf8')); // mesmo contexto do worker (rotas.ts)
    dc.setAuthTag(deBytea(linha.secret_tag));
    obj = JSON.parse(Buffer.concat([dc.update(deBytea(linha.secret_ciphertext)), dc.final()]).toString('utf8'));
  } catch {
    throw new Error('Não consegui abrir a credencial (CREDENTIALS_KEY diferente da usada para salvar?).');
  }
  const cookie = cookieLimpo(String(obj.cookie ?? ''));
  if (cookie.length < 20) throw new Error('Cookie salvo inválido.');
  protegerSegredo(cookie);
  for (const par of cookie.split(';')) {
    protegerSegredo(par.trim());
    protegerSegredo(par.slice(par.indexOf('=') + 1).trim());
  }
  return { conta: contaId, cookie };
}

// ===== Download da página =====

type Classe = 'ok' | 'login' | 'captcha' | '403' | '429' | 'http_erro' | 'vazio' | 'rede';
interface Leitura {
  classe: Classe;
  status: number;
  ms: number;
  bytes: number;
  saltos: number;
  urlFinal: string;
  html: string;
}

const RE_CAPTCHA = /captcha|recaptcha|hcaptcha|verifica[çc][ãa]o de seguran[çc]a|n[ãa]o [ée] um rob[ôo]|account-verification|\/gz\/account-verification/i;
const caminhoDeLogin = (u: URL): boolean => /(^|\/)(login|lgz|registration)(\/|$)/i.test(u.pathname) || /^(www\.)?mercadolibre\.com$/i.test(u.host) || /^(www\.)?mercadolivre\.com$/i.test(u.host);

/** GET da página seguindo no máximo MAX_SALTOS redirecionamentos, SÓ dentro de mercadolivre.com.br (o cookie nunca vai para outro host). */
async function lerPagina(url: string, cookie: string | null): Promise<Leitura> {
  const inicio = Date.now();
  const falha = (classe: Classe, status = 0, saltos = 0, urlFinal = url, html = ''): Leitura => ({ classe, status, ms: Date.now() - inicio, bytes: html.length, saltos, urlFinal, html });
  let atual = url;
  for (let salto = 0; salto <= MAX_SALTOS; salto++) {
    const u = new URL(atual);
    if (!HOST_OK.test(u.hostname)) {
      return falha(caminhoDeLogin(u) ? 'login' : 'http_erro', 0, salto, atual); // saiu do domínio: não segue (e não manda cookie)
    }
    let r: Response;
    try {
      r = await fetch(atual, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          'user-agent': USER_AGENT,
          accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'accept-language': 'pt-BR,pt;q=0.9',
          ...(cookie ? { cookie } : {}),
        },
      });
    } catch (e) {
      return { ...falha('rede', 0, salto, atual), bytes: 0 };
    }
    if (r.status >= 300 && r.status < 400) {
      const destino = r.headers.get('location');
      await r.body?.cancel().catch(() => undefined);
      if (!destino) return falha('http_erro', r.status, salto, atual);
      const prox = new URL(destino, atual);
      if (caminhoDeLogin(prox)) return falha('login', r.status, salto + 1, prox.toString());
      atual = prox.toString();
      continue;
    }
    const html = await r.text().catch(() => '');
    const base = { status: r.status, ms: Date.now() - inicio, bytes: html.length, saltos: salto, urlFinal: atual, html };
    // O CAPTCHA do ML chega como redirecionamento para /captcha/wall/... e a página dele responde HTTP 200: classificar pela URL FINAL, não só pelo status.
    if (/(^|\/)captcha(\/|$)/i.test(u.pathname)) return { ...base, classe: 'captcha' };
    if (r.status === 429) return { ...base, classe: '429' };
    if (r.status === 403) return { ...base, classe: RE_CAPTCHA.test(html) ? 'captcha' : '403' };
    if (RE_CAPTCHA.test(html) && html.length < 60_000) return { ...base, classe: 'captcha' };
    if (r.status >= 400) return { ...base, classe: 'http_erro' };
    if (html.length < 2_000) return { ...base, classe: 'vazio' };
    return { ...base, classe: 'ok' };
  }
  return falha('http_erro', 0, MAX_SALTOS, atual); // redirecionamentos demais
}

// ===== Extração do preço (HIPÓTESES a confirmar com a saída real: o script diz de qual fonte veio cada número) =====

interface Candidato {
  fonte: string;
  atual?: number; // centavos
  original?: number; // centavos
  descontoPct?: number;
  obs?: string;
}

/** "29.9" / "29.90" (JSON, ponto decimal) → centavos. */
const centavosJson = (n: unknown): number | undefined => {
  const v = typeof n === 'string' ? Number(n) : typeof n === 'number' ? n : NaN;
  return Number.isFinite(v) && v > 0 && v < 10_000_000 ? Math.round(v * 100) : undefined;
};

function blocosJsonLd(html: string): unknown[] {
  const saida: unknown[] = [];
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      saida.push(JSON.parse(m[1]!));
    } catch {
      /* JSON-LD quebrado: ignora */
    }
  }
  return saida;
}

function* percorrer(no: unknown, caminho = '$', profundidade = 0): Generator<{ no: Record<string, unknown>; caminho: string }> {
  if (profundidade > 14 || no === null || typeof no !== 'object') return;
  if (Array.isArray(no)) {
    for (let i = 0; i < Math.min(no.length, 200); i++) yield* percorrer(no[i], `${caminho}[]`, profundidade + 1);
    return;
  }
  yield { no: no as Record<string, unknown>, caminho };
  for (const [k, v] of Object.entries(no)) yield* percorrer(v, `${caminho}.${k}`, profundidade + 1);
}

function viaJsonLd(html: string): Candidato[] {
  const achados: Candidato[] = [];
  for (const bloco of blocosJsonLd(html)) {
    for (const { no } of percorrer(bloco)) {
      const tipo = String(no['@type'] ?? '');
      if (!/Offer/i.test(tipo)) continue;
      if (/AggregateOffer/i.test(tipo)) {
        achados.push({ fonte: 'json-ld AggregateOffer', atual: centavosJson(no.lowPrice), obs: `lowPrice/highPrice: é a FAIXA de vários vendedores, não o preço do comprador${no.highPrice ? ` (high=${String(no.highPrice)})` : ''}` });
      } else {
        const preco = centavosJson(no.price) ?? centavosJson((no.priceSpecification as Record<string, unknown> | undefined)?.price);
        if (preco) achados.push({ fonte: 'json-ld Offer', atual: preco, obs: no.priceCurrency && no.priceCurrency !== 'BRL' ? `moeda ${String(no.priceCurrency)}` : undefined });
      }
    }
  }
  return achados;
}

function viaMeta(html: string): Candidato[] {
  const achados: Candidato[] = [];
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const nome = /(?:itemprop|property|name)=["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    const conteudo = /content=["']([^"']*)["']/i.exec(tag)?.[1];
    if (nome && conteudo && /^(price|product:price:amount|og:price:amount)$/.test(nome)) {
      const c = centavosJson(conteudo);
      if (c) achados.push({ fonte: `meta ${nome}`, atual: c });
    }
  }
  return achados;
}

/** Estado embutido: <script> com JSON (ex.: __PRELOADED_STATE__ ou application/json). Procura pares price/original_price. */
function viaEstado(html: string): Candidato[] {
  const achados: Candidato[] = [];
  const textos: { rotulo: string; texto: string }[] = [];
  for (const m of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)) {
    const corpo = m[1]!.trim();
    if (corpo.length < 50) continue;
    const marcador = /(__PRELOADED_STATE__|__NORDIC_RENDERING_CTX__|window\.__[A-Z_]+__)\s*=\s*/.exec(corpo);
    if (marcador) {
      const ini = corpo.indexOf('{', marcador.index + marcador[0].length - 1);
      if (ini >= 0) textos.push({ rotulo: marcador[1]!, texto: corpo.slice(ini, corpo.lastIndexOf('}') + 1) });
    } else if (/type=["']application\/json["']/i.test(m[0].slice(0, 200)) && corpo.startsWith('{')) {
      textos.push({ rotulo: 'script application/json', texto: corpo });
    }
  }
  for (const { rotulo, texto } of textos) {
    let json: unknown;
    try {
      json = JSON.parse(texto);
    } catch {
      continue;
    }
    for (const { no, caminho } of percorrer(json)) {
      const preco = centavosJson(no.price ?? (no.current_price as Record<string, unknown> | undefined)?.value);
      const orig = centavosJson(no.original_price ?? no.previous_price ?? (no.previous_price as Record<string, unknown> | undefined)?.value);
      if (preco && (no.original_price !== undefined || no.previous_price !== undefined || no.current_price !== undefined)) {
        achados.push({ fonte: `estado ${rotulo} ${caminho}`, atual: preco, original: orig && orig > preco ? orig : undefined });
        if (achados.length >= 6) return achados;
      }
    }
  }
  return achados;
}

/** "36 reais com 14 centavos" / "36 reais" → centavos. */
function aria(texto: string): number | undefined {
  const m = /(\d[\d.]*)\s+reais?(?:\s+com\s+(\d{1,2})\s+centavos?)?/i.exec(texto);
  if (!m) return undefined;
  return Math.round((Number(m[1]!.replace(/\./g, '')) + Number(m[2] ?? 0) / 100) * 100);
}

/** DOM do ML (classes `andes-money-amount`). Pega o 1º preço atual e o 1º preço "previous" na ordem do documento. */
function viaDom(html: string): Candidato[] {
  const atuais: number[] = [];
  const anteriores: number[] = [];
  for (const m of html.matchAll(/<(?:span|s)\b[^>]*class=["']([^"']*andes-money-amount[^"']*)["'][^>]*>/gi)) {
    const classes = m[1]!;
    if (/andes-money-amount__(fraction|cents|currency|discount|combo)/.test(classes)) continue;
    const trecho = html.slice(m.index!, m.index! + 900);
    const rotulo = /aria-label=["']([^"']+)["']/i.exec(trecho)?.[1];
    let c = rotulo ? aria(rotulo) : undefined;
    if (c === undefined) {
      const f = /andes-money-amount__fraction[^>]*>\s*([\d.]+)\s*</i.exec(trecho)?.[1];
      const cs = /andes-money-amount__cents[^>]*>\s*(\d{1,2})\s*</i.exec(trecho)?.[1];
      if (f) c = Math.round((Number(f.replace(/\./g, '')) + Number(cs ?? 0) / 100) * 100);
    }
    if (c === undefined || c <= 0) continue;
    (/andes-money-amount--previous|andes-money-amount--cents-comma[^"']*previous|--previous/.test(classes) ? anteriores : atuais).push(c);
  }
  if (!atuais.length) return [];
  const distintos = new Set(atuais);
  const desc = /(\d{1,2})\s*%\s*OFF/i.exec(html)?.[1];
  return [
    {
      fonte: 'dom andes-money-amount',
      atual: atuais[0],
      original: anteriores.find((a) => a > atuais[0]!),
      descontoPct: desc ? Number(desc) : undefined,
      obs: distintos.size > 1 ? `${distintos.size} valores atuais distintos na página (outros vendedores/parcelas): confirme que o 1º é o do comprador` : undefined,
    },
  ];
}

function extrairPreco(html: string): Candidato[] {
  return [...viaJsonLd(html), ...viaEstado(html), ...viaMeta(html), ...viaDom(html)].filter((c) => c.atual !== undefined);
}

/** Marcadores presentes na página: responde "o preço vem no HTML ou só depois do JS?" sem depender de adivinhar a fonte certa. */
function mapaDaPagina(html: string): string {
  const tem = (re: RegExp): string => (re.test(html) ? 'sim' : 'não');
  return [
    `bytes=${html.length}`,
    `json-ld=${blocosJsonLd(html).length}`,
    `__PRELOADED_STATE__=${tem(/__PRELOADED_STATE__/)}`,
    `andes-money-amount=${(html.match(/andes-money-amount\b/g) ?? []).length}`,
    `meta-price=${tem(/itemprop=["']price["']/i)}`,
    `"OFF"=${tem(/\d\s*%\s*OFF/i)}`,
    `noscript-aviso-js=${tem(/enable javascript|ative o javascript|habilite o javascript/i)}`,
  ].join(' ');
}

/** Sinais de CEP/localização expostos pela página (só o rótulo; o valor do CEP é dado de endereço e NÃO é impresso). */
function sinaisDeCep(html: string): string {
  const s: string[] = [];
  if (/Enviar para|Receber em|Calcular (o )?frete|Informe seu CEP|Digite seu CEP/i.test(html)) s.push('bloco de frete/CEP');
  if (/zip_?code|zipCode|"cep"|postal_?code/i.test(html)) s.push('campo zip/cep no estado');
  if (/\b\d{5}-?\d{3}\b/.test(html)) s.push('há um CEP escrito na página');
  return s.length ? s.join(', ') : 'nenhum sinal';
}

/** Ids MLB encontrados no JSON-LD/estado e na URL canônica: ajuda a dizer se external_id é do produto de catálogo ou do anúncio. */
function idsDaPagina(html: string, externalId: string): { canonico?: string; noJsonLd: string[]; externalIdAparece: boolean } {
  const canonico = /<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i.exec(html)?.[1] ?? /<meta[^>]+property=["']og:url["'][^>]*content=["']([^"']+)["']/i.exec(html)?.[1];
  const ids = new Set<string>();
  for (const bloco of blocosJsonLd(html)) {
    for (const m of JSON.stringify(bloco).matchAll(/MLBU?\d{6,}/g)) ids.add(m[0]);
  }
  return { canonico: canonico ? urlSegura(canonico) : undefined, noJsonLd: [...ids].slice(0, 6), externalIdAparece: html.includes(externalId) };
}

// ===== Formatação e comparação =====

const brl = (c: number | null | undefined): string => (c === null || c === undefined ? '—' : `R$ ${(c / 100).toFixed(2).replace('.', ',')}`);
const descontoDe = (atual: number, original?: number | null): number | undefined => (original && original > atual ? Math.round((1 - atual / original) * 100) : undefined);
const pct = (p: number | null | undefined): string => (p === null || p === undefined ? '—' : `${Math.round(Number(p))}% OFF`);
const idadeH = (iso: string): string => `${Math.round((Date.now() - Date.parse(iso)) / 3_600_000)} h`;

function veredito(banco: ItemBanco, c: Candidato | undefined): string {
  if (!c || c.atual === undefined) return 'SEM PREÇO NA PÁGINA';
  const dif = c.atual - banco.price_cents;
  const dPag = c.descontoPct ?? descontoDe(c.atual, c.original);
  const dBanco = banco.discount_pct === null ? undefined : Number(banco.discount_pct);
  const partes = [dif === 0 ? 'preço IGUAL' : `preço DIVERGE (${dif > 0 ? '+' : '-'}${brl(Math.abs(dif))}${dif > 0 ? ': comprador paga MAIS que o banco' : ': comprador paga MENOS'})`];
  if (dPag !== undefined && dBanco !== undefined) partes.push(Math.abs(dPag - dBanco) <= 1 ? 'desconto igual' : `desconto DIVERGE (banco ${Math.round(dBanco)}% × página ${dPag}%)`);
  else if (dPag === undefined && dBanco !== undefined && dBanco > 0) partes.push('página SEM preço original (banco tem desconto)');
  return partes.join(' | ');
}

function linhaDoItem(i: number, total: number, banco: ItemBanco, leitura: Leitura): string {
  const cab = `[${i + 1}/${total}] ${banco.external_id} (${banco.status}/${banco.source}, no banco há ${idadeH(banco.created_at)})`;
  const bd = `banco: ${brl(banco.price_cents)} (de ${brl(banco.original_price_cents)}, ${pct(banco.discount_pct)})`;
  if (leitura.classe !== 'ok') return `${cab} | ${bd} | página: NÃO LIDA (${leitura.classe}, HTTP ${leitura.status || '—'})`;
  const cands = extrairPreco(leitura.html);
  const [p, ...resto] = cands;
  if (!p) return `${cab} | ${bd} | página: lida (${leitura.bytes} bytes) mas SEM PREÇO extraído | ${mapaDaPagina(leitura.html)}`;
  const dPag = p.descontoPct ?? descontoDe(p.atual!, p.original);
  const pg = `página: ${brl(p.atual)} (de ${brl(p.original)}, ${pct(dPag)}) [fonte: ${p.fonte}]`;
  const discordam = resto.filter((r) => r.atual !== p.atual);
  return `${cab} | ${bd} | ${pg} | ${veredito(banco, p)}${discordam.length ? ` | FONTES DISCORDAM: ${discordam.map((r) => `${brl(r.atual)} [${r.fonte}]`).join('; ')}` : ''}${p.obs ? ` | atenção: ${p.obs}` : ''}`;
}

const dormir = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Trecho do HTML em volta do 1º "andes-money-amount"/JSON-LD, para olhar a estrutura. Só com --html-amostra. */
function amostraDoHtml(html: string): string {
  const i = Math.max(0, html.search(/andes-money-amount|application\/ld\+json/i) - 400);
  return html.slice(i, i + 3000);
}

// ===== Autoteste (SINTÉTICO: fixtures escritas à mão a partir de convenções públicas, NÃO são HTML real do ML) =====

function autoteste(): void {
  const falhas: string[] = [];
  const confere = (nome: string, ok: boolean): void => {
    if (!ok) falhas.push(nome);
    imprimir(`${ok ? 'ok   ' : 'FALHA'} ${nome}`);
  };
  const ld = `<script type="application/ld+json">{"@type":"Product","offers":{"@type":"Offer","price":"36.14","priceCurrency":"BRL"}}</script>`;
  confere('json-ld Offer', extrairPreco(ld)[0]?.atual === 3614);
  const agg = `<script type="application/ld+json">{"@type":"Product","offers":{"@type":"AggregateOffer","lowPrice":29.9,"highPrice":59.9}}</script>`;
  confere('json-ld AggregateOffer é marcado como faixa', /FAIXA/.test(extrairPreco(agg)[0]?.obs ?? ''));
  const estado = `<script>window.__PRELOADED_STATE__ = {"a":{"b":{"price":36.14,"original_price":63.9}}};</script>${'x'.repeat(10)}`;
  const e = extrairPreco(estado)[0];
  confere('estado __PRELOADED_STATE__ (atual e original)', e?.atual === 3614 && e?.original === 6390);
  confere('meta itemprop=price', extrairPreco(`<meta itemprop="price" content="1299.90">`)[0]?.atual === 129990);
  const dom = `<s class="andes-money-amount andes-money-amount--previous" aria-label="63 reais com 90 centavos"></s><span class="andes-money-amount andes-money-amount--cents-superscript" aria-label="36 reais com 14 centavos"></span><span>43% OFF</span>`;
  const d = extrairPreco(dom)[0];
  confere('dom aria-label (atual, original, desconto)', d?.atual === 3614 && d?.original === 6390 && d?.descontoPct === 43);
  const domFracao = `<span class="andes-money-amount"><span class="andes-money-amount__fraction">1.299</span><span class="andes-money-amount__cents">90</span></span>`;
  confere('dom fração + centavos com milhar', extrairPreco(domFracao)[0]?.atual === 129990);
  confere('sem preço → nenhum candidato', extrairPreco('<html>nada</html>').length === 0);
  confere('veredito aponta divergência e sentido', /DIVERGE.*MAIS/.test(veredito({ price_cents: 3314, discount_pct: 48 } as ItemBanco, { fonte: 'x', atual: 3614, original: 6390 })));
  confere('veredito igual', /preço IGUAL.*desconto igual/.test(veredito({ price_cents: 3614, discount_pct: 43 } as ItemBanco, { fonte: 'x', atual: 3614, original: 6390 })));
  segredos.clear();
  protegerSegredo('cookie-super-secreto-123');
  confere('limpar() apaga o segredo', !limpar('olha cookie-super-secreto-123 aqui').includes('secreto'));
  confere('caminho /captcha/wall/ é CAPTCHA mesmo com HTTP 200', /(^|\/)captcha(\/|$)/i.test(new URL('https://www.mercadolivre.com.br/captcha/wall/web-risk-verification/logged').pathname));
  confere('urlSegura corta a query', urlSegura('https://www.mercadolivre.com.br/p/MLB1?token=abc#x') === 'www.mercadolivre.com.br/p/MLB1');
  if (falhas.length) {
    imprimir(`\nAUTOTESTE FALHOU: ${falhas.join('; ')}`);
    process.exitCode = 1;
  } else imprimir('\nAUTOTESTE OK (extrator conferido só contra amostras sintéticas; o HTML real ainda não foi visto).');
}

// ===== Principal =====

async function main(): Promise<void> {
  const args = lerArgs(process.argv.slice(2));
  if (args.autoteste) return autoteste();

  const base = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
  const chaveSrv = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  if (!base || !chaveSrv) throw new Error('Faltam SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (rode dentro do container if-worker).');
  protegerSegredo(chaveSrv);

  const sessao = await abrirSessao(base, chaveSrv, args.conta);
  const itens = await lerRest<ItemBanco[]>(
    base,
    chaveSrv,
    `queue_items?select=id,external_id,url,price_cents,original_price_cents,discount_pct,created_at,status,source&marketplace=eq.mercadolivre&ml_catalog=is.true&account_id=eq.${sessao.conta}&order=created_at.desc&limit=${args.itens}`,
  );
  if (!itens.length) throw new Error('Nenhum item de catálogo do Mercado Livre em queue_items para esta conta.');

  imprimir(`Spike ML página × banco — ${new Date().toISOString()} — ${itens.length} itens, ${args.leituras} leituras com sessão, pausa ${args.pausaMs} ms`);
  imprimir('Só leitura. Sessão: a MESMA credencial do worker (só o cabeçalho Cookie; sem X-Csrf-Token, que o worker usa só em POST).');
  imprimir('Itens do banco são os MAIS RECENTES; se o "no banco há" for grande, parte da divergência é só o preço ter mudado desde a coleta.\n');

  // ---- 1) Comparação com sessão + teste de limite (N leituras seguidas) ----
  imprimir('=== 1. COM SESSÃO: banco × página ===');
  const log: string[] = [];
  let seguidos403 = 0;
  let seguidosRede = 0;
  let parou = '';
  const porItem: Leitura[] = [];
  for (let n = 0; n < args.leituras && !parou; n++) {
    const item = itens[n % itens.length]!;
    if (n > 0) await dormir(args.pausaMs);
    const l = await lerPagina(item.url, sessao.cookie);
    log.push(`  leitura ${String(n + 1).padStart(2)}: ${item.external_id} → ${l.classe} HTTP ${l.status || '—'} ${l.ms} ms ${l.bytes} bytes saltos=${l.saltos}${l.classe === 'login' ? ` destino=${urlSegura(l.urlFinal)}` : ''}`);
    if (n < itens.length) {
      porItem.push(l);
      imprimir(linhaDoItem(n, itens.length, item, l));
      if (l.classe === 'ok') {
        const ids = idsDaPagina(l.html, item.external_id);
        const idUrl = /\/(?:p|up)\/(MLBU?\d+)/i.exec(new URL(item.url).pathname)?.[1];
        imprimir(
          `        ids: external_id=${item.external_id} | na url do banco=${idUrl ?? '(sem /p/ ou /up/)'} | canônica da página=${ids.canonico ?? '—'} | MLB no JSON-LD=${ids.noJsonLd.join(',') || '—'} | external_id aparece na página=${ids.externalIdAparece ? 'sim' : 'não'}`,
        );
        imprimir(`        mapa: ${mapaDaPagina(l.html)} | página final=${urlSegura(l.urlFinal)} | CEP: ${sinaisDeCep(l.html)}`);
        if (args.htmlAmostra) {
          const arq = `/tmp/ml-spike-${item.external_id}.html`;
          writeFileSync(arq, amostraDoHtml(l.html));
          imprimir(`        trecho do HTML salvo em ${arq} (pode ter dado pessoal da conta; não envie sem olhar)`);
        }
      }
    }
    seguidos403 = l.classe === '403' ? seguidos403 + 1 : 0;
    seguidosRede = l.classe === 'rede' ? seguidosRede + 1 : 0;
    if (l.classe === '429') parou = 'primeiro 429 (limite)';
    else if (l.classe === 'captcha') parou = 'CAPTCHA / verificação de segurança';
    else if (seguidos403 >= 2) parou = '2 respostas 403 seguidas';
    else if (seguidosRede >= 2) parou = '2 falhas de rede seguidas (a VPS alcança www.mercadolivre.com.br?)';
    else if (l.classe === 'login') parou = 'redirecionou para o login (sessão não vale para a página)';
  }

  imprimir('\n=== 2. LIMITE / BLOQUEIO em leituras seguidas (com sessão) ===');
  for (const l of log) imprimir(l);
  const cont = (cl: Classe): number => log.filter((l) => l.includes(`→ ${cl} `)).length;
  imprimir(`  resumo: ${log.length} leituras feitas | ok=${cont('ok')} 403=${cont('403')} 429=${cont('429')} captcha=${cont('captcha')} login=${cont('login')} vazio=${cont('vazio')} outros=${cont('http_erro') + cont('rede')}`);
  imprimir(
    parou
      ? `  PAROU: ${parou}. As leituras restantes NÃO foram feitas, de propósito.`
      : cont('ok') === log.length
        ? `  Sem bloqueio nas ${log.length} leituras (pausa ${args.pausaMs} ms). Isto não prova que não haja limite em volume maior.`
        : `  Nem todas as leituras foram ok (veja acima): NÃO dá para dizer que não há bloqueio.`,
  );

  // ---- 2) Sem cookie: o preço depende de estar logado? ----
  if (args.anonimo && !parou) {
    imprimir('\n=== 3. SEM COOKIE (anônimo): o preço muda por estar logado? ===');
    for (const [i, item] of itens.entries()) {
      await dormir(args.pausaMs);
      const anon = await lerPagina(item.url, null);
      const logado = porItem[i];
      const pa = anon.classe === 'ok' ? extrairPreco(anon.html)[0] : undefined;
      const pl = logado?.classe === 'ok' ? extrairPreco(logado.html)[0] : undefined;
      const veredicto = !pa || !pl ? 'não dá para comparar' : pa.atual === pl.atual ? 'MESMO preço logado e anônimo' : `DIFERENTE: anônimo ${brl(pa.atual)} × logado ${brl(pl.atual)}`;
      imprimir(`[${i + 1}/${itens.length}] ${item.external_id} | anônimo: ${anon.classe} HTTP ${anon.status || '—'} ${brl(pa?.atual)} | logado: ${brl(pl?.atual)} | ${veredicto}`);
      if (anon.classe === '429' || anon.classe === 'captcha') {
        imprimir(`  PAROU a rodada anônima: ${anon.classe}.`);
        break;
      }
    }
  }

  imprimir('\nFim. Nada foi gravado, enfileirado ou enviado. Cole esta saída inteira de volta (ela não contém cookie nem token).');
}

main().catch((e: unknown) => {
  imprimir(`ERRO: ${(e as Error).message ?? String(e)}`);
  process.exitCode = 1;
});
