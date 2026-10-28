// Gera painel-hostgator.zip a partir de apps/web/dist (rode DEPOIS do build do painel).
// Na Hostgator: extraia o conteúdo do ZIP dentro da pasta do subdomínio (public_html/painel ou a que o cPanel criou).
import { zipSync } from 'fflate';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const dist = join(raiz, 'apps', 'web', 'dist');
if (!existsSync(join(dist, 'index.html'))) {
  console.error('[hostgator] apps/web/dist/index.html não existe. Rode primeiro: pnpm build:painel');
  process.exit(1);
}
if (!existsSync(join(dist, '.htaccess'))) {
  console.error('[hostgator] .htaccess não está no dist (deveria vir de apps/web/public/.htaccess).');
  process.exit(1);
}

function listar(pasta) {
  return readdirSync(pasta).flatMap((nome) => {
    const caminho = join(pasta, nome);
    return statSync(caminho).isDirectory() ? listar(caminho) : [caminho];
  });
}

const arquivos = {};
for (const f of listar(dist)) arquivos[relative(dist, f).split('\\').join('/')] = new Uint8Array(readFileSync(f));
const zip = zipSync(arquivos, { level: 9 });
const destino = join(raiz, 'painel-hostgator.zip');
writeFileSync(destino, zip);
console.log(`[hostgator] ${Object.keys(arquivos).length} arquivos, ${(zip.length / 1024 / 1024).toFixed(1)} MB → ${destino}`);
