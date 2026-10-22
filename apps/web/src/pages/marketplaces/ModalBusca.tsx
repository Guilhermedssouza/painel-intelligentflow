import { formatarNota, formatarPreco, type MarketplaceInfo } from '@intelligentflow/core';
import { ExternalLink, Loader2, Search } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { chamarWorker } from '@/lib/worker';
import { Mensagem } from './Mensagem';
import type { Aviso } from './tipos';

interface OfertaPreview {
  externalId: string;
  title: string;
  imageUrl: string;
  price: number;
  originalPrice: number | null;
  discountPct: number | null;
  descontoInformadoPelaLoja: boolean;
  descontoCalculadoPct: number | null;
  rating: number | null;
  sales: number | null;
  coupon: string | null;
  affiliateUrl: string | null;
  linkTamanho: number;
  linkCurto: boolean;
  limiteLink: number;
}

/** "Testar busca": ofertas cruas da loja (sem filtro de grupo, sem gravar nada), para conferir a tag no link. */
export function ModalBusca({ loja, aberto, aoFechar }: { loja: MarketplaceInfo; aberto: boolean; aoFechar: () => void }) {
  const [keyword, setKeyword] = useState('');
  const [categoria, setCategoria] = useState('');
  const ehMl = loja.id === 'mercadolivre';
  const cat = ehMl ? categoria.trim() : '';
  const [ofertas, setOfertas] = useState<OfertaPreview[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);

  useEffect(() => {
    if (aberto) {
      setOfertas(null);
      setAviso(null);
    }
  }, [aberto]);

  async function buscar(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    setAviso(null);
    const r = await chamarWorker<{ ofertas: OfertaPreview[]; aviso?: string }>(`/marketplaces/${loja.id}/preview`, { keyword, limit: 5, ...(cat ? { categoria: cat } : {}) });
    setOcupado(false);
    if (!r.ok) return setAviso({ tipo: 'erro', texto: r.erro });
    setOfertas(r.ofertas);
    if (!r.ofertas.length) setAviso({ tipo: 'erro', texto: 'A loja não devolveu nenhuma oferta com imagem para essa palavra.' });
    else if (r.aviso) setAviso({ tipo: 'erro', texto: `Não consegui gerar o link curto de algumas ofertas: ${r.aviso}` });
  }

  return (
    <Dialog aberto={aberto} aoFechar={aoFechar} titulo={`Testar busca — ${loja.nome}`} subtitulo="Sem filtro de grupo e sem gravar nada. Confira a tag no link." className="sm:max-w-2xl">
      <form onSubmit={buscar} className="flex flex-wrap gap-2">
        <Input className="min-w-0 flex-1" placeholder={cat ? 'palavra (opcional)' : 'ex: fone bluetooth'} value={keyword} onChange={(e) => setKeyword(e.target.value)} disabled={ocupado} aria-label="Palavra-chave" />
        {ehMl && (
          <Input className="w-36 font-mono" placeholder="MLB1051" value={categoria} onChange={(e) => setCategoria(e.target.value)} disabled={ocupado} aria-label="Categoria (opcional)" />
        )}
        <Button type="submit" variant="brand" disabled={ocupado || (keyword.trim().length < 2 && !cat)}>
          {ocupado ? <Loader2 className="animate-spin" /> : <Search />} Buscar
        </Button>
      </form>
      {ehMl && (
        <p className="mt-2 text-xs text-muted-foreground">
          Categoria opcional (código MLB…). Código errado NÃO dá erro: o Mercado Livre devolve os mais vendidos gerais. Confira se o primeiro produto abaixo é da categoria que você esperava.
        </p>
      )}
      <div className="mt-3">
        <Mensagem aviso={aviso} />
      </div>
      {ofertas && ofertas.length > 0 && cat && (
        <p className="mt-3 text-sm" data-testid="primeiro-produto">
          Primeiro produto da categoria {cat}: <strong>{ofertas[0]!.title}</strong>
        </p>
      )}
      {ofertas && ofertas.length > 0 && (
        <ul className="mt-3 divide-y rounded-lg border">
          {ofertas.map((o) => (
            <li key={o.externalId} className="flex gap-3 p-3">
              <img src={o.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-20 shrink-0 rounded-md border bg-muted object-cover" />
              <div className="min-w-0 flex-1 space-y-1 text-sm">
                <p className="line-clamp-2 font-medium">{o.title}</p>
                <p>
                  <span className="font-semibold">{formatarPreco(o.price)}</span>{' '}
                  <span className="text-muted-foreground">
                    antes: {o.originalPrice ? <s>{formatarPreco(o.originalPrice)}</s> : '—'}
                  </span>
                </p>
                <dl className="grid grid-cols-2 gap-x-3 text-xs text-muted-foreground sm:grid-cols-4">
                  <div>
                    <dt className="inline">Desconto: </dt>
                    <dd className="inline">
                      {o.descontoCalculadoPct != null
                        ? `${Math.round(o.descontoCalculadoPct)}% (calculado)`
                        : o.discountPct != null
                          ? `${o.discountPct}%${o.descontoInformadoPelaLoja ? ' (informado pela loja)' : ''}`
                          : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline">Nota: </dt>
                    <dd className="inline">{o.rating != null ? formatarNota(o.rating) : '—'}</dd>
                  </div>
                  <div>
                    <dt className="inline">Vendas: </dt>
                    <dd className="inline">{o.sales ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="inline">Cupom: </dt>
                    <dd className="inline font-mono">{o.coupon ?? '—'}</dd>
                  </div>
                </dl>
                {o.affiliateUrl ? (
                  <div className="space-y-0.5">
                    <a href={o.affiliateUrl} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 break-all font-mono text-xs text-primary hover:underline">
                      {o.affiliateUrl} <ExternalLink className="size-3 shrink-0" />
                    </a>
                    <p className={o.linkCurto ? 'text-xs text-success' : 'text-xs text-destructive'}>
                      {o.linkCurto
                        ? `Link curto: ${o.linkTamanho} caracteres (limite ${o.limiteLink}).`
                        : `Link LONGO: ${o.linkTamanho} caracteres (limite ${o.limiteLink}). Essa oferta não entraria na fila.`}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-destructive">Sem link de afiliado. Essa oferta não entraria na fila.</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
