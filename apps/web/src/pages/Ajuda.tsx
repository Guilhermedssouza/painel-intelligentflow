import { ArrowLeft, LifeBuoy } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { CartaoSuporte, MolduraPublica } from '@/components/MolduraPublica';
import { TextoAjuda } from '@/components/TextoAjuda';
import { ARTIGOS_AJUDA, artigoAjuda } from '@/lib/ajuda';

// Central de ajuda: página pública (abre sem login). A moldura é a mesma dos documentos legais.
const Moldura = MolduraPublica;

export function Ajuda() {
  return (
    <Moldura>
      <div className="mb-6 flex items-center gap-3">
        <LifeBuoy className="size-7 text-brand-cyan" />
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Central de ajuda</h1>
          <p className="text-sm text-muted-foreground">Dicas e tutoriais para configurar e usar o IntelligentFlow.</p>
        </div>
      </div>
      <ul className="space-y-3">
        {ARTIGOS_AJUDA.map((a) => (
          <li key={a.slug}>
            <Link to={`/ajuda/${a.slug}`} className="block rounded-lg border bg-card p-4 transition-colors hover:bg-secondary">
              <p className="font-medium">{a.titulo}</p>
              {a.resumo && <p className="mt-0.5 text-sm text-muted-foreground">{a.resumo}</p>}
            </Link>
          </li>
        ))}
      </ul>
      <CartaoSuporte />
    </Moldura>
  );
}

export function ArtigoAjuda() {
  const { slug } = useParams();
  const artigo = artigoAjuda(slug);
  return (
    <Moldura>
      <Link to="/ajuda" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Central de ajuda
      </Link>
      {artigo ? (
        <article>
          <h1 className="mb-5 text-2xl font-bold tracking-tight">{artigo.titulo}</h1>
          <TextoAjuda blocos={artigo.blocos} />
        </article>
      ) : (
        <div>
          <h1 className="mb-2 text-2xl font-bold tracking-tight">Artigo não encontrado</h1>
          <p className="text-sm text-muted-foreground">Esse endereço não existe na Central de ajuda. Veja a lista completa.</p>
        </div>
      )}
      <CartaoSuporte />
    </Moldura>
  );
}
