import { dataPorExtenso, VERSAO_TERMOS, type DocumentoLegal } from '@intelligentflow/core';
import { CartaoSuporte, MolduraPublica } from '@/components/MolduraPublica';
import { TextoAjuda } from '@/components/TextoAjuda';
import { textoLegal } from '@/lib/legal';

/** /termos, /privacidade e /contato: públicas. O texto vem de src/legal/<slug>.md; a data vem da versão gravada no aceite. */
export function PaginaLegal({ slug }: { slug: DocumentoLegal['slug'] }) {
  const doc = textoLegal(slug);
  const data = dataPorExtenso(VERSAO_TERMOS);
  return (
    <MolduraPublica>
      {doc ? (
        <article>
          <h1 className="text-2xl font-bold tracking-tight">{doc.titulo}</h1>
          {data && <p className="mt-1 mb-5 text-sm text-muted-foreground">Versão de {data}.</p>}
          <TextoAjuda blocos={doc.blocos} />
        </article>
      ) : (
        <p className="text-sm text-muted-foreground">Não foi possível carregar este documento. Fale com o suporte.</p>
      )}
      <CartaoSuporte pergunta="Ficou com dúvida?" />
    </MolduraPublica>
  );
}
