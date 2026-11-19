import { useState } from 'react';
import { CATALOGO_CATEGORIAS_ML, CATEGORIAS_AMAZON, FILTROS_RECOMENDADOS, MAX_CATEGORIAS_ML, MAX_TEMAS_POR_GRUPO, TEMAS_PALAVRAS, alternarTema, palavrasDoCampo, temaMarcado, PLACEHOLDER_KEYWORDS_BLOQUEADAS, SELO_GRUPO_GERAL, temLojaComVendas, type CategoriaMl, type Marketplace, type TipoPromocaoMl } from '@intelligentflow/core';
import { BookOpen, ChevronDown, Lock, Plus, Sparkles, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import type { EstadoForm } from './estadoForm';

function Campo({ id, rotulo, ajuda, children }: { id: string; rotulo: string; ajuda?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{rotulo}</Label>
      {children}
      {ajuda && <p className="text-xs text-muted-foreground">{ajuda}</p>}
    </div>
  );
}

/** Bloco do Mercado Livre: só aparece com a loja no grupo (ainda não dá para selecionar: Fase 7). Não chama a API do ML. */
function BlocoMercadoLivre({ f, set }: { f: EstadoForm; set: (p: Partial<EstadoForm>) => void }) {
  return (
    <div className="space-y-3 rounded-lg border-2 border-brand-cyan/50 bg-brand-cyan/5 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-brand-cyan/20 px-2 py-0.5 text-xs font-medium">Mercado Livre</span>
        <p className="text-xs text-muted-foreground">
          Diferente das outras lojas: aqui você escolhe <strong>categorias oficiais</strong> (não palavras), e a coleta tem limite próprio de chamadas para proteger sua conta de afiliado.
        </p>
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <div>
            <Label htmlFor="ml-exigir-aprovacao">Mercado Livre: exigir aprovação</Label>
            <p className="text-xs text-muted-foreground">
              {f.require_approval
                ? 'Sem efeito: "Exigir aprovação antes de enviar (todas as lojas)" está ligado neste grupo e vale para o Mercado Livre também.'
                : f.ml_require_approval
                ? 'Semi-automático: você confere e aprova cada oferta na Produção; só as aprovadas saem.'
                : 'Automático: as ofertas saem sozinhas, sem você conferir.'}
            </p>
          </div>
          <Switch id="ml-exigir-aprovacao" checked={f.require_approval || f.ml_require_approval} disabled={f.require_approval} onChange={(v) => set({ ml_require_approval: v })} aria-label="Mercado Livre: exigir aprovação" />
        </div>
        {!f.require_approval && !f.ml_require_approval && (
          <p className="text-xs text-muted-foreground">O preço vem do marketplace e pode diferir do que aparece na página do produto.</p>
        )}
      </div>
      <BlocoCategoriasMl f={f} set={set} />
      <Campo id="ml-promo" rotulo="Tipo de promoção" ajuda="Indisponível por enquanto: depende da página de ofertas do Mercado Livre, que ainda não é uma fonte estável.">
        <Select id="ml-promo" value={f.ml_promotion_type} disabled onChange={(e) => set({ ml_promotion_type: e.target.value as TipoPromocaoMl })}>
          <option value="todas">Indisponível por enquanto</option>
        </Select>
      </Campo>
    </div>
  );
}

/** Categorias do ML por NOME. Recomendado = o robô alterna entre todas (2 por coleta); Personalizado = o cliente marca as que quer. */
function BlocoCategoriasMl({ f, set }: { f: EstadoForm; set: (p: Partial<EstadoForm>) => void }) {
  const cats = f.ml_categories;
  const idsCatalogo = new Set(CATALOGO_CATEGORIAS_ML.map((c) => c.id));
  const marcada = (id: string) => cats.some((c) => c.id === id);
  const [personalizado, setPersonalizado] = useState(cats.length > 0);
  const extras = cats.map((c, i) => ({ c, i })).filter(({ c }) => !idsCatalogo.has(c.id));
  const alternar = (id: string) => {
    if (marcada(id)) set({ ml_categories: cats.filter((c) => c.id !== id) });
    else if (cats.length < MAX_CATEGORIAS_ML) set({ ml_categories: [...cats, { id, subs: [] }] });
  };
  const mudar = (i: number, c: CategoriaMl) => set({ ml_categories: cats.map((x, j) => (i === j ? c : x)) });
  const escolher = (v: boolean) => {
    setPersonalizado(v);
    if (!v) set({ ml_categories: [] });
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium">Categorias do Mercado Livre <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-normal text-muted-foreground">opcional</span></p>
          <p className="text-xs text-muted-foreground">A cada coleta o robô visita 2 categorias (1 página de cada) e segue a lista na coleta seguinte. A coleta é no máximo a cada 12 horas.</p>
        </div>
        <div role="group" aria-label="Recomendado ou personalizado" className="inline-flex rounded-md bg-muted p-0.5 text-sm">
          {[false, true].map((v) => (
            <button key={String(v)} type="button" aria-pressed={personalizado === v} onClick={() => escolher(v)} className={`rounded px-3 py-1 ${personalizado === v ? 'bg-card font-medium shadow-sm' : 'text-muted-foreground'}`}>
              {v ? 'Personalizado' : 'Recomendado'}
            </button>
          ))}
        </div>
      </div>
      {!personalizado ? (
        <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
          <strong>Recomendado (você não escolhe o assunto):</strong> o robô segue uma ordem fixa por {CATALOGO_CATEGORIAS_ML.length} categorias, 2 por coleta, para misturar: {CATALOGO_CATEGORIAS_ML.map((c) => c.nome).join(', ')}. Não é sorteio, mas você não controla o que entra. Para controlar, use Personalizado e marque as suas.
        </p>
      ) : (
        <>
          <div className="grid gap-1.5 sm:grid-cols-2" role="group" aria-label="Categorias do Mercado Livre">
            {CATALOGO_CATEGORIAS_ML.map((c) => {
              const on = marcada(c.id);
              const cheio = !on && cats.length >= MAX_CATEGORIAS_ML;
              return (
                <label key={c.id} className={`flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm ${on ? 'border-brand-cyan/60 bg-brand-cyan/10' : ''} ${cheio ? 'opacity-50' : 'cursor-pointer'}`}>
                  <input type="checkbox" checked={on} disabled={cheio} onChange={() => alternar(c.id)} />
                  <span>{c.nome}</span>
                </label>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            {cats.length === 0 ? 'Nenhuma marcada: o robô volta ao modo Recomendado (você não escolhe o assunto).' : `${cats.length} de ${MAX_CATEGORIAS_ML} marcada(s). Marque ao menos 2 para misturar assuntos.`}
          </p>
          <details className="text-xs">
            <summary className="cursor-pointer text-muted-foreground">Avançado: usar um código MLB que não está na lista</summary>
            <p className="mt-1 text-warning">Código errado NÃO dá erro: o Mercado Livre devolve os mais vendidos gerais. Teste em Marketplaces → Testar busca antes de usar.</p>
            {extras.map(({ c, i }) => (
              <div key={i} className="mt-2 grid gap-2 sm:grid-cols-[10rem_1fr_auto]">
                <Input aria-label={`Código extra ${i + 1}`} placeholder="MLB1051" value={c.id} onChange={(e) => mudar(i, { ...c, id: e.target.value.trim() })} />
                <Input aria-label={`Subcategorias do código extra ${i + 1}`} placeholder="MLB1055, MLB1056 (até 5)" value={c.subs.join(', ')} onChange={(e) => mudar(i, { ...c, subs: e.target.value.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 5) })} />
                <Button type="button" variant="ghost" size="icon" aria-label="Remover código extra" onClick={() => set({ ml_categories: cats.filter((_, j) => j !== i) })}>
                  <Trash2 />
                </Button>
              </div>
            ))}
            {cats.length < MAX_CATEGORIAS_ML && (
              <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => set({ ml_categories: [...cats, { id: '', subs: [] }] })}>
                <Plus /> Adicionar código
              </Button>
            )}
          </details>
        </>
      )}
    </div>
  );
}

/** Shopee e AliExpress buscam por PALAVRA: o tema é uma palavra pronta que vai para as "Keywords obrigatórias" (que são também as palavras buscadas). */
function BlocoTemas({ f, set, lojas }: { f: EstadoForm; set: (p: Partial<EstadoForm>) => void; lojas: string }) {
  const total = palavrasDoCampo(f.keywords_required).length;
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div>
        <p className="text-sm font-medium">Temas ({lojas}) <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-normal text-muted-foreground">opcional</span></p>
        <p className="text-xs text-muted-foreground">
          Essas lojas buscam por palavra, não por categoria. Marque os temas que você quer (até {MAX_TEMAS_POR_GRUPO}); cada um vira uma palavra de busca. Se você não marcar nenhum, o assunto fica por conta do robô: Shopee traz os mais vendidos em geral e a AliExpress usa um tema de uma lista fixa por rodada. Marcando, só entram os seus temas.
        </p>
      </div>
      <div className="grid gap-1.5 sm:grid-cols-2" role="group" aria-label={`Temas ${lojas}`}>
        {TEMAS_PALAVRAS.map((t) => {
          const on = temaMarcado(f.keywords_required, t.palavra);
          const cheio = !on && total >= MAX_TEMAS_POR_GRUPO;
          return (
            <label key={t.palavra} className={`flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm ${on ? 'border-brand-cyan/60 bg-brand-cyan/10' : ''} ${cheio ? 'opacity-50' : 'cursor-pointer'}`}>
              <input type="checkbox" checked={on} disabled={cheio} onChange={() => set({ keywords_required: alternarTema(f.keywords_required, t.palavra) })} />
              <span>{t.nome}</span>
            </label>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        {total === 0 ? 'Nenhum tema marcado: o assunto fica por conta do robô (modo geral).' : `${total} de ${MAX_TEMAS_POR_GRUPO} palavra(s) de busca.`} Palavras próprias entram no campo "Keywords obrigatórias" abaixo.
      </p>
    </div>
  );
}

function BlocoAmazon({ f, set }: { f: EstadoForm; set: (p: Partial<EstadoForm>) => void }) {
  return (
    <Campo id="amazon-cat" rotulo="Categoria da Amazon" ajuda="Busca diretamente nas Ofertas do Dia da Amazon.">
      <Select id="amazon-cat" value={f.amazon_category} onChange={(e) => set({ amazon_category: e.target.value })}>
        {CATEGORIAS_AMAZON.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nome}
          </option>
        ))}
      </Select>
    </Campo>
  );
}

/** Seção 4 do formulário: filtros de oferta. */
export function SecaoFiltros({
  f,
  set,
  aoAbrirGuia,
  recolhida,
  aoRecolher,
}: {
  f: EstadoForm;
  set: (p: Partial<EstadoForm>) => void;
  aoAbrirGuia: () => void;
  recolhida: boolean;
  aoRecolher: (v: boolean) => void;
}) {
  const vendasLiberadas = temLojaComVendas(f.marketplaces);
  const temShopee = f.marketplaces.includes('shopee');
  const temLoja = (m: Marketplace) => f.marketplaces.includes(m);
  const comFiltros = f.filters_enabled;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
        <div>
          <Label htmlFor="exigir-aprovacao">Exigir aprovação antes de enviar (todas as lojas)</Label>
          <p className="text-xs text-muted-foreground">Nada sai sem você aprovar na Produção. Vale para a automação; "Enviar agora" e o Disparar continuam por sua conta.</p>
        </div>
        <Switch id="exigir-aprovacao" checked={f.require_approval} onChange={(v) => set({ require_approval: v })} aria-label="Exigir aprovação antes de enviar (todas as lojas)" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Filtros de oferta</h3>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            title="Desconto de 10% a 80% (desconto obrigatório), nota 4 e 50 avaliações. Depois você pode ajustar cada campo."
            onClick={() => {
              set({
                filters_enabled: true,
                min_discount_pct: String(FILTROS_RECOMENDADOS.min_discount_pct),
                max_discount_pct: String(FILTROS_RECOMENDADOS.max_discount_pct),
                min_rating: String(FILTROS_RECOMENDADOS.min_rating),
                min_reviews: String(FILTROS_RECOMENDADOS.min_reviews),
                accept_without_discount: FILTROS_RECOMENDADOS.accept_without_discount,
              });
              aoRecolher(false);
            }}
          >
            <Sparkles /> Usar filtros recomendados
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={aoAbrirGuia}>
            <BookOpen /> Guia de Regras
          </Button>
          <div role="group" aria-label="Com filtros ou sem filtros" className="inline-flex rounded-md bg-muted p-0.5 text-sm">
            {[true, false].map((v) => (
              <button
                key={String(v)}
                type="button"
                aria-pressed={comFiltros === v}
                onClick={() => {
                  set({ filters_enabled: v });
                  aoRecolher(!v);
                }}
                className={`rounded px-3 py-1 ${comFiltros === v ? 'bg-card font-medium shadow-sm' : 'text-muted-foreground'}`}
              >
                {v ? 'Com filtros' : 'Sem filtros'}
              </button>
            ))}
          </div>
          {!comFiltros && (
            <button type="button" className="text-xs text-muted-foreground underline" onClick={() => aoRecolher(!recolhida)}>
              <ChevronDown className={`inline size-3 ${recolhida ? '' : 'rotate-180'}`} /> {recolhida ? 'mostrar' : 'recolher'}
            </button>
          )}
        </div>
      </div>
      {!comFiltros && (
        <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
          Sem filtros: desconto mínimo, preço, vendas, nota, avaliações e palavras não são aplicados. Continuam valendo o desconto máximo (anti-desconto falso) e o dedupe.
        </p>
      )}

      {!(recolhida && !comFiltros) && (
        <div className={`space-y-4 ${comFiltros ? '' : 'opacity-60'}`}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo id="desc-min" rotulo="Desconto mín. (%)">
              <Input id="desc-min" inputMode="decimal" value={f.min_discount_pct} onChange={(e) => set({ min_discount_pct: e.target.value })} />
            </Campo>
            <Campo id="desc-max" rotulo="Desconto máximo (%)" ajuda="Anti-desconto falso: acima disso a oferta é descartada (padrão 80).">
              <Input id="desc-max" inputMode="decimal" value={f.max_discount_pct} onChange={(e) => set({ max_discount_pct: e.target.value })} />
            </Campo>
            <Campo
              id="desc-max-informado"
              rotulo="Desconto máx. informado pela loja (%)"
              ajuda="Teto para o desconto que a loja informa sem preço antigo (Shopee), padrão 70. Esse % nunca aparece no post."
            >
              <Input id="desc-max-informado" inputMode="decimal" value={f.max_informed_discount_pct} onChange={(e) => set({ max_informed_discount_pct: e.target.value })} />
            </Campo>
            <Campo
              id="vendas"
              rotulo="Vendas mínimas"
              ajuda={vendasLiberadas ? 'A Shopee e a AliExpress informam as vendas; as outras lojas ignoram.' : 'Disponível exclusivamente para grupos de Shopee e/ou AliExpress.'}
            >
              <div className="relative">
                <Input id="vendas" inputMode="numeric" value={vendasLiberadas ? f.min_sales : ''} onChange={(e) => set({ min_sales: e.target.value })} disabled={!vendasLiberadas} placeholder={vendasLiberadas ? 'ex: 20' : ''} />
                {!vendasLiberadas && <Lock className="absolute top-2.5 right-3 size-4 text-muted-foreground" aria-label="Trancado" />}
              </div>
            </Campo>
            <div className="grid grid-cols-2 gap-2">
              <Campo id="preco-min" rotulo="Preço mín. (R$)">
                <Input id="preco-min" inputMode="decimal" placeholder="sem limite" value={f.min_price} onChange={(e) => set({ min_price: e.target.value })} />
              </Campo>
              <Campo id="preco-max" rotulo="Preço máx. (R$)">
                <Input id="preco-max" inputMode="decimal" placeholder="sem limite" value={f.max_price} onChange={(e) => set({ max_price: e.target.value })} />
              </Campo>
            </div>
            <Campo id="nota" rotulo="Nota mínima" ajuda="Só vale quando a loja informa a nota.">
              <Input id="nota" inputMode="decimal" value={f.min_rating} onChange={(e) => set({ min_rating: e.target.value })} />
            </Campo>
            <Campo id="avaliacoes" rotulo="Avaliações mínimas" ajuda="Só vale quando a loja informa.">
              <Input id="avaliacoes" inputMode="numeric" value={f.min_reviews} onChange={(e) => set({ min_reviews: e.target.value })} />
            </Campo>
          </div>

          <div className="flex items-start justify-between gap-3 rounded-lg border p-3">
            <div className="space-y-1">
              <Label htmlFor="aceitar-sem-desconto">Aceitar ofertas sem desconto informado</Label>
              <p className="text-xs text-muted-foreground">
                Desligado (padrão): oferta sem nenhum desconto é descartada. Isso vale principalmente para a Shopee, que informa o desconto só em parte dos produtos e nunca o preço original. Ligado, essas ofertas entram sem checar o desconto e o post mostra só o preço atual ("Por R$ X"); o desconto mínimo continua valendo para as que informam. O post da Shopee nunca mostra "De R$".
              </p>
            </div>
            <Switch id="aceitar-sem-desconto" checked={f.accept_without_discount} onChange={(v) => set({ accept_without_discount: v })} aria-label="Aceitar ofertas sem desconto informado" />
          </div>

          {temLoja('mercadolivre') && <BlocoMercadoLivre f={f} set={set} />}
          {temLoja('amazon') && <BlocoAmazon f={f} set={set} />}
          {(temShopee || temLoja('aliexpress')) && (
            <BlocoTemas f={f} set={set} lojas={[temShopee ? 'Shopee' : '', temLoja('aliexpress') ? 'AliExpress' : ''].filter(Boolean).join(' e ')} />
          )}
          {f.marketplaces.length === 0 && (
            <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">Marque as lojas do grupo na seção acima: as categorias e os temas de cada loja aparecem aqui.</p>
          )}

          <Campo
            id="kw-obrig"
            rotulo="Keywords obrigatórias"
            ajuda="Separe por vírgula. Na Shopee e na AliExpress são também as palavras que o robô busca. Plural simples vale (fone casa fones). Amazon e ML usam seus filtros próprios. Vazio = grupo geral."
          >
            <Textarea id="kw-obrig" rows={2} placeholder="fone, celular, notebook" value={f.keywords_required} onChange={(e) => set({ keywords_required: e.target.value })} />
            {!f.keywords_required.split(',').some((k) => k.trim()) && (
              <p className="rounded-md border border-brand-cyan/40 bg-brand-cyan/10 px-3 py-2 text-xs" data-testid="selo-geral">
                <span className="font-medium">{SELO_GRUPO_GERAL}.</span> Shopee: mais vendidos, sem palavra. AliExpress: uma categoria ampla por rodada (fone, smartwatch, cozinha…). Os filtros de qualidade continuam valendo.
              </p>
            )}
          </Campo>
          <Campo id="kw-bloq" rotulo="Keywords bloqueadas" ajuda={'Palavra inteira, sem acento e sem diferenciar maiúsculas: "gel" não bloqueia "geladeira".'}>
            <Textarea id="kw-bloq" rows={2} placeholder={PLACEHOLDER_KEYWORDS_BLOQUEADAS} value={f.keywords_blocked} onChange={(e) => set({ keywords_blocked: e.target.value })} />
          </Campo>
        </div>
      )}
    </div>
  );
}
