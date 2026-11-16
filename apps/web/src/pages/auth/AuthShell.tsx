import type { ReactNode } from 'react';
import { RodapeLegal } from '@/components/RodapeLegal';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Wordmark } from '@/components/Wordmark';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function AuthShell({ titulo, descricao, children }: { titulo: string; descricao?: ReactNode; children: ReactNode }) {
  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-brand-gradient opacity-10 blur-3xl"
      />
      <div className="absolute top-3 right-3">
        <ThemeToggle />
      </div>
      <Wordmark className="mb-6 text-2xl" />
      <Card className="relative w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">{titulo}</CardTitle>
          {descricao && <CardDescription>{descricao}</CardDescription>}
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
      <RodapeLegal className="relative mt-6 justify-center" />
    </div>
  );
}

export function Aviso({ tipo, children }: { tipo: 'erro' | 'ok'; children: ReactNode }) {
  return (
    <div
      role={tipo === 'erro' ? 'alert' : 'status'}
      className={
        tipo === 'erro'
          ? 'rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive'
          : 'rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm text-success'
      }
    >
      {children}
    </div>
  );
}
