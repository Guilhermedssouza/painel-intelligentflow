import { AlertTriangle, MessageCircle } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CartaoTelegram } from './canais/CartaoTelegram';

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
      <PageHeader titulo="Canais de Disparo" subtitulo="Conecte o WhatsApp e o Telegram que vão enviar as ofertas." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <MessageCircle className="size-5 text-success" /> WhatsApp
              </CardTitle>
              <Badge variant="secondary">Não conectado</Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="rounded-lg border bg-muted px-3 py-2 text-xs text-muted-foreground">
              O WhatsApp chega na próxima etapa da Fase 2. Por enquanto, só o Telegram funciona.
            </p>
            <div className="flex gap-1 rounded-lg bg-muted p-1 text-sm">
              <span className="flex-1 rounded-md bg-card px-3 py-1.5 text-center font-medium shadow-sm">QR Code</span>
              <span className="flex-1 px-3 py-1.5 text-center text-muted-foreground">Código por número</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="brand" disabled>
                Gerar QR Code
              </Button>
              <Button variant="outline" disabled>
                Recriar instância
              </Button>
              <Button variant="ghost" disabled>
                Desconectar
              </Button>
            </div>
          </CardContent>
        </Card>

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
