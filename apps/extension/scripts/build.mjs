// Monta a extensão (dist/) e o ZIP que o painel oferece para baixar (apps/web/public/extensao/).
// Configuração vem das MESMAS variáveis do painel (Netlify): VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY
// (ou VITE_SUPABASE_ANON_KEY) e VITE_WORKER_URL. Sem elas, a extensão monta mas avisa "sem configuração".

import { build } from 'esbuild';
import { zipSync } from 'fflate';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(raiz, 'dist');
// Build local (sem Netlify): as variáveis VITE_* podem estar em apps/web/.env.local ou apps/web/.env.
// O que já vem do ambiente (Netlify) tem prioridade.
function lerArquivoEnv(caminho) {
  try {
    const saida = {};
    for (const linha of readFileSync(caminho, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(linha);
      if (!m || linha.trim().startsWith('#')) continue;
      saida[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
    return saida;
  } catch {
    return {};
  }
}
const pastaWeb = join(raiz, '..', 'web');
const env = { ...lerArquivoEnv(join(pastaWeb, '.env')), ...lerArquivoEnv(join(pastaWeb, '.env.local')), ...process.env };

const origem = (url, padrao) => {
  try {
    return url ? new URL(url).origin : padrao;
  } catch {
    return padrao;
  }
};

const config = {
  supabaseUrl: (env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, ''),
  supabaseKey: env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY || '',
  workerUrl: (env.VITE_WORKER_URL ?? '').replace(/\/+$/, ''),
  painelUrl: (env.VITE_PAINEL_URL || 'https://painel-intelligentflow.netlify.app').replace(/\/+$/, ''),
};
const versao = JSON.parse(readFileSync(join(raiz, 'package.json'), 'utf8')).version;

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

await build({
  entryPoints: [join(raiz, 'src/popup.ts')],
  bundle: true,
  format: 'iife',
  target: 'chrome120',
  minify: true,
  legalComments: 'none',
  outfile: join(dist, 'popup.js'),
  define: { __CONFIG__: JSON.stringify(config) },
});

for (const f of ['popup.html', 'popup.css']) copyFileSync(join(raiz, 'src', f), join(dist, f));
for (const f of readdirSync(join(raiz, 'icones'))) copyFileSync(join(raiz, 'icones', f), join(dist, f));

const manifesto = readFileSync(join(raiz, 'src/manifest.json'), 'utf8')
  .replace('__VERSAO__', versao)
  .replace('__WORKER__', origem(config.workerUrl, 'https://api.intelligentflow.app.br'))
  .replace('__SUPABASE__', origem(config.supabaseUrl, 'https://supabase.co'));
JSON.parse(manifesto); // falha o build se o manifesto quebrou
writeFileSync(join(dist, 'manifest.json'), manifesto);

// ZIP com tudo na raiz (o "Carregar sem compactação" do Chrome pede a pasta que tem o manifest.json).
const arquivos = Object.fromEntries(readdirSync(dist).map((f) => [`intelligentflow-extensao/${f}`, new Uint8Array(readFileSync(join(dist, f)))]));
const zip = zipSync(arquivos, { level: 9, mtime: new Date('2026-01-01T00:00:00Z') });
const destino = join(raiz, '..', 'web', 'public', 'extensao');
mkdirSync(destino, { recursive: true });
writeFileSync(join(destino, 'intelligentflow-extensao.zip'), zip);
writeFileSync(join(destino, 'versao.json'), JSON.stringify({ versao, configurada: Boolean(config.supabaseUrl && config.supabaseKey && config.workerUrl) }));

console.log(`[extensao] v${versao} montada (${(zip.length / 1024).toFixed(0)} KB)${config.workerUrl ? '' : ' — SEM configuração (faltam as variáveis VITE_*)'}`);
