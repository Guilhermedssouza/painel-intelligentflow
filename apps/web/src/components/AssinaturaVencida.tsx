import { formatarDia } from '@intelligentflow/core';
import { MessageCircle } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { CampoLicenca } from '@/components/CampoLicenca';
import { RodapeLegal } from '@/components/RodapeLegal';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Wordmark } from '@/components/Wordmark';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { SUPORTE } from '@/lib/suporte';

/**
 * Assinatura vencida há mais de 7 dias: o worker recusa as rotas do painel (só deixa ler a situação e resgatar licença),
 * as automações e envios agendados não rodam e os dados ficam guardados. Esta tela só explica e deixa colar a licença nova.
 */
export function AssinaturaVencida() {
  const { sair, session, assinatura } = useAuth();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 items-center justify-between border-b px-4 sm:px-6">
        <Wordmark />
        <ThemeToggle />
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 items-center px-4 py-8">
        <Card className="w-full">
          <CardContent className="space-y-4 pt-6">
            <h1 className="text-xl font-semibold">Assinatura vencida</h1>
            <p className="text-sm text-muted-foreground">
              Seu plano {assinatura?.plano ?? ''} venceu em {formatarDia(assinatura?.vencimento)}. Seus dados continuam guardados, mas as automações e os envios estão parados até você renovar.
            </p>
            <CampoLicenca rotulo="Tem uma licença nova? Cole aqui" />
            <p className="text-sm text-muted-foreground">
              Ainda não tem? Chame no WhatsApp <span className="font-medium text-foreground">{SUPORTE.numeroFormatado}</span>.
            </p>
            {session?.user.email && (
              <p className="text-xs text-muted-foreground">
                Você entrou como <span className="font-mono">{session.user.email}</span>.
              </p>
            )}
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button asChild variant="outline">
                <a href={SUPORTE.link} target="_blank" rel="noreferrer">
                  <MessageCircle /> Falar no WhatsApp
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
