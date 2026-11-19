// Descoberta de subcategorias do Mercado Livre (fones, televisores…) — spike de uso único, SÓ LEITURA, SEM credencial.
//
// NÃO é código de produção (regra 2 do CLAUDE.md): nada daqui é importado pelo worker. Lê a árvore PÚBLICA de categorias
// (GET https://api.mercadolibre.com/categories/<id>, sem token, sem cookie) e imprime id e nome dos filhos de cada categoria.
// É uma chamada por categoria, com pausa de 1,5 s, e NÃO toca no hub de afiliados nem na sessão da conta.
//
// COMO RODAR NA VPS (nada é instalado; a saída não tem segredo e pode ser colada inteira na conversa):
//
//   docker cp apps/worker/scripts/ml-categorias-spike.ts if-worker:/tmp/ml-categorias-spike.ts && docker exec if-worker node --experimental-strip-types /tmp/ml-categorias-spike.ts | tee ~/ml-categorias-$(date +%F-%H%M).txt
//   docker exec if-worker rm -f /tmp/ml-categorias-spike.ts
//
// Opção:  --ids MLB1000,MLB1051   (padrão: as 10 categorias do rodízio automático)
//
// Depois de escolher as subcategorias, CONFIRME cada código em Marketplaces → Testar busca (o hub não dá erro com código
// errado: devolve os mais vendidos gerais). Só então o código entra em `CATALOGO_CATEGORIAS_ML` (packages/core/src/categoriasMl.ts).

const PADRAO = ['MLB1051', 'MLB1574', 'MLB1000', 'MLB1246', 'MLB263532', 'MLB5726', 'MLB1276', 'MLB1648', 'MLB1132', 'MLB1071'];
const PAUSA_MS = 1_500;
const TIMEOUT_MS = 15_000;

const arg = process.argv.indexOf('--ids');
const ids = (arg >= 0 && process.argv[arg + 1] ? process.argv[arg + 1]!.split(',') : PADRAO).map((s) => s.trim()).filter((s) => /^MLB\d{1,10}$/.test(s));
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

console.log(`Categorias a consultar: ${ids.length}`);
let parou = false;
for (const id of ids) {
  if (parou) break;
  try {
    const r = await fetch(`https://api.mercadolibre.com/categories/${id}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (r.status === 429) {
      console.log(`${id}: 429 (limite de chamadas). Parei por segurança; tente de novo mais tarde.`);
      parou = true;
      break;
    }
    if (!r.ok) {
      console.log(`${id}: HTTP ${r.status}`);
      continue;
    }
    const j = (await r.json()) as { name?: string; children_categories?: { id?: string; name?: string }[] };
    console.log(`\n${id} — ${String(j.name ?? '?').slice(0, 80)}`);
    for (const f of j.children_categories ?? []) console.log(`  ${String(f.id ?? '?').slice(0, 20)}  ${String(f.name ?? '?').slice(0, 80)}`);
  } catch (e) {
    console.log(`${id}: erro de rede (${(e as Error).name})`);
  }
  await espera(PAUSA_MS);
}
console.log('\nFim. Nenhum dado foi gravado em lugar nenhum.');
