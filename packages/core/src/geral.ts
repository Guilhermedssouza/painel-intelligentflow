// Modo GERAL (grupo sem keywords obrigatórias): a loja escolhe os produtos.
// - Shopee: productOfferV2 sem palavra-chave, mais vendidos (sortType 2), até 3 páginas.
// - AliExpress: product.query exige palavra OU categoria. O método aliexpress.affiliate.category.get existe nos SDKs
//   públicos, mas não deu para confirmar com chamada real (o proxy bloqueia a AliExpress): usamos uma lista FIXA de
//   palavras amplas em português, uma por rodada, sem repetir a anterior (rodízio).
//   Quando a Advanced API (hotproduct.query) for aprovada, a troca é a constante METODO_BUSCA_ALIEXPRESS no worker;
//   o rodízio continua valendo (o hotproduct.query também aceita keywords).

import type { CategoriaMl } from './grupo';
import type { Marketplace } from './types';

/** Palavras amplas da AliExpress no modo geral (decisão do dono, 07/10/2026). */
export const CATEGORIAS_GERAIS_ALIEXPRESS: readonly string[] = [
  'fone',
  'smartwatch',
  'carregador',
  'cozinha',
  'organização casa',
  'maquiagem',
  'ferramenta',
  'brinquedo',
  'pet',
  'academia',
];

/** Origem dos itens da Shopee no modo geral (a loja não diz a categoria na consulta usada). */
export const ORIGEM_GERAL_SHOPEE = 'mais vendidos';

/** Origem dos itens do Mercado Livre no modo geral: hub de afiliados com o filtro `best_seller` e sem palavra. */
export const ORIGEM_GERAL_MERCADOLIVRE = 'mais vendidos';

/**
 * Próxima categoria do rodízio: a seguinte à anterior, em ordem (nunca repete a anterior e passa por todas).
 * Anterior desconhecida (primeira rodada ou lista mudou) → a primeira.
 */
export function proximaCategoria(anterior: string | null | undefined, lista: readonly string[] = CATEGORIAS_GERAIS_ALIEXPRESS): string {
  if (!lista.length) throw new Error('lista de categorias vazia');
  const i = anterior == null ? -1 : lista.indexOf(anterior);
  return lista[(i + 1) % lista.length]!;
}

/**
 * Alvos do rodízio do Mercado Livre no modo geral: para cada categoria, as suas subcategorias (ou a própria categoria se
 * não tiver subs), na ordem em que o dono escreveu. Repetidos saem uma vez só. Sem categorias = lista vazia (mais vendidos geral).
 */
export function alvosMl(categorias: readonly CategoriaMl[] | null | undefined): string[] {
  const alvos: string[] = [];
  for (const c of categorias ?? []) {
    const ids = c.subs.length ? c.subs : [c.id];
    for (const id of ids) if (id && !alvos.includes(id)) alvos.push(id);
  }
  return alvos;
}

/**
 * Palavras de busca de uma loja num grupo GERAL. Shopee: '' (sem palavra, mais vendidos). Mercado Livre: '' com a categoria da vez
 * (`categoriaMl`, do rodízio de `alvosMl`) ou, sem categoria, só mais vendidos. AliExpress: a categoria da vez.
 * Outras lojas ainda não têm modo geral (Fases 6 e 7): lista vazia.
 */
export function palavrasGerais(m: Marketplace, categoriaAliExpress: string, categoriaMl?: string): { palavra: string; origem: string; categoria?: string }[] {
  if (m === 'shopee') return [{ palavra: '', origem: ORIGEM_GERAL_SHOPEE }];
  if (m === 'mercadolivre') return categoriaMl ? [{ palavra: '', origem: categoriaMl, categoria: categoriaMl }] : [{ palavra: '', origem: ORIGEM_GERAL_MERCADOLIVRE }];
  if (m === 'aliexpress') return [{ palavra: categoriaAliExpress, origem: categoriaAliExpress }];
  return [];
}
