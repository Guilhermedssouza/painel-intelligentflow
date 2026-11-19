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
 * Rodízio automático do Mercado Livre (02/11): grupo sem categorias alterna por esta lista, uma por coleta, para não
 * depender de o dono escolher e lembrar. Sem ele, o hub devolvia sempre os mesmos 36 mais vendidos gerais e, com 7 dias
 * sem repetir, 27 de 36 caíam como repetidos (31/10–01/11: 0 entraram).
 * Cada código foi conferido ao vivo em 02/11/2026 pelo "Testar busca" (código errado NÃO dá erro: o hub devolve os mais
 * vendidos gerais, que naquele dia eram creatina + filamento 3D; cada código abaixo trouxe produtos do próprio tema).
 * Fora de propósito: MLB1144 (Games) é válido, mas veio quase só cartão-presente digital, sem preço antigo (cairia todo
 * em "sem desconto"). Ordem: temas alternados. Categorias postas no grupo substituem esta lista.
 */
export const CATEGORIAS_ML_AUTOMATICAS: readonly string[] = [
  'MLB1051', // Celulares e Telefones (fones, celulares)
  'MLB1574', // Casa, Móveis e Decoração (lavanderia, capa de colchão, tapete)
  'MLB1000', // Eletrônicos, Áudio e Vídeo (fones, caixa de som)
  'MLB1246', // Beleza e Cuidado Pessoal (dermocosmético, shampoo, body splash)
  'MLB263532', // Ferramentas (serra copo, lavadora de alta pressão)
  'MLB5726', // Eletrodomésticos (aspirador, cafeteira, pipoqueira)
  'MLB1276', // Esportes e Fitness (creatina, whey, tênis)
  'MLB1648', // Informática (veio muito filamento de impressora 3D)
  'MLB1132', // Brinquedos e Hobbies (cozinha infantil, LEGO)
  'MLB1071', // Animais (tapete higiênico, cama de gato, antipulgas)
];

/** Alvos da coleta do ML: os do grupo (`alvosMl`) ou, sem nenhum, o rodízio automático. */
export function alvosMlDaColeta(categorias: readonly CategoriaMl[] | null | undefined): string[] {
  const doGrupo = alvosMl(categorias);
  return doGrupo.length ? doGrupo : [...CATEGORIAS_ML_AUTOMATICAS];
}

/**
 * Palavras de busca de uma loja num grupo GERAL. Shopee: '' (sem palavra, mais vendidos). Mercado Livre: '' com a categoria da vez
 * (`categoriaMl`, do rodízio de `alvosMl`) ou, sem categoria, só mais vendidos. AliExpress: a categoria da vez.
 * Outras lojas ainda não têm modo geral (Fases 6 e 7): lista vazia.
 */
export function palavrasGerais(m: Marketplace, categoriaAliExpress: string, categoriaMl?: string | readonly string[]): { palavra: string; origem: string; categoria?: string }[] {
  if (m === 'shopee') return [{ palavra: '', origem: ORIGEM_GERAL_SHOPEE }];
  if (m === 'mercadolivre') {
    // Uma categoria ou várias (a coleta visita cada uma com UMA página: mesma quantidade de chamadas, mais variedade).
    const lista = (typeof categoriaMl === 'string' ? [categoriaMl] : [...(categoriaMl ?? [])]).filter(Boolean);
    return lista.length ? lista.map((c) => ({ palavra: '', origem: c, categoria: c })) : [{ palavra: '', origem: ORIGEM_GERAL_MERCADOLIVRE }];
  }
  if (m === 'aliexpress') return [{ palavra: categoriaAliExpress, origem: categoriaAliExpress }];
  return [];
}
