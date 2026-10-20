// Modo GERAL (grupo sem keywords obrigatórias): a loja escolhe os produtos.
// - Shopee: productOfferV2 sem palavra-chave, mais vendidos (sortType 2), até 3 páginas.
// - AliExpress: product.query exige palavra OU categoria. O método aliexpress.affiliate.category.get existe nos SDKs
//   públicos, mas não deu para confirmar com chamada real (o proxy bloqueia a AliExpress): usamos uma lista FIXA de
//   palavras amplas em português, uma por rodada, sem repetir a anterior (rodízio).
//   Quando a Advanced API (hotproduct.query) for aprovada, a troca é a constante METODO_BUSCA_ALIEXPRESS no worker;
//   o rodízio continua valendo (o hotproduct.query também aceita keywords).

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
 * Palavras de busca de uma loja num grupo GERAL. Shopee e Mercado Livre: '' (sem palavra, mais vendidos). AliExpress: a categoria da vez.
 * Outras lojas ainda não têm modo geral (Fases 6 e 7): lista vazia.
 */
export function palavrasGerais(m: Marketplace, categoriaAliExpress: string): { palavra: string; origem: string }[] {
  if (m === 'shopee') return [{ palavra: '', origem: ORIGEM_GERAL_SHOPEE }];
  if (m === 'mercadolivre') return [{ palavra: '', origem: ORIGEM_GERAL_MERCADOLIVRE }];
  if (m === 'aliexpress') return [{ palavra: categoriaAliExpress, origem: categoriaAliExpress }];
  return [];
}
