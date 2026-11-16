import { MessageCircle } from 'lucide-react';
import { Link } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { RodapeLegal } from '@/components/RodapeLegal';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Wordmark } from '@/components/Wordmark';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { SUPORTE } from '@/lib/suporte';

/** Páginas públicas (Central de ajuda, Termos, Privacidade, Contato): abrem sem login, com o mesmo visual do painel. */
export function MolduraPublica({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 items-center justify-between border-b px-4 sm:px-6">
        <Link to={session ? '/' : '/login'} aria-label="IntelligentFlow"><Wordmark /></Link>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to={session ? '/' : '/login'}>{session ? 'Voltar ao painel' : 'Entrar'}</Link>
          </Button>
          <ThemeToggle />
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">{children}</main>
      <footer className="border-t px-4 py-4 sm:px-6">
        <RodapeLegal className="mx-auto max-w-3xl" />
      </footer>
    </div>
  );
}

export function CartaoSuporte({ pergunta = 'Não achou o que procurava?' }: { pergunta?: string }) {
  return (
    <Card className="mt-10">
      <CardContent className="flex flex-col gap-3 pt-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-medium">{pergunta}</p>
          <p className="text-sm text-muted-foreground">Fale com o suporte pelo WhatsApp: {SUPORTE.numeroFormatado}.</p>
        </div>
        <Button asChild variant="brand">
          <a href={SUPORTE.link} target="_blank" rel="noopener noreferrer"><MessageCircle /> Chamar no WhatsApp</a>
        </Button>
      </CardContent>
    </Card>
  );
}
