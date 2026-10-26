import { Download, Puzzle } from 'lucide-react';
import { EmBreve } from '@/components/EmBreve';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const PASSOS = [
  'Baixe a extensão (arquivo ZIP).',
  'Extraia o ZIP numa pasta.',
  'Abra chrome://extensions no Chrome.',
  'Ative o Modo do desenvolvedor.',
  'Clique em "Carregar sem compactação" e escolha a pasta extraída.',
  'Clique no ícone da extensão e entre com sua conta.',
];

export function Extensao() {
  return (
    <>
      <PageHeader ajuda="extensao"
        titulo="Extensão do Chrome"
        subtitulo="Envie produtos da Amazon e do Mercado Livre para a fila direto da página da loja."
        acoes={
          <Button variant="brand" disabled>
            <Download /> Baixar extensão
          </Button>
        }
      />
      <EmBreve fase={7} />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Puzzle className="size-5 text-brand-cyan" /> Como instalar
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
            {PASSOS.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </>
  );
}
