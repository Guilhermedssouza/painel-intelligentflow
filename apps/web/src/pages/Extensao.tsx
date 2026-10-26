import { Download, Puzzle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

// O ZIP é montado no build do painel (apps/extension/scripts/build.mjs) com as mesmas variáveis do Netlify.
const ZIP = '/extensao/intelligentflow-extensao.zip';

const PASSOS = [
  'Clique em "Baixar extensão" e salve o arquivo ZIP.',
  'Extraia o ZIP: vai aparecer a pasta "intelligentflow-extensao".',
  'No Chrome, abra o endereço chrome://extensions',
  'Ligue o "Modo do desenvolvedor" (canto superior direito).',
  'Clique em "Carregar sem compactação" e escolha a pasta "intelligentflow-extensao".',
  'Fixe o ícone IF na barra do Chrome (ícone de quebra-cabeça → alfinete).',
  'Clique no ícone IF e entre com a mesma conta do painel.',
];

const USO = [
  'Abra a página de um produto do Mercado Livre, da Shopee ou do AliExpress.',
  'Clique no ícone IF: aparecem a foto, o título e o preço.',
  'Marque os grupos, coloque um cupom se tiver, e clique em "Colocar na fila" ou "Enviar agora".',
];

export function Extensao() {
  const [info, setInfo] = useState<{ versao: string; configurada: boolean } | null>(null);
  useEffect(() => {
    fetch('/extensao/versao.json', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setInfo(j && typeof j.versao === 'string' ? j : null))
      .catch(() => setInfo(null));
  }, []);

  return (
    <>
      <PageHeader
        ajuda="extensao"
        titulo="Extensão do Chrome"
        subtitulo="Envie o produto da página aberta (Mercado Livre, Shopee e AliExpress) direto para os seus grupos."
        acoes={
          <Button variant="brand" asChild>
            <a href={ZIP} download>
              <Download /> Baixar extensão{info ? ` (v${info.versao})` : ''}
            </a>
          </Button>
        }
      />
      {info && !info.configurada && (
        <p className="mb-4 text-sm text-destructive">Esta cópia da extensão foi montada sem a configuração do servidor e não vai funcionar. Avise o suporte.</p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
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
            <p className="mt-3 text-xs text-muted-foreground">
              Para atualizar: baixe de novo, substitua a pasta e clique em "Recarregar" na extensão em chrome://extensions.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Como usar</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <ol className="list-decimal space-y-2 pl-5">
              {USO.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ol>
            <p>
              <strong className="text-foreground">Mercado Livre:</strong> o preço do post é o que aparece na página aberta, inclusive "no Pix" e
              "em outros meios". O link de afiliado é gerado pelo servidor com a sua conexão do Mercado Livre (Marketplaces).
            </p>
            <p>
              <strong className="text-foreground">Amazon:</strong> ainda não. A política de Associados da Amazon só permite divulgar preço obtido pela
              API oficial.
            </p>
            <p className="text-xs">A extensão só lê a página quando você clica no ícone. Ela não lê seus cookies nem outras abas.</p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
