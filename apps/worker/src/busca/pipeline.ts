// Busca manual: adaptador(es) → filtros do grupo + filtro rápido → dedupe → link curto só para quem entra na fila.
// Sem acesso a banco nem a HTTP próprio: recebe os adaptadores e o que já saiu (testável com adaptadores falsos).

import {
  ehGrupoGeral,
  normalizarTexto,
  palavrasGerais,
  proximaCategoria,
  removerDuplicados,
  aplicarFiltroRapido,
  contarDescartes,
  filtrosDoGrupo,
  linkCurtoOk,
  marketplacesComCategoria,
  triarCandidatas,
  type ContagemDescarte,
  type EnvioAnterior,
  type IdFiltroRapido,
  type LinhaGrupo,
  type Marketplace,
  type MotivoBusca,
  type Offer,
  type OrigemDesconto,
} from '@intelligentflow/core';
import { log } from '../log';
import { ErroTempoEsgotado } from '../marketplaces/comTimeout';
import { CODIGO_BLOQUEIO_403, ehSessaoExpirada } from '../marketplaces/mercadolivre';
import { ErroMarketplace, type MarketplaceAdapter } from '../marketplaces/tipos';

/** Páginas por palavra-chave (até juntar candidatos suficientes) e teto de chamadas por loja. */
export const MAX_PAGINAS = 3;
/** Mercado Livre: no máximo 2 páginas do hub por coleta (18 por página), no total, não por palavra. */
export const MAX_PAGINAS_ML = 2;
export const MAX_CHAMADAS_POR_LOJA = 6;
/**
 * Busca de uma palavra só (o modo geral) que chegou à 3ª página sem NENHUMA aprovada: continua até aqui (dentro do teto de
 * chamadas). Caso real (conta do amigo, 31/10–02/11): Mix só Shopee, os mesmos mais vendidos do topo já enviados nos últimos
 * 7 dias, 0 novos e rodada vazia. Não vale para o Mercado Livre (2 páginas, por causa da conta).
 */
export const MAX_PAGINAS_SEM_APROVADA = 6;
/** Itens por página nas lojas de API oficial (Shopee, AliExpress), como a busca manual de 50: mesmas chamadas, mais fundo na lista. */
export const TAMANHO_PAGINA_API = 50;
export const MAX_PALAVRAS = 5;
export const MAX_RODADAS_LINK = 3;

export interface LojaDaBusca {
  marketplace: Marketplace;
  adaptador: MarketplaceAdapter<any>;
  credencial: unknown;
}

export interface EntradaBusca {
  grupo: LinhaGrupo;
  lojas: LojaDaBusca[];
  quantidade: number;
  filtroRapido: IdFiltroRapido;
  /** O que já está na fila ou saiu neste grupo dentro de dedupe_days (marketplace + externalId + título). */
  anteriores: EnvioAnterior[];
  /** (i) O que já SAIU nos destinos deste grupo dentro de dedupe_days, vindo de QUALQUER grupo de disparo. */
  anterioresDestinos?: EnvioAnterior[];
  /** Modo geral: palavra ampla da AliExpress nesta busca (rodízio da automação). Ausente = a primeira da lista. */
  categoriaAliExpress?: string;
  /** Modo geral: categoria (ou subcategoria) do Mercado Livre desta busca (rodízio de `alvosMl`). Ausente = mais vendidos geral. */
  categoriaMl?: string;
  /** Mercado Livre, modo geral: categorias desta coleta (cada uma com 1 página). Tem prioridade sobre `categoriaMl`. */
  categoriasMl?: string[];
  agora: Date;
}

export interface Aceita {
  oferta: Offer;
  /** Link final (curto, ≤ 100 caracteres). */
  link: string;
  desconto: number | undefined;
  origemDesconto: OrigemDesconto | undefined;
  /** Palavra-chave ou categoria que trouxe o item (regra de variedade da rodada). */
  origem: string;
}

export interface ResultadoLoja {
  marketplace: Marketplace;
  vieram: number;
  aceitas: Aceita[];
  descartes: ContagemDescarte[];
  erro?: string;
  avisos: string[];
  /** A sessão do navegador da loja (Mercado Livre) venceu durante o link: quem chama marca a credencial e abre o aviso. */
  sessaoExpirada?: boolean;
  /** Mensagem de sessão expirada, vinda do adaptador (não depende da posição em `avisos`). */
  mensagemSessao?: string;
  /** O site respondeu 403 ao gerar link (sessão vencida OU bloqueio): quem chama conta repetições antes de marcar erro. */
  bloqueio403?: boolean;
}

export interface ResultadoBusca {
  lojas: ResultadoLoja[];
  vieram: number;
  entraram: number;
  descartes: ContagemDescarte[];
}

/** Itens por loja quando a busca é em "Todos": divide a quantidade pedida (arredonda para cima). */
export function metaPorLoja(quantidade: number, lojas: number): number {
  return Math.max(1, Math.ceil(quantidade / Math.max(1, lojas)));
}

/** Palavras da busca: as keywords obrigatórias do grupo (Shopee e AliExpress só buscam por palavra-chave). */
export function palavrasDeBusca(grupo: Pick<LinhaGrupo, 'keywords_required'>): string[] {
  return (grupo.keywords_required ?? []).map((k) => k.trim().replace(/\s+/g, ' ')).filter((k) => k.length >= 2).slice(0, MAX_PALAVRAS);
}

/** Palavras (e a origem de cada uma) de uma loja: as keywords do grupo, ou, no grupo GERAL, as da loja. */
export function buscasDaLoja(
  grupo: Pick<LinhaGrupo, 'keywords_required'>,
  m: Marketplace,
  categoriaAliExpress?: string,
  categoriaMl?: string | readonly string[],
): { palavra: string; origem: string; categoria?: string }[] {
  if (ehGrupoGeral(grupo)) return palavrasGerais(m, categoriaAliExpress ?? proximaCategoria(null), categoriaMl);
  return palavrasDeBusca(grupo).map((p) => ({ palavra: p, origem: normalizarTexto(p) }));
}

// Antes a página encolhia com a meta da rodada (meta 4 → 18 por página → só os 54 primeiros mais vendidos; a busca manual de
// 50 olhava 150 e achava novidade). Agora a meta só decide quando parar, não o quanto se olha por chamada.
// Mercado Livre: o hub devolve 18 por página de qualquer jeito; mantém a conta antiga para não mudar o pedido.
const tamanhoPagina = (m: Marketplace, quantidade: number) => (m === 'mercadolivre' ? Math.min(50, quantidade * 2 + 10) : TAMANHO_PAGINA_API);

async function buscarLoja(e: EntradaBusca, loja: LojaDaBusca, meta: number): Promise<ResultadoLoja> {
  const { grupo } = e;
  const filtros = aplicarFiltroRapido(filtrosDoGrupo(grupo), e.filtroRapido);
  const triagem = (ofertas: Offer[]) =>
    triarCandidatas(ofertas, filtros, {
      exigirImagem: grupo.image_mode === 'foto',
      anteriores: e.anteriores,
      dedupeDias: grupo.dedupe_days,
      marketplacesComCategoria: marketplacesComCategoria(grupo),
      agora: e.agora,
    });
  const resultado: ResultadoLoja = { marketplace: loja.marketplace, vieram: 0, aceitas: [], descartes: [], avisos: [] };

  const buscas = buscasDaLoja(grupo, loja.marketplace, e.categoriaAliExpress, e.categoriasMl?.length ? e.categoriasMl : e.categoriaMl);
  if (!buscas.length) {
    resultado.erro = ehGrupoGeral(grupo)
      ? 'Esta loja ainda não tem modo geral. Preencha "Keywords obrigatórias" no grupo.'
      : 'O grupo não tem palavras-chave obrigatórias. Esta loja busca por palavra-chave: edite o grupo e preencha "Keywords obrigatórias".';
    return resultado;
  }

  // 1) Candidatas: palavra por palavra, página por página (até 3), parando quando já há aprovadas suficientes.
  const motivos: MotivoBusca[] = [];
  const candidatas = new Map<string, Offer>();
  const origens = new Map<string, string>();
  const limite = tamanhoPagina(loja.marketplace, e.quantidade);
  let chamadas = 0;
  let aprovadas = 0;
  let reservas = 0;
  let semRespostaNaBusca = false;
  // Mercado Livre: hub de afiliados, no máximo 2 chamadas (páginas) por coleta no total, não por palavra.
  const maxChamadas = loja.marketplace === 'mercadolivre' ? MAX_PAGINAS_ML : MAX_CHAMADAS_POR_LOJA;
  // Uma palavra só (modo geral ou grupo de nicho de 1 palavra) e nenhuma aprovada até a 3ª página: vai mais fundo.
  const podeAprofundar = loja.marketplace !== 'mercadolivre' && buscas.length === 1;
  // Mercado Livre com mais de uma categoria na coleta: 1 página de cada (as mesmas 2 chamadas, em vez de 2 páginas da mesma categoria).
  const paginasPorBusca = loja.marketplace === 'mercadolivre' && buscas.length > 1 ? 1 : MAX_PAGINAS;
  busca: for (const { palavra, origem, categoria } of buscas) {
    for (let pagina = 1; pagina <= paginasPorBusca || (podeAprofundar && aprovadas === 0 && pagina <= MAX_PAGINAS_SEM_APROVADA); pagina++) {
      if (chamadas >= maxChamadas) break busca;
      chamadas++;
      let pagina_: Offer[];
      try {
        pagina_ = await loja.adaptador.search(loja.credencial, { keyword: palavra, limite, pagina, ...(categoria ? { categoria } : {}), aoUsarReserva: () => void reservas++, aoDescartar: (m) => void motivos.push(m) });
      } catch (err) {
        if (!(err instanceof ErroMarketplace)) throw err;
        log.aviso(`[busca] erro na loja: loja=${loja.marketplace} codigo=${err.codigo ?? '-'}`);
        const semResposta = err instanceof ErroTempoEsgotado;
        // Mercado Livre: a sessão (ou o 403) pode falhar já na busca; quem chama marca a credencial / conta os 403.
        const sessao = ehSessaoExpirada(err);
        const bloqueio = err.codigo === CODIGO_BLOQUEIO_403;
        if (sessao) {
          resultado.sessaoExpirada = true;
          resultado.mensagemSessao = err.mensagem;
          motivos.push('sessao_expirada');
        } else if (bloqueio) resultado.bloqueio403 = true;
        if (candidatas.size === 0) {
          resultado.erro = err.mensagem;
          if (semResposta) motivos.push('loja_sem_resposta');
          resultado.descartes = contarDescartes(motivos);
          return resultado;
        }
        resultado.avisos.push(err.mensagem);
        if (semResposta) semRespostaNaBusca = true;
        break busca;
      }
      let novas = 0;
      for (const o of pagina_) {
        if (candidatas.has(o.externalId)) continue;
        candidatas.set(o.externalId, o);
        origens.set(o.externalId, origem);
        novas++;
      }
      aprovadas = triagem([...candidatas.values()]).aprovadas.length;
      if (aprovadas >= meta) break busca;
      // Página vazia (ou só com o que já veio): acabaram as páginas dessa palavra. Não usa "página curta" como sinal:
      // a AliExpress descarta ofertas em moeda errada e uma página cheia pode chegar com menos itens.
      if (novas === 0) break;
    }
  }
  resultado.vieram = candidatas.size;

  // 2) Triagem final: sem imagem, repetido, desconto, preço, vendas, nota, palavras.
  const t = triagem([...candidatas.values()]);
  motivos.push(...t.descartadas.map((d) => d.motivo));
  for (let i = 0; i < reservas; i++) motivos.push('fallback_ordenacao');
  if (semRespostaNaBusca) motivos.push('loja_sem_resposta');

  // 2b) (i) Dedupe por DESTINO: já saiu num destino deste grupo (por outro grupo de disparo) → não entra.
  if (e.anterioresDestinos?.length) {
    const { novas, duplicadas } = removerDuplicados(t.aprovadas.map((a) => a.oferta), e.anterioresDestinos, grupo.dedupe_days, e.agora);
    const fica = new Set(novas);
    for (const _ of duplicadas) motivos.push('repetido_destino');
    t.aprovadas = t.aprovadas.filter((a) => fica.has(a.oferta));
  }

  // 3) Link curto, em lote, só para quem vai entrar (maior desconto primeiro). Quem não tiver link ≤ 100 caracteres sai.
  const fila = [...t.aprovadas];
  for (let rodada = 0; rodada < MAX_RODADAS_LINK && resultado.aceitas.length < meta && fila.length; rodada++) {
    const lote = fila.splice(0, meta - resultado.aceitas.length);
    let curtos = new Map<string, string>();
    if (loja.adaptador.linksCurtos && !resultado.sessaoExpirada && !resultado.bloqueio403) {
      try {
        const r = await loja.adaptador.linksCurtos(loja.credencial, lote.map((l) => l.oferta));
        curtos = r.links;
        if (r.sessaoExpirada) {
          // Só esta loja sai da rodada (aviso, não descarte de produto); os links que já saíram valem.
          resultado.sessaoExpirada = true;
          resultado.mensagemSessao = r.erro;
          resultado.avisos.push(r.erro ?? 'Sessão expirada.');
          motivos.push('sessao_expirada');
        } else if (r.bloqueio403) {
          resultado.bloqueio403 = true;
          resultado.avisos.push(r.erro ?? 'O site respondeu 403.');
        } else if (r.erro) resultado.avisos.push(`Não consegui gerar o link curto de algumas ofertas: ${r.erro}`);
      } catch (err) {
        // Só o prazo da rodada é isolado aqui: a loja pendurou, o lote fica sem link curto e as outras lojas seguem.
        if (!(err instanceof ErroTempoEsgotado)) throw err;
        log.aviso(`[busca] link curto sem resposta: loja=${loja.marketplace}`);
        resultado.avisos.push(err.mensagem);
        motivos.push('loja_sem_resposta');
      }
    }
    for (const a of lote) {
      const link = curtos.get(a.oferta.externalId) ?? a.oferta.affiliateUrl;
      if (!link && (resultado.sessaoExpirada || resultado.bloqueio403)) continue;
      if (!link) motivos.push('sem_link');
      else if (!linkCurtoOk(link)) motivos.push('link_longo');
      else resultado.aceitas.push({ oferta: a.oferta, link, desconto: a.desconto, origemDesconto: a.origemDesconto, origem: origens.get(a.oferta.externalId) ?? '' });
    }
    if (resultado.sessaoExpirada || resultado.bloqueio403) break; // sem sessão, nenhum outro lote consegue link
  }
  // O que sobrou sem precisar de link não é descarte: só não coube na quantidade pedida.
  resultado.descartes = contarDescartes(motivos);
  resultado.avisos = [...new Set(resultado.avisos)];
  return resultado;
}

export async function executarBusca(e: EntradaBusca): Promise<ResultadoBusca> {
  const meta = metaPorLoja(e.quantidade, e.lojas.length);
  const lojas: ResultadoLoja[] = [];
  for (const loja of e.lojas) lojas.push(await buscarLoja(e, loja, meta));

  const todos = new Map<string, ContagemDescarte>();
  for (const l of lojas) {
    for (const d of l.descartes) {
      const atual = todos.get(d.chave);
      if (atual) atual.total += d.total;
      else todos.set(d.chave, { ...d });
    }
  }
  return {
    lojas,
    vieram: lojas.reduce((n, l) => n + l.vieram, 0),
    entraram: lojas.reduce((n, l) => n + l.aceitas.length, 0),
    descartes: [...todos.values()].sort((a, b) => b.total - a.total || a.rotulo.localeCompare(b.rotulo)),
  };
}
