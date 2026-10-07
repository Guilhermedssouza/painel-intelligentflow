import { Check, X } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';

const Sim = () => (
  <span className="inline-flex items-center gap-1 text-success">
    <Check className="size-4" /> <span className="sr-only">Sim</span>
  </span>
);
const Nao = () => (
  <span className="inline-flex items-center gap-1 text-muted-foreground">
    <X className="size-4" /> <span className="sr-only">Não</span>
  </span>
);

const LINHAS: { loja: string; desconto: 'sim' | 'ocasional'; vendas: boolean }[] = [
  { loja: 'Mercado Livre', desconto: 'sim', vendas: false },
  { loja: 'Amazon BR', desconto: 'sim', vendas: false },
  { loja: 'Shopee', desconto: 'ocasional', vendas: true },
  { loja: 'AliExpress', desconto: 'sim', vendas: true },
  { loja: 'Shein / Temu / KaBuM', desconto: 'sim', vendas: false },
];

/** Modal "Guia dos Filtros de Ofertas" (docs/01-ESPECIFICACAO-TELAS.md §4.1). */
export function GuiaFiltros({ aberto, aoFechar }: { aberto: boolean; aoFechar: () => void }) {
  return (
    <Dialog aberto={aberto} aoFechar={aoFechar} titulo="Guia dos Filtros de Ofertas" subtitulo="O que cada loja informa e como cada filtro funciona." className="sm:max-w-2xl">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th className="py-2 pr-3 font-medium">Loja</th>
              <th className="px-3 py-2 font-medium">Desconto %</th>
              <th className="px-3 py-2 font-medium">Vendas mín.</th>
              <th className="px-3 py-2 font-medium">Faixa de preço</th>
            </tr>
          </thead>
          <tbody>
            {LINHAS.map((l) => (
              <tr key={l.loja} className="border-b last:border-0">
                <th scope="row" className="py-2 pr-3 text-left font-medium">{l.loja}</th>
                <td className="px-3 py-2">{l.desconto === 'sim' ? <Sim /> : <span className="text-warning">Ocasional</span>}</td>
                <td className="px-3 py-2">{l.vendas ? <Sim /> : <Nao />}</td>
                <td className="px-3 py-2"><Sim /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 space-y-4 text-sm">
        <section>
          <h3 className="font-semibold">1. Vendas mínimas</h3>
          <p className="mt-1 text-muted-foreground">
            Só a Shopee e a AliExpress informam quantas unidades o produto vendeu. Num grupo com Mercado Livre ou Amazon o campo é ignorado para essas lojas (e fica trancado se o grupo não tem Shopee nem AliExpress).
          </p>
        </section>
        <section>
          <h3 className="font-semibold">2. Desconto mínimo</h3>
          <p className="mt-1 text-muted-foreground">
            Compara o preço original com o promocional. Funciona bem no Mercado Livre, Amazon, AliExpress, Shein e Temu. A Shopee quase nunca informa o preço original e só informa o percentual de desconto em parte dos produtos: quando informa, o filtro usa esse número ("informado pela loja"); sem nenhum desconto, a oferta é descartada, a menos que você ligue <strong>"Aceitar ofertas sem desconto informado"</strong> no grupo. O post da Shopee nunca mostra "De R$".
          </p>
        </section>
        <section>
          <h3 className="font-semibold">3. Palavras proibidas e obrigatórias</h3>
          <p className="mt-1 text-muted-foreground">
            A comparação é por palavra inteira, sem acento e sem diferenciar maiúsculas: "gel" não bloqueia "geladeira". Obrigatórias: basta uma aparecer no título. Na Shopee e na AliExpress as obrigatórias também são as palavras que o robô usa para buscar.
          </p>
        </section>
        <p className="rounded-md bg-muted px-3 py-2 text-muted-foreground">
          Dica: para grupos com várias lojas, use desconto, faixa de preço e palavras-chave. Para filtros específicos de uma loja, crie um grupo por loja.
        </p>
      </div>
    </Dialog>
  );
}
