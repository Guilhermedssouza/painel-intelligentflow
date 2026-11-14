import { DOCUMENTOS_LEGAIS, lerArtigoAjuda, type ArtigoAjuda, type DocumentoLegal } from '@intelligentflow/core';

// Termos, Privacidade e Contato: Markdown versionado em src/legal, lido pelo mesmo leitor seguro da Central de ajuda.
const arquivos = import.meta.glob('../legal/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export function textoLegal(slug: DocumentoLegal['slug']): ArtigoAjuda | null {
  const conteudo = arquivos[`../legal/${slug}.md`];
  return conteudo ? lerArtigoAjuda(`${slug}.md`, conteudo) : null;
}

export { DOCUMENTOS_LEGAIS };
