// Páginas Ponte (Fase 9B): página exibida antes do grupo, ligada a um Link Inteligente.
// Funções puras: validar o que o usuário digitou e montar o HTML COMPLETO. Nada que o usuário digita entra no HTML sem escape,
// e os IDs de pixel só entram no <script> depois de passar por regex estrito.

export interface TemaPonte {
  fundo: string;
  texto: string;
  botao: string;
  textoBotao: string;
}

/** Escuro, com botão azul da marca. */
export const TEMA_PONTE_PADRAO: TemaPonte = { fundo: '#0B1220', texto: '#E5E7EB', botao: '#3B82F6', textoBotao: '#FFFFFF' };

export const BOTAO_PONTE_PADRAO = 'Entrar no grupo';
export const MAX_TITULO_PONTE = 80;
export const MAX_TEXTO_PONTE = 600;
export const MAX_BOTAO_PONTE = 30;
export const MAX_IMAGEM_PONTE = 500;

export interface PaginaPonte {
  title: string | null;
  body: string | null;
  image_url: string | null;
  button_text: string | null;
  theme: unknown;
  meta_pixel_id: string | null;
  ga_id: string | null;
}

export interface DadosPaginaPonte {
  title: string;
  body: string;
  image_url: string | null;
  button_text: string;
  theme: TemaPonte;
  meta_pixel_id: string | null;
  ga_id: string | null;
}

type Resultado<T> = { ok: true; valor: T } | { ok: false; erro: string };

const RE_COR = /^#[0-9a-fA-F]{6}$/;
const RE_PIXEL = /^[0-9]{5,20}$/;
const RE_GA = /^G-[A-Z0-9]{4,15}$/;

const CAMPOS_TEMA: { chave: keyof TemaPonte; rotulo: string }[] = [
  { chave: 'fundo', rotulo: 'fundo' },
  { chave: 'texto', rotulo: 'texto' },
  { chave: 'botao', rotulo: 'botão' },
  { chave: 'textoBotao', rotulo: 'texto do botão' },
];

function escaparPonte(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Cada cor inválida ou ausente volta para a do tema padrão. */
export function temaDaPagina(bruto: unknown): TemaPonte {
  const t = bruto && typeof bruto === 'object' && !Array.isArray(bruto) ? (bruto as Record<string, unknown>) : {};
  const saida = { ...TEMA_PONTE_PADRAO };
  for (const { chave } of CAMPOS_TEMA) {
    const v = t[chave];
    if (typeof v === 'string' && RE_COR.test(v.trim())) saida[chave] = v.trim().toUpperCase();
  }
  return saida;
}

/** Só https, sem usuário/senha, até 500 caracteres. Devolve a URL normalizada ou null. */
function urlHttpsSegura(entrada: unknown): string | null {
  if (typeof entrada !== 'string' || !entrada.trim() || entrada.trim().length > MAX_IMAGEM_PONTE) return null;
  try {
    const u = new URL(entrada.trim());
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function validarPaginaPonte(corpo: unknown): Resultado<DadosPaginaPonte> {
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) return { ok: false, erro: 'Requisição inválida.' };
  const b = corpo as Record<string, unknown>;
  const texto = (v: unknown) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim() : '');

  const title = texto(b.title);
  if (!title) return { ok: false, erro: 'Dê um título à página.' };
  if (title.length > MAX_TITULO_PONTE) return { ok: false, erro: `O título pode ter até ${MAX_TITULO_PONTE} caracteres.` };

  const body = texto(b.body);
  if (body.length > MAX_TEXTO_PONTE) return { ok: false, erro: `O texto pode ter até ${MAX_TEXTO_PONTE} caracteres.` };

  const botaoDigitado = b.button_text === undefined || b.button_text === null ? BOTAO_PONTE_PADRAO : texto(b.button_text);
  if (!botaoDigitado) return { ok: false, erro: 'O botão precisa de um texto.' };
  if (botaoDigitado.length > MAX_BOTAO_PONTE) return { ok: false, erro: `O texto do botão pode ter até ${MAX_BOTAO_PONTE} caracteres.` };

  let image_url: string | null = null;
  const imagem = texto(b.image_url);
  if (imagem) {
    image_url = urlHttpsSegura(imagem);
    if (!image_url) return { ok: false, erro: `A imagem precisa ser um link https:// de até ${MAX_IMAGEM_PONTE} caracteres.` };
  }

  const temaBruto = b.theme && typeof b.theme === 'object' && !Array.isArray(b.theme) ? (b.theme as Record<string, unknown>) : {};
  for (const { chave, rotulo } of CAMPOS_TEMA) {
    const v = temaBruto[chave];
    if (v === undefined || v === null || v === '') continue;
    if (typeof v !== 'string' || !RE_COR.test(v.trim())) return { ok: false, erro: `Cor de ${rotulo} inválida. Use o formato #RRGGBB.` };
  }

  let meta_pixel_id: string | null = null;
  const pixel = texto(b.meta_pixel_id);
  if (pixel) {
    if (!RE_PIXEL.test(pixel)) return { ok: false, erro: 'O ID do pixel da Meta deve ter só números (de 5 a 20 dígitos).' };
    meta_pixel_id = pixel;
  }

  let ga_id: string | null = null;
  const ga = texto(b.ga_id).toUpperCase();
  if (ga) {
    if (!RE_GA.test(ga)) return { ok: false, erro: 'O ID do Google Analytics deve ser como G-XXXXXXXXXX.' };
    ga_id = ga;
  }

  return { ok: true, valor: { title, body, image_url, button_text: botaoDigitado, theme: temaDaPagina(temaBruto), meta_pixel_id, ga_id } };
}

function paragrafosHtml(corpo: string): string {
  return corpo
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escaparPonte(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/** Primeiros ~160 caracteres do texto, em uma linha, para a prévia do WhatsApp/Telegram. */
function descricaoOg(titulo: string, corpo: string): string {
  const limpo = corpo.replace(/\s+/g, ' ').trim();
  if (!limpo) return titulo;
  return limpo.length > 160 ? `${limpo.slice(0, 157).trimEnd()}...` : limpo;
}

/** Só caminho relativo, âncora ou https. Qualquer outra coisa (javascript:, data:) vira "#". */
function urlDoBotao(u: string): string {
  const v = u.trim();
  if (v === '#' || (v.startsWith('/') && !v.startsWith('//')) || urlHttpsSegura(v)) return v;
  return '#';
}

const SCRIPT_META = (id: string) =>
  `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${id}');fbq('track','PageView');`;

export function renderizarPaginaPonte(
  pagina: PaginaPonte,
  opcoes: { urlBotao: string; urlDaPagina?: string | null; pixelLigado?: boolean },
): string {
  const tema = temaDaPagina(pagina.theme);
  const titulo = (pagina.title ?? '').trim() || 'Entrar no grupo';
  const corpo = pagina.body ?? '';
  const botaoTexto = (pagina.button_text ?? '').trim() || BOTAO_PONTE_PADRAO;
  const imagem = urlHttpsSegura(pagina.image_url);
  const urlPagina = urlHttpsSegura(opcoes.urlDaPagina);
  const ligado = opcoes.pixelLigado !== false;
  // Os IDs só chegam ao <script> se passarem no regex; fora disso o snippet não existe.
  const pixel = ligado && pagina.meta_pixel_id && RE_PIXEL.test(pagina.meta_pixel_id) ? pagina.meta_pixel_id : null;
  const ga = ligado && pagina.ga_id && RE_GA.test(pagina.ga_id) ? pagina.ga_id : null;

  const og = [
    `<meta property="og:type" content="website">`,
    `<meta property="og:title" content="${escaparPonte(titulo)}">`,
    `<meta property="og:description" content="${escaparPonte(descricaoOg(titulo, corpo))}">`,
    imagem ? `<meta property="og:image" content="${escaparPonte(imagem)}">` : '',
    urlPagina ? `<meta property="og:url" content="${escaparPonte(urlPagina)}">` : '',
  ].filter(Boolean);

  const scripts: string[] = [];
  if (pixel) scripts.push(`<script>${SCRIPT_META(pixel)}</script>`);
  if (ga) {
    scripts.push(`<script async src="https://www.googletagmanager.com/gtag/js?id=${ga}"></script>`);
    scripts.push(`<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${ga}');</script>`);
  }
  if (pixel) scripts.push(`<script>document.getElementById('entrar').addEventListener('click',function(){if(window.fbq)fbq('track','Lead')});</script>`);

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>${escaparPonte(titulo)}</title>
${og.join('\n')}
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:1.25rem;background:${tema.fundo};color:${tema.texto};font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;line-height:1.5}
main{width:100%;max-width:26rem;text-align:center}
img{display:block;width:100%;max-height:18rem;object-fit:cover;border-radius:.75rem;margin:0 0 1.25rem}
h1{font-size:1.5rem;line-height:1.25;margin:0 0 .75rem;overflow-wrap:anywhere}
p{margin:0 0 .75rem;overflow-wrap:anywhere}
.btn{display:block;width:100%;margin-top:1.5rem;padding:1rem 1.25rem;border-radius:.75rem;background:${tema.botao};color:${tema.textoBotao};font-size:1.125rem;font-weight:700;text-decoration:none;text-align:center;overflow-wrap:anywhere}
</style>
</head>
<body>
<main>
${imagem ? `<img src="${escaparPonte(imagem)}" alt="${escaparPonte(titulo)}" loading="lazy">\n` : ''}<h1>${escaparPonte(titulo)}</h1>
${paragrafosHtml(corpo)}
<a id="entrar" class="btn" href="${escaparPonte(urlDoBotao(opcoes.urlBotao))}" rel="nofollow">${escaparPonte(botaoTexto)}</a>
</main>
${scripts.join('\n')}
</body>
</html>
`;
}
