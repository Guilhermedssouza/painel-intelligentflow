// Regras de aviso (Fase 4B, Parte B) e série dos últimos 7 dias do Dashboard. Funções PURAS: o worker (ou a tela)
// busca os números e chama; aqui só se decide. Códigos fixos: um aviso aberto por conta+código (tabela alerts).

export type NivelAviso = 'critico' | 'atencao' | 'info';

export const CODIGOS_AVISO = {
  semMarketplace: 'sem_marketplace',
  semGrupoAtivo: 'sem_grupo_ativo',
  rodadaComErro: 'rodada_com_erro',
  filaVazia: 'fila_vazia',
  mlAprovadosParados: 'ml_aprovados_parados',
  semDestinoEfetivo: 'sem_destino_efetivo',
  aprovacaoPendente: 'aprovacao_pendente',
} as const;

/** Sem envio por tanto tempo (dentro da janela) = fila vazia. */
export const FILA_VAZIA_MS = 6 * 60 * 60_000;
/** Item do Mercado Livre aprovado há mais que isso sem sair = parado. */
export const ML_APROVADO_PARADO_MS = 3 * 60 * 60_000;

/** Oferta pendente em grupo que exige aprovação há mais que isso = esperando você. */
export const APROVACAO_PENDENTE_MS = 6 * 60 * 60_000;

/** `aprovacao_pendente` (5C): ofertas esperando aprovação do dono há mais de 6 h em grupo com "exigir aprovação". */
export function aprovacaoPendente(ofertasEsperando: number): boolean {
  return ofertasEsperando > 0;
}

export function mensagemAprovacaoPendente(total: number, grupo: string, outrosGrupos: number): string {
  const ofertas = total === 1 ? '1 oferta esperando' : `${total} ofertas esperando`;
  const resto = outrosGrupos > 0 ? ` (e mais ${outrosGrupos} ${outrosGrupos === 1 ? 'grupo' : 'grupos'})` : '';
  return `${ofertas} sua aprovação no grupo "${grupo}"${resto}. Nada sai desse grupo sem você aprovar na Produção.`;
}

/** `sem_marketplace`: nenhuma loja conectada. */
export function semMarketplace(lojasConectadas: number): boolean {
  return lojasConectadas <= 0;
}

/** `sem_grupo_ativo`: nenhum grupo de disparo ativo. */
export function semGrupoAtivo(gruposAtivos: number): boolean {
  return gruposAtivos <= 0;
}

/**
 * `rodada_com_erro`: abre se a ÚLTIMA rodada terminada de alguma automação acabou em 'erro'. Recebe um status por
 * automação (o da última rodada que não está 'rodando'; automação sem rodada não entra). Uma rodada seguinte que
 * termina sem erro (qualquer outro status) troca esse status e o aviso resolve.
 */
export function rodadaComErro(statusDaUltimaRodadaPorAutomacao: readonly string[]): { abrir: boolean; automacoes: number } {
  const n = statusDaUltimaRodadaPorAutomacao.filter((s) => s === 'erro').length;
  return { abrir: n > 0, automacoes: n };
}

export interface EntradaFilaVazia {
  /** Automação ligada (dispatch_enabled) e sem pausa por falhas. */
  ligada: boolean;
  /** "Pausar todas" da conta. */
  pausadaGeral: boolean;
  /** Janela em que `agoraMs` cai (null = fora da janela: nunca avisa). */
  janela: { inicioMs: number } | null;
  agoraMs: number;
  /** Último dispatch enviado da automação (ms) ou null se nunca. */
  ultimoEnvioMs: number | null;
}

/**
 * `fila_vazia`: automação ligada, dentro da janela e sem nenhum envio nas últimas 6 h. Refinamento contra falso aviso:
 * a contagem das 6 h só começa quando a janela abriu (às 08:30 não vale o silêncio da noite anterior).
 */
export function filaVazia(e: EntradaFilaVazia): boolean {
  if (!e.ligada || e.pausadaGeral || !e.janela) return false;
  const referencia = Math.max(e.janela.inicioMs, e.ultimoEnvioMs ?? 0);
  return e.agoraMs - referencia >= FILA_VAZIA_MS;
}

export interface EntradaMlParados {
  /** Algum grupo da conta tem `ml_require_approval` (o único caso em que o ML depende de aprovação). */
  gruposQueExigemAprovacao: number;
  /** Itens do ML 'aprovado' nesses grupos com mais de 3 h (idade medida desde a entrada na fila: ver nota no worker). */
  aprovadosAntigos: number;
  /** Envios do ML nesses grupos nas últimas 3 h (se saiu algum, a fila anda). */
  enviosMlUltimas3h: number;
  /** Há automação ligada, sem pausa, dentro da janela que cobre esses grupos (fora disso nada sai e é normal). */
  automacaoNaJanela: boolean;
}

/** `ml_aprovados_parados`: aprovado esperando há mais de 3 h e nada do ML saindo, com uma automação que deveria enviar. */
export function mlAprovadosParados(e: EntradaMlParados): boolean {
  return e.gruposQueExigemAprovacao > 0 && e.aprovadosAntigos > 0 && e.enviosMlUltimas3h === 0 && e.automacaoNaJanela;
}

export interface GrupoParaDestino {
  nome: string;
  /** Há destino Telegram ATIVO ligado ao grupo. */
  telegramAtivo: boolean;
  /** Há destino WhatsApp ATIVO ligado ao grupo. */
  whatsappAtivo: boolean;
}

export interface AutomacaoParaDestino {
  /** `dispatch_enabled` e sem `paused_at`. Automação desligada ou pausada nunca avisa. */
  ligada: boolean;
  sendWhatsapp: boolean;
  /** O grupo da automação de grupo; no Mix, todos os grupos dela. */
  grupos: readonly GrupoParaDestino[];
}

/**
 * `sem_destino_efetivo`: automação ligada em que NENHUM grupo tem destino que a automação realmente usa. Destino que
 * conta: Telegram ativo, ou WhatsApp ativo COM "Enviar no WhatsApp" ligado na automação. Sem grupos = não avalia (é outro
 * problema). Devolve o nome do primeiro grupo da primeira automação nessa situação, para a mensagem.
 */
export function semDestinoEfetivo(automacoes: readonly AutomacaoParaDestino[]): { abrir: boolean; grupo: string | null } {
  for (const a of automacoes) {
    if (!a.ligada || a.grupos.length === 0) continue;
    const algum = a.grupos.some((g) => g.telegramAtivo || (a.sendWhatsapp && g.whatsappAtivo));
    if (!algum) return { abrir: true, grupo: a.grupos[0]!.nome };
  }
  return { abrir: false, grupo: null };
}

export function mensagemSemDestinoEfetivo(grupo: string): string {
  return `A automação não tem para onde enviar: o grupo "${grupo}" só tem destino de WhatsApp e o envio no WhatsApp está desligado (ou não tem destino ativo). Ligue um canal do Telegram no grupo ou ative "Enviar no WhatsApp" na automação.`;
}

// ===== Dashboard: série dos últimos 7 dias =====

export interface PontoDia {
  /** AAAA-MM-DD no fuso de Brasília. */
  dia: string;
  /** DD/MM */
  rotulo: string;
  total: number;
}

const MS_DIA = 86_400_000;
const FUSO_BRT_MS = -3 * 60 * 60_000; // Brasil sem horário de verão desde 2019

/** Dia (AAAA-MM-DD) de um instante no fuso de Brasília (UTC−3 fixo). */
export function diaBrt(ms: number): string {
  return new Date(ms + FUSO_BRT_MS).toISOString().slice(0, 10);
}

/**
 * 7 pontos (do mais antigo até hoje, em Brasília) com a contagem de envios de cada dia; dia sem envio = 0. Datas fora
 * dos 7 dias ou inválidas são ignoradas. `datas` = ISO de cada envio (já um por item: ver `datasDosItensEnviados`).
 */
export function serieSeteDias(datas: readonly string[], agoraMs: number): PontoDia[] {
  const pontos: PontoDia[] = [];
  for (let i = 6; i >= 0; i--) {
    const dia = diaBrt(agoraMs - i * MS_DIA);
    pontos.push({ dia, rotulo: `${dia.slice(8, 10)}/${dia.slice(5, 7)}`, total: 0 });
  }
  const porDia = new Map(pontos.map((p) => [p.dia, p]));
  for (const d of datas) {
    const ms = Date.parse(d);
    if (!Number.isFinite(ms)) continue;
    const p = porDia.get(diaBrt(ms));
    if (p) p.total++;
  }
  return pontos;
}

/**
 * Uma data por ITEM enviado (a do primeiro envio), com a mesma chave de `contarItensEnviados`: um item com 2 destinos
 * conta 1. Assim o gráfico soma o mesmo que "Esta semana".
 */
export function datasDosItensEnviados(
  linhas: readonly { queue_item_id?: string | null; marketplace?: string | null; external_id?: string | null; id?: string; created_at: string }[],
): string[] {
  const primeira = new Map<string, string>();
  for (const l of linhas) {
    const chave = l.marketplace && l.external_id ? `${l.marketplace}:${l.external_id}` : (l.queue_item_id ?? l.id ?? String(primeira.size));
    const atual = primeira.get(chave);
    if (atual === undefined || Date.parse(l.created_at) < Date.parse(atual)) primeira.set(chave, l.created_at);
  }
  return [...primeira.values()];
}

// ===== Tela Avisos =====

const PESO_NIVEL: Record<string, number> = { critico: 0, atencao: 1, info: 2 };

/** Mais graves primeiro (crítico, atenção, informação), depois os mais novos. Nível desconhecido vai para o fim. */
export function ordenarAvisos<T extends { level: string; created_at: string }>(avisos: readonly T[]): T[] {
  return [...avisos].sort(
    (a, b) => (PESO_NIVEL[a.level] ?? 9) - (PESO_NIVEL[b.level] ?? 9) || Date.parse(b.created_at) - Date.parse(a.created_at),
  );
}

/**
 * Link do botão de ação do aviso: só caminho INTERNO (começa com "/"). Fora disso o botão não aparece (null). Também
 * recusa "//host" e "/\host" (o navegador trata como outro site) e caracteres de controle.
 */
export function hrefInterno(href: string | null | undefined): string | null {
  if (typeof href !== 'string' || !href.startsWith('/')) return null;
  if (href.startsWith('//') || href.startsWith('/\\') || /[\u0000-\u001f\u007f\\]/.test(href)) return null;
  return href;
}
