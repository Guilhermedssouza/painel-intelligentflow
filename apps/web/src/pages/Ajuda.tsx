import { ArrowLeft, LifeBuoy, MessageCircle } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { TextoAjuda } from '@/components/TextoAjuda';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Wordmark } from '@/components/Wordmark';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ARTIGOS_AJUDA, artigoAjuda } from '@/lib/ajuda';
import { SUPORTE } from '@/lib/suporte';

// Central de ajuda: página pública (abre sem login), com o mesmo visual do painel.
function Moldura({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();
  return (
    <div className="min-h-dvh">
      <header className="flex h-14 items-center justify-between border-b px-4 sm:px-6">
        <Link to={session ? '/' : '/login'} aria-label="IntelligentFlow"><Wordmark /></Link>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to={session ? '/' : '/login'}>{session ? 'Voltar ao painel' : 'Entrar'}</Link>
          </Button>
          <ThemeToggle />
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}

function CartaoSuporte() {
  return (
    <Card className="mt-10">
      <CardContent className="flex flex-col gap-3 pt-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-medium">Não achou o que procurava?</p>
          <p className="text-sm text-muted-foreground">Fale com o suporte pelo WhatsApp: {SUPORTE.numeroFormatado}.</p>
        </div>
        <Button asChild variant="brand">
          <a href={SUPORTE.link} target="_blank" rel="noopener noreferrer"><MessageCircle /> Chamar no WhatsApp</a>
        </Button>
      </CardContent>
    </Card>
  );
}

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
