// Popup da extensão. Fluxo: entrar com a conta do painel → ler a página aberta → escolher grupos → fila ou enviar agora.
// - Mercado Livre: lê a página (preço da página) e manda os dados ao worker, que revalida e gera o link de afiliado.
// - Shopee/AliExpress: manda só o endereço; o worker busca pela API oficial (igual ao Disparar).
// - Amazon: ainda não (a política de Associados só permite preço vindo da PA-API).
// Nada de innerHTML com dado de fora: tudo por textContent.

import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { formatarPreco, identificarProduto, identificarProdutoMl, ofertaDaPaginaMl, type Marketplace, type PaginaMl } from '@intelligentflow/core';
import { lerPaginaMl } from './leitor';

declare const __CONFIG__: { supabaseUrl: string; supabaseKey: string; workerUrl: string; painelUrl: string };
const CFG = __CONFIG__;

const app = document.getElementById('app')!;
const botaoSair = document.getElementById('sair') as HTMLButtonElement;

// ---------------------------------------------------------------- utilidades de tela

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> & { classe?: string } = {}, ...filhos: (Node | string | null)[]): HTMLElementTagNameMap[K] {
  const { classe, ...resto } = props;
  const e = Object.assign(document.createElement(tag), resto) as HTMLElementTagNameMap[K];
  if (classe) e.className = classe;
  for (const f of filhos) if (f !== null) e.append(f);
  return e;
}

function mostrar(...nos: (Node | string | null)[]) {
  app.replaceChildren(...nos.filter((n): n is Node | string => n !== null));
}

const mensagem = (texto: string, classe = 'suave') => el('p', { classe, textContent: texto });

// ---------------------------------------------------------------- sessão (chrome.storage.local)

const armazenamento = {
  getItem: async (k: string) => ((await chrome.storage.local.get(k))[k] as string | undefined) ?? null,
  setItem: async (k: string, v: string) => chrome.storage.local.set({ [k]: v }),
  removeItem: async (k: string) => chrome.storage.local.remove(k),
};

let supabase: SupabaseClient | null = null;

async function sessao(): Promise<Session | null> {
  const { data } = await supabase!.auth.getSession();
  return data.session;
}

/** Chama o worker com o token da sessão. Nunca lança. */
async function worker<T>(caminho: string, corpo: unknown): Promise<({ ok: true } & T) | { ok: false; erro: string; status?: number }> {
  const s = await sessao();
  if (!s) return { ok: false, erro: 'Sua sessão expirou. Entre de novo.' };
  try {
    const r = await fetch(`${CFG.workerUrl}${caminho}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${s.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify(corpo),
    });
    const j = (await r.json().catch(() => null)) as ({ ok: boolean } & Record<string, unknown>) | null;
    if (j && j.ok === true) return j as { ok: true } & T;
    return { ok: false, erro: typeof j?.erro === 'string' ? j.erro : `O servidor respondeu de um jeito inesperado (HTTP ${r.status}).`, status: r.status };
  } catch {
    return { ok: false, erro: 'Não consegui falar com o servidor. Confira a internet e tente de novo.' };
  }
}

// ---------------------------------------------------------------- telas

function telaLogin(erro?: string) {
  botaoSair.hidden = true;
  const email = el('input', { type: 'email', autocomplete: 'username', required: true });
  const senha = el('input', { type: 'password', autocomplete: 'current-password', required: true });
  const entrar = el('button', { classe: 'botao principal', type: 'submit', textContent: 'Entrar' });
  const form = el(
    'form',
    {},
    el('p', { classe: 'suave', textContent: 'Entre com a mesma conta do painel.' }),
    el('label', {}, 'Email', email),
    el('label', {}, 'Senha', senha),
    erro ? mensagem(erro, 'erro') : null,
    entrar,
  );
  form.style.display = 'grid';
  form.style.gap = '10px';
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    entrar.disabled = true;
    entrar.textContent = 'Entrando…';
    const { error } = await supabase!.auth.signInWithPassword({ email: email.value.trim(), password: senha.value });
    senha.value = '';
    if (error) return telaLogin(/invalid login/i.test(error.message) ? 'Email ou senha incorretos.' : 'Não consegui entrar. Tente de novo.');
    void telaProduto();
  });
  mostrar(form);
  email.focus();
}

interface Previa {
  marketplace: Marketplace;
  url: string;
  pagina?: PaginaMl;
  titulo: string;
  imagem: string;
  preco: number;
  antigo?: number;
  condicao?: string;
  aviso?: string;
}

const NOME_LOJA: Partial<Record<Marketplace, string>> = { mercadolivre: 'Mercado Livre', shopee: 'Shopee', aliexpress: 'AliExpress' };

/** Lê a aba ativa e monta a prévia do produto (ou devolve o motivo). */
async function lerProduto(): Promise<Previa | string> {
  const [aba] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = aba?.url ?? '';
  if (!aba?.id || !/^https:/.test(url)) return 'Abra a página de um produto do Mercado Livre, da Shopee ou do AliExpress.';
  if (/(^|\.)amazon\.com\.br$/i.test(new URL(url).hostname)) {
    return 'Amazon ainda não: a política de Associados da Amazon só permite divulgar preço obtido pela API oficial. Vamos liberar posts da Amazon sem preço quando a sua conta de Associado estiver regularizada.';
  }

  const ml = identificarProdutoMl(url);
  if (ml.ok || /mercadolivre\.com\.br$/i.test(new URL(url).hostname)) {
    if (!ml.ok) return ml.erro;
    const [r] = await chrome.scripting.executeScript({ target: { tabId: aba.id }, func: lerPaginaMl });
    const pagina = r?.result as PaginaMl | undefined;
    if (!pagina) return 'Não consegui ler a página. Recarregue a página do produto e tente de novo.';
    const lida = ofertaDaPaginaMl(pagina);
    if (!lida.ok) return lida.erro;
    const o = lida.oferta;
    const condicao = o.priceCondition && o.conditionalPrice ? `${formatarPreco(o.conditionalPrice)} ${o.priceCondition === 'pix' ? 'no Pix' : 'com cupom'}${o.price !== o.conditionalPrice ? ` (ou ${formatarPreco(o.price)} em outros meios)` : ''}` : undefined;
    return {
      marketplace: 'mercadolivre',
      url: pagina.url,
      pagina,
      titulo: o.title,
      imagem: o.imageUrl,
      preco: o.price,
      antigo: o.originalPrice,
      condicao,
      aviso: o.mlCatalog ? 'Produto de catálogo: o preço é o do vendedor que aparece na página agora (o mesmo que o link abre).' : undefined,
    };
  }

  const id = identificarProduto(url);
  if (!id.ok) return 'Abra a página de um produto do Mercado Livre, da Shopee ou do AliExpress.';
  const r = await worker<{ item: { title: string; image_url: string | null; price_cents: number; original_price_cents: number | null } }>('/manual/lookup', { url, origem: 'extensao' });
  if (!r.ok) return r.erro;
  return { marketplace: id.marketplace, url, titulo: r.item.title, imagem: r.item.image_url ?? '', preco: r.item.price_cents, antigo: r.item.original_price_cents ?? undefined };
}

interface Grupo {
  id: string;
  name: string;
  marketplaces: string[];
  active: boolean;
}

async function telaProduto() {
  botaoSair.hidden = false;
  mostrar(mensagem('Lendo a página…'));
  const lido = await lerProduto().catch(() => 'Não consegui ler a página. Recarregue e tente de novo.');
  if (typeof lido === 'string') return mostrar(mensagem(lido, 'aviso'));
  const previa: Previa = lido;

  const g = await supabase!.from('dispatch_groups').select('id, name, marketplaces, active').order('name');
  if (g.error) return mostrar(mensagem('Não consegui carregar os seus grupos. Tente de novo.', 'erro'));
  const grupos = ((g.data ?? []) as Grupo[]).filter((x) => x.marketplaces?.includes(previa.marketplace));

  const img = el('img', { alt: '', referrerPolicy: 'no-referrer' });
  if (/^https:\/\//.test(previa.imagem)) img.src = previa.imagem;
  const cartao = el(
    'div',
    { classe: 'produto' },
    img,
    el(
      'div',
      {},
      el('div', { classe: 'titulo', textContent: previa.titulo }),
      previa.antigo ? el('div', { classe: 'riscado', textContent: formatarPreco(previa.antigo) }) : null,
      el('div', { classe: 'preco', textContent: formatarPreco(previa.preco) }),
      previa.condicao ? el('div', { classe: 'suave', textContent: previa.condicao }) : null,
      el('div', { classe: 'suave', textContent: NOME_LOJA[previa.marketplace] ?? previa.marketplace }),
    ),
  );

  if (grupos.length === 0) {
    return mostrar(cartao, mensagem(`Nenhum grupo de disparo com ${NOME_LOJA[previa.marketplace]}. Crie ou edite um grupo no painel.`, 'aviso'));
  }

  const marcados = new Set<string>(grupos.length === 1 ? [grupos[0]!.id] : []);
  const lista = el(
    'div',
    { classe: 'grupos' },
    ...grupos.map((gr) => {
      const caixa = el('input', { type: 'checkbox', checked: marcados.has(gr.id) });
      caixa.addEventListener('change', () => (caixa.checked ? marcados.add(gr.id) : marcados.delete(gr.id)));
      return el('label', {}, caixa, `${gr.name}${gr.active ? '' : ' (pausado)'}`);
    }),
  );
  const cupom = el('input', { type: 'text', maxLength: 60, placeholder: 'Opcional' });
  const resultado = el('div');
  const fila = el('button', { classe: 'botao', textContent: 'Colocar na fila' });
  const agora = el('button', { classe: 'botao principal', textContent: 'Enviar agora' });

  async function mandar(enviarAgora: boolean) {
    if (marcados.size === 0) return resultado.replaceChildren(mensagem('Escolha pelo menos um grupo.', 'erro'));
    if (marcados.size > 10) return resultado.replaceChildren(mensagem('Escolha no máximo 10 grupos.', 'erro'));
    fila.disabled = agora.disabled = true;
    resultado.replaceChildren(mensagem(enviarAgora ? 'Enviando…' : 'Colocando na fila…'));
    const r = await worker<{ enviando: boolean; itens: unknown[] }>('/manual/queue', {
      url: previa.url,
      ...(previa.pagina ? { pagina: previa.pagina } : {}),
      origem: 'extensao',
      itens: [...marcados].map((group_id) => ({ group_id })),
      coupon: cupom.value.trim() || null,
      enviar_agora: enviarAgora,
    });
    fila.disabled = agora.disabled = false;
    if (!r.ok) return resultado.replaceChildren(mensagem(r.erro, 'erro'));
    const n = r.itens.length;
    const link = el('a', { href: `${CFG.painelUrl}/${enviarAgora ? 'historico' : 'producao'}`, target: '_blank', rel: 'noopener', textContent: enviarAgora ? 'Ver no Histórico' : 'Ver na Produção' });
    link.style.color = 'var(--ciano)';
    resultado.replaceChildren(mensagem(enviarAgora ? `Enviando para ${n} grupo(s).` : `Na fila de ${n} grupo(s).`, 'ok'), link);
  }
  fila.addEventListener('click', () => void mandar(false));
  agora.addEventListener('click', () => void mandar(true));

  mostrar(
    cartao,
    previa.aviso ? mensagem(previa.aviso) : null,
    el('div', {}, el('div', { classe: 'suave', textContent: 'Grupos' }), lista),
    el('label', {}, 'Cupom', cupom),
    el('div', { classe: 'acoes' }, fila, agora),
    resultado,
  );
}

// ---------------------------------------------------------------- início

botaoSair.addEventListener('click', async () => {
  await supabase?.auth.signOut().catch(() => undefined);
  telaLogin();
});

(async () => {
  if (!CFG.supabaseUrl || !CFG.supabaseKey || !CFG.workerUrl) return mostrar(mensagem('Extensão sem configuração. Baixe de novo pelo painel (página Extensão).', 'erro'));
  supabase = createClient(CFG.supabaseUrl, CFG.supabaseKey, {
    auth: { storage: armazenamento, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
  if (await sessao()) void telaProduto();
  else telaLogin();
})();
