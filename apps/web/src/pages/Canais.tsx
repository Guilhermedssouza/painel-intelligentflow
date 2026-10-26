import { AlertTriangle } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader } from '@/components/PageHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CartaoTelegram } from './canais/CartaoTelegram';
import { CartaoWhatsApp } from './canais/CartaoWhatsApp';

const BOAS_PRATICAS = [
  'Use um número dedicado para disparos, não seu WhatsApp pessoal.',
  'Disparos só em grupos dos quais o número já é membro.',
  'O sistema tem limite de envio automático; respeite para evitar banimento.',
  'Se o número for banido, conecte outro. O histórico é mantido.',
  'Nunca envie para contatos individuais, só para seus grupos.',
];

export function Canais() {
  const { conta } = useAuth();
  return (
    <>
      <PageHeader ajuda="canais" titulo="Canais de Disparo" subtitulo="Conecte o WhatsApp e o Telegram que vão enviar as ofertas." />
      <div className="grid gap-4 lg:grid-cols-2">
        <CartaoWhatsApp />

        <CartaoTelegram />
      </div>

      <Card className="mt-4 border-warning/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <AlertTriangle className="size-5 text-warning" /> Boas práticas — leia antes de usar
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            {BOAS_PRATICAS.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Sua instância na API</CardTitle>
          <CardDescription>Informe este ID ao suporte, se precisar.</CardDescription>
        </CardHeader>
        <CardContent>
          <code className="rounded-md bg-muted px-2 py-1 font-mono text-sm">{conta?.whatsapp_instance ?? '—'}</code>
        </CardContent>
      </Card>
    </>
  );
}
