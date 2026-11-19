// Catálogo de categorias do Mercado Livre por NOME (tela Grupos). Só entra aqui código conferido ao vivo (regra 2 do
// CLAUDE.md): código errado NÃO dá erro no hub, ele devolve os mais vendidos gerais. Os 10 de `CATEGORIAS_ML_AUTOMATICAS`
// foram conferidos em 02/11/2026 pelo "Testar busca". Subcategorias (fones, televisores…) só entram depois de conferidas
// na VPS com `apps/worker/scripts/ml-categorias-spike.ts`; até lá a lista fica vazia de propósito.

import { CATEGORIAS_ML_AUTOMATICAS } from './geral';

export interface CategoriaMlCatalogo {
  id: string;
  nome: string;
  /** Subcategorias já conferidas (id + nome). */
  subs: { id: string; nome: string }[];
}

export const CATALOGO_CATEGORIAS_ML: readonly CategoriaMlCatalogo[] = [
  { id: 'MLB1051', nome: 'Celulares e Telefones', subs: [] },
  { id: 'MLB1574', nome: 'Casa, Móveis e Decoração', subs: [] },
  { id: 'MLB1000', nome: 'Eletrônicos, Áudio e Vídeo', subs: [] },
  { id: 'MLB1246', nome: 'Beleza e Cuidado Pessoal', subs: [] },
  { id: 'MLB263532', nome: 'Ferramentas', subs: [] },
  { id: 'MLB5726', nome: 'Eletrodomésticos', subs: [] },
  { id: 'MLB1276', nome: 'Esportes e Fitness', subs: [] },
  { id: 'MLB1648', nome: 'Informática', subs: [] },
  { id: 'MLB1132', nome: 'Brinquedos e Hobbies', subs: [] },
  { id: 'MLB1071', nome: 'Animais', subs: [] },
];

/** Nome legível de um código (categoria ou subcategoria); código fora do catálogo volta como veio. */
export function nomeCategoriaMl(id: string): string {
  for (const c of CATALOGO_CATEGORIAS_ML) {
    if (c.id === id) return c.nome;
    const s = c.subs.find((x) => x.id === id);
    if (s) return `${c.nome} › ${s.nome}`;
  }
  return id;
}

/** O rodízio automático (grupo sem categorias) e o catálogo precisam andar juntos. */
export const IDS_CATALOGO_ML: readonly string[] = CATALOGO_CATEGORIAS_ML.map((c) => c.id);
export const CATALOGO_COBRE_AUTOMATICAS = CATEGORIAS_ML_AUTOMATICAS.every((id) => IDS_CATALOGO_ML.includes(id));

/** Filtros do botão "Recomendado" (padrão de marca: docs/PADRAO-MARCA.md). Desconto sempre obrigatório. */
export const FILTROS_RECOMENDADOS = {
  min_discount_pct: 10,
  max_discount_pct: 80,
  min_rating: 4,
  min_reviews: 50,
  accept_without_discount: false,
} as const;

// ===== Temas por nome para as lojas que buscam por PALAVRA (Shopee e AliExpress) =====
// Essas lojas não têm id de categoria confirmado (regra 2 do CLAUDE.md): a busca é por palavra-chave, e um tema é só uma
// palavra pronta para marcar, que vai para as "Keywords obrigatórias" do grupo (que são também as palavras buscadas).
// Teto: `MAX_PALAVRAS` (5) palavras buscadas por grupo no worker.

export interface TemaPalavra {
  nome: string;
  /** Palavra inteira (sem acento/maiúscula na comparação) que o robô busca e que o título precisa conter. */
  palavra: string;
}

export const MAX_TEMAS_POR_GRUPO = 5;

export const TEMAS_PALAVRAS: readonly TemaPalavra[] = [
  { nome: 'Fones de ouvido', palavra: 'fone' },
  { nome: 'Televisões', palavra: 'tv' },
  { nome: 'Celulares', palavra: 'celular' },
  { nome: 'Smartwatch', palavra: 'smartwatch' },
  { nome: 'Carregadores', palavra: 'carregador' },
  { nome: 'Caixas de som', palavra: 'caixa de som' },
  { nome: 'Notebooks', palavra: 'notebook' },
  { nome: 'Cozinha', palavra: 'cozinha' },
  { nome: 'Organização da casa', palavra: 'organizador' },
  { nome: 'Maquiagem', palavra: 'maquiagem' },
  { nome: 'Ferramentas', palavra: 'ferramenta' },
  { nome: 'Brinquedos', palavra: 'brinquedo' },
  { nome: 'Pet', palavra: 'pet' },
  { nome: 'Academia', palavra: 'academia' },
];

const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Palavras digitadas no campo (separadas por vírgula), sem vazios. */
export function palavrasDoCampo(texto: string): string[] {
  return texto.split(',').map((p) => p.trim()).filter(Boolean);
}

export function temaMarcado(texto: string, palavra: string): boolean {
  return palavrasDoCampo(texto).some((p) => semAcento(p) === semAcento(palavra));
}

/** Marca ou desmarca um tema no campo de keywords, preservando as outras palavras que o cliente digitou. */
export function alternarTema(texto: string, palavra: string): string {
  const atuais = palavrasDoCampo(texto);
  const ja = atuais.some((p) => semAcento(p) === semAcento(palavra));
  const novas = ja ? atuais.filter((p) => semAcento(p) !== semAcento(palavra)) : [...atuais, palavra];
  return novas.join(', ');
}
