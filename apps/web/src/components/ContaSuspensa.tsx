import { MENSAGEM_CONTA_SUSPENSA } from '@intelligentflow/core';
import { MessageCircle } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { RodapeLegal } from '@/components/RodapeLegal';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Wordmark } from '@/components/Wordmark';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { SUPORTE } from '@/lib/suporte';

/**
 * Conta suspensa pela Administração: o banco não devolve nada dela e o worker recusa as rotas. Esta tela só explica
 * e dá a saída (suporte e Sair). O motivo interno da suspensão não é mostrado: o navegador nem consegue lê-lo.
 */
export function ContaSuspensa() {
  const { sair, session } = useAuth();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 items-center justify-between border-b px-4 sm:px-6">
        <Wordmark />
        <ThemeToggle />
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 items-center px-4 py-8">
        <Card className="w-full">
          <CardContent className="space-y-4 pt-6">
            <h1 className="text-xl font-semibold">Conta suspensa</h1>
            <p className="text-sm text-muted-foreground">{MENSAGEM_CONTA_SUSPENSA}</p>
            <p className="text-sm text-muted-foreground">
              Seus dados continuam guardados e voltam quando a conta for reativada. Enquanto isso, as automações não rodam.
            </p>
            {session?.user.email && (
              <p className="text-xs text-muted-foreground">
                Você entrou como <span className="font-mono">{session.user.email}</span>.
              </p>
            )}
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button asChild variant="brand">
                <a href={SUPORTE.link} target="_blank" rel="noreferrer">
                  <MessageCircle /> Falar com o suporte
                </a>
              </Button>
              <Button variant="outline" onClick={() => void sair()}>
                Sair
              </Button>
            </div>
          </CardContent>
        </Card>
      </main>
      <footer className="border-t px-4 py-4 sm:px-6">
        <RodapeLegal className="mx-auto max-w-md" />
      </footer>
    </div>
  );
}
