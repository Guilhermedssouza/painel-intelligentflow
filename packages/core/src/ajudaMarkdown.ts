// Central de ajuda: leitor de um Markdown pequeno e seguro (só o que os artigos usam).
// Devolve uma árvore de blocos; quem renderiza (React) NUNCA usa HTML cru, então texto do artigo não vira tag.
// Suportado: # título, ## e ### subtítulos, parágrafos, listas (- ou 1.), > aviso, **negrito**, `código`, [texto](link).
// Links: só https://, /rota-interna ou #âncora. Qualquer outro (javascript:, data:, http:) vira texto puro.

export type Inline =
  | { tipo: 'texto'; texto: string }
  | { tipo: 'negrito'; texto: string }
  | { tipo: 'codigo'; texto: string }
  | { tipo: 'link'; texto: string; href: string };

export type Bloco =
  | { tipo: 'h2' | 'h3'; texto: string }
  | { tipo: 'p'; itens: Inline[] }
  | { tipo: 'aviso'; itens: Inline[] }
  | { tipo: 'ul' | 'ol'; itens: Inline[][] };

export interface ArtigoAjuda {
  slug: string;
  titulo: string;
  resumo: string;
  ordem: number;
  blocos: Bloco[];
}

/** Só https, caminho interno ("/ajuda/x", nunca "//outro-site") e âncora. */
export function hrefSeguro(href: string): string | null {
  const h = href.trim();
  if (/^https:\/\/[^\s]+$/i.test(h)) return h;
  if (/^\/(?!\/)[^\s]*$/.test(h)) return h;
  if (/^#[\w-]+$/.test(h)) return h;
  return null;
}

const INLINE = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;

export function lerInline(linha: string): Inline[] {
  const saida: Inline[] = [];
  let ultimo = 0;
  for (const m of linha.matchAll(INLINE)) {
    const inicio = m.index ?? 0;
    if (inicio > ultimo) saida.push({ tipo: 'texto', texto: linha.slice(ultimo, inicio) });
    if (m[1] !== undefined) saida.push({ tipo: 'negrito', texto: m[1] });
    else if (m[2] !== undefined) saida.push({ tipo: 'codigo', texto: m[2] });
    else {
      const href = hrefSeguro(m[4] ?? '');
      // Link inseguro: mostra só o texto, sem o endereço.
      saida.push(href ? { tipo: 'link', texto: m[3] ?? '', href } : { tipo: 'texto', texto: m[3] ?? '' });
    }
    ultimo = inicio + m[0].length;
  }
  if (ultimo < linha.length) saida.push({ tipo: 'texto', texto: linha.slice(ultimo) });
  return saida;
}

function textoPuro(itens: Inline[]): string {
  return itens.map((i) => i.texto).join('');
}

/**
 * Formato do arquivo: a 1ª linha é "# Título"; o 1º parágrafo é o resumo (aparece na lista);
 * a ordem vem do prefixo numérico do nome do arquivo ("02-conectar-shopee.md").
 */
export function lerArtigoAjuda(nomeArquivo: string, markdown: string): ArtigoAjuda | null {
  const nome = nomeArquivo.split('/').pop()?.replace(/\.md$/i, '') ?? '';
  const m = /^(\d+)-(.+)$/.exec(nome);
  const ordem = m ? Number(m[1]) : 999;
  const slug = (m ? m[2] : nome) ?? '';
  if (!/^[a-z0-9-]+$/.test(slug)) return null;

  const linhas = markdown.replace(/\r\n?/g, '\n').split('\n');
  let titulo = '';
  const blocos: Bloco[] = [];
  let paragrafo: string[] = [];
  let lista: { tipo: 'ul' | 'ol'; itens: Inline[][] } | null = null;
  let aviso: string[] = [];

  const fecharParagrafo = () => {
    if (paragrafo.length) blocos.push({ tipo: 'p', itens: lerInline(paragrafo.join(' ')) });
    paragrafo = [];
  };
  const fecharLista = () => {
    if (lista) blocos.push(lista);
    lista = null;
  };
  const fecharAviso = () => {
    if (aviso.length) blocos.push({ tipo: 'aviso', itens: lerInline(aviso.join(' ')) });
    aviso = [];
  };
  const fecharTudo = () => {
    fecharParagrafo();
    fecharLista();
    fecharAviso();
  };

  for (const bruta of linhas) {
    const linha = bruta.trimEnd();
    if (!linha.trim()) {
      fecharTudo();
      continue;
    }
    const h1 = /^#\s+(.+)$/.exec(linha);
    if (h1) {
      fecharTudo();
      if (!titulo) titulo = (h1[1] ?? '').trim();
      continue;
    }
    const h = /^(#{2,3})\s+(.+)$/.exec(linha);
    if (h) {
      fecharTudo();
      blocos.push({ tipo: h[1] === '##' ? 'h2' : 'h3', texto: (h[2] ?? '').trim() });
      continue;
    }
    const q = /^>\s?(.*)$/.exec(linha);
    if (q) {
      fecharParagrafo();
      fecharLista();
      aviso.push((q[1] ?? '').trim());
      continue;
    }
    const item = /^(?:([-*])|(\d+)\.)\s+(.+)$/.exec(linha);
    if (item) {
      fecharParagrafo();
      fecharAviso();
      const tipo = item[1] ? 'ul' : 'ol';
      if (lista && lista.tipo !== tipo) fecharLista();
      lista ??= { tipo, itens: [] };
      lista.itens.push(lerInline((item[3] ?? '').trim()));
      continue;
    }
    fecharLista();
    fecharAviso();
    paragrafo.push(linha.trim());
  }
  fecharTudo();

  if (!titulo) return null;
  const primeiro = blocos.find((b) => b.tipo === 'p');
  const resumo = primeiro && primeiro.tipo === 'p' ? textoPuro(primeiro.itens) : '';
  return { slug, titulo, resumo, ordem, blocos };
}

/** Lê todos os arquivos (nome → conteúdo) e devolve os artigos na ordem; arquivo inválido ou slug repetido é ignorado. */
export function carregarArtigosAjuda(arquivos: Record<string, string>): ArtigoAjuda[] {
  const vistos = new Set<string>();
  const lista: ArtigoAjuda[] = [];
  for (const [nome, conteudo] of Object.entries(arquivos)) {
    const a = lerArtigoAjuda(nome, conteudo);
    if (!a || vistos.has(a.slug)) continue;
    vistos.add(a.slug);
    lista.push(a);
  }
  return lista.sort((x, y) => x.ordem - y.ordem || x.titulo.localeCompare(y.titulo, 'pt-BR'));
}
