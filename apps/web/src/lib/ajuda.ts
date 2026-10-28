import { carregarArtigosAjuda } from '@intelligentflow/core';

// Os artigos são arquivos Markdown versionados em src/ajuda (um por página). Entram no pacote do painel na hora do build.
const arquivos = import.meta.glob('../ajuda/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export const ARTIGOS_AJUDA = carregarArtigosAjuda(arquivos);

export function artigoAjuda(slug: string | undefined) {
  return ARTIGOS_AJUDA.find((a) => a.slug === slug);
}
