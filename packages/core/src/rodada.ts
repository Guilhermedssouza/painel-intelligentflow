// Rodada da automação (Fase 4A): regras puras usadas pelo worker e pela tela Automações.
// - variedade: no máximo 2 itens seguidos da mesma origem (palavra/categoria) e lojas intercaladas;
// - tetos POR DESTINO (hora e dia, somando todas as automações e o manual) e por instância do WhatsApp;
// - itens por rodada POR CANAL; intervalo aleatório entre posts de cada canal;
// - validação da automação e das configurações (o painel e o servidor usam a mesma).

import { INTERVALOS_RODADA_MIN, minutosDe } from './agenda';
import { soSaiAprovado, type ContagemDescarte } from './fila';
import { MARKETPLACE_IDS, type Marketplace } from './types';

// ===== Variedade =====

export const MAX_SEGUIDOS_MESMA_ORIGEM = 2;

/**
 * Reordena para (1) nunca ter mais de 2 seguidos da mesma origem e (2) intercalar lojas quando houver mais de uma.
 * Guloso e estável: entre os candidatos que respeitam as regras, vale a ordem original (fresco/maior desconto primeiro).
 * Quando não há como respeitar (ex.: grupo de nicho com uma palavra só, ou a única categoria da rodada), o que sobra
 * segue na ordem — a regra não corta posts, só intercala o que dá.
 */
export function ordenarComVariedade<T extends { origem: string; marketplace: string }>(itens: readonly T[]): T[] {
  const resto = [...itens];
  const saida: T[] = [];
  const variasLojas = new Set(itens.map((i) => i.marketplace)).size > 1;
  while (resto.length) {
    const ult = saida[saida.length - 1];
    const penult = saida[saida.length - 2];
    const terceiroSeguido = (i: T) => !!ult && !!penult && ult.origem === i.origem && penult.origem === i.origem;
    const mesmaLoja = (i: T) => variasLojas && !!ult && ult.marketplace === i.marketplace;
    let idx = resto.findIndex((i) => !terceiroSeguido(i) && !mesmaLoja(i));
    if (idx < 0) idx = resto.findIndex((i) => !terceiroSeguido(i));
    if (idx < 0) idx = 0;
    saida.push(resto.splice(idx, 1)[0]!);
  }
  return saida;
}

/** Quantas vezes a regra das 2 seguidas foi quebrada (para o teste e o resumo). */
export function sequenciasLongas(itens: readonly { origem: string }[]): number {
  let n = 0;
  for (let i = 2; i < itens.length; i++) if (itens[i]!.origem === itens[i - 1]!.origem && itens[i]!.origem === itens[i - 2]!.origem) n++;
  return n;
}

// ===== Tetos =====

export type CanalEnvio = 'telegram' | 'whatsapp';

export interface ConfigTetos {
  porHora: Record<CanalEnvio, number>;
  porDia: Record<CanalEnvio, number>;
  /** WhatsApp: mensagens por hora somando todos os grupos da instância. */
  instanciaWaHora: number;
}

/** Padrões (decisão do dono, 07/10/2026): WA 6/h e 25/dia, TG 15/h e 60/dia, instância WA 20/h. */
export const TETOS_PADRAO: ConfigTetos = {
  porHora: { telegram: 15, whatsapp: 6 },
  porDia: { telegram: 60, whatsapp: 25 },
  instanciaWaHora: 20,
};

export interface UsoDestino {
  canal: CanalEnvio;
  /** Posts já enviados a este destino NESTA rodada. */
  nestaRodada: number;
  /** Posts enviados a este destino na última hora (todas as automações + manual). */
  ultimaHora: number;
  /** Posts enviados a este destino hoje (Brasília). */
  hoje: number;
}

export type MotivoTeto = 'itens_por_rodada' | 'teto_hora' | 'teto_dia' | 'teto_instancia';

export const ROTULO_TETO: Record<MotivoTeto, string> = {
  itens_por_rodada: 'itens por rodada do canal',
  teto_hora: 'teto por hora do destino',
  teto_dia: 'teto do dia do destino',
  teto_instancia: 'teto por hora da instância do WhatsApp',
};

/** O destino pode receber mais um post agora? (itens por rodada do canal, tetos do destino e da instância) */
export function podeReceber(
  u: UsoDestino,
  itensPorRodada: Record<CanalEnvio, number>,
  tetos: ConfigTetos,
  instanciaWaUltimaHora: number,
): { ok: true } | { ok: false; motivo: MotivoTeto } {
  if (u.nestaRodada >= itensPorRodada[u.canal]) return { ok: false, motivo: 'itens_por_rodada' };
  if (u.hoje >= tetos.porDia[u.canal]) return { ok: false, motivo: 'teto_dia' };
  if (u.ultimaHora >= tetos.porHora[u.canal]) return { ok: false, motivo: 'teto_hora' };
  if (u.canal === 'whatsapp' && instanciaWaUltimaHora >= tetos.instanciaWaHora) return { ok: false, motivo: 'teto_instancia' };
  return { ok: true };
}

/** Intervalo aleatório entre posts de um canal, em ms, dentro de [min, max] segundos. */
export function sortearIntervaloMs(minS: number, maxS: number, aleatorio: () => number): number {
  const a = Math.max(0, Math.min(0.999999, aleatorio()));
  return Math.round((minS + a * (maxS - minS)) * 1000);
}

/** Falhas seguidas no mesmo destino que pausam a automação (com aviso crítico). */
export const FALHAS_SEGUIDAS_PAUSA = 3;

/** As últimas N tentativas (mais recente primeiro) do destino nesta automação falharam todas? */
export function deveriaPausar(ultimosStatus: readonly ('enviado' | 'falhou')[]): boolean {
  return ultimosStatus.length >= FALHAS_SEGUIDAS_PAUSA && ultimosStatus.slice(0, FALHAS_SEGUIDAS_PAUSA).every((s) => s === 'falhou');
}

// ===== Automação: padrões e validação =====

export type TipoAutomacao = 'grupo' | 'mix';

export interface DadosAutomacao {
  kind: TipoAutomacao;
  /** kind 'grupo': o grupo de disparo. */
  group_id: string | null;
  /** kind 'mix': grupos de destino e lojas do sorteio (vazio = todas as conectadas). */
  group_ids: string[];
  mix_marketplaces: Marketplace[];
  dispatch_enabled: boolean;
  interval_min: number;
  window_start: string;
  window_end: string;
  items_per_round_tg: number;
  items_per_round_wa: number;
  gap_tg_min_s: number;
  gap_tg_max_s: number;
  gap_wa_min_s: number;
  gap_wa_max_s: number;
  send_whatsapp: boolean;
}

/** Padrões (decisão do dono, 07/10/2026): 3h, 08:00–22:00, TG 10 e WA 3 por rodada, TG 60–180 s, WA 120–300 s, WA desligado. */
export function automacaoNova(kind: TipoAutomacao = 'grupo'): DadosAutomacao {
  return {
    kind,
    group_id: null,
    group_ids: [],
    mix_marketplaces: [],
    dispatch_enabled: false,
    interval_min: 180,
    window_start: '08:00',
    window_end: '22:00',
    items_per_round_tg: 10,
    items_per_round_wa: 3,
    gap_tg_min_s: 60,
    gap_tg_max_s: 180,
    gap_wa_min_s: 120,
    gap_wa_max_s: 300,
    send_whatsapp: false,
  };
}

export const LIMITES_AUTOMACAO = {
  itensTg: [0, 50],
  itensWa: [0, 20],
  gapTg: [60, 900],
  gapWa: [120, 1800],
} as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ehObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export type ResultadoValidacaoAutomacao = { ok: true; dados: DadosAutomacao } | { ok: false; erros: string[] };

/** Valida o corpo do painel (whitelist de campos). Grupos/conta são conferidos pelo worker depois. */
export function validarAutomacao(entrada: unknown): ResultadoValidacaoAutomacao {
  if (!ehObj(entrada)) return { ok: false, erros: ['Dados da automação inválidos.'] };
  const e = entrada;
  const erros: string[] = [];
  const kind = e.kind === 'mix' ? 'mix' : e.kind === 'grupo' || e.kind === undefined ? 'grupo' : null;
  if (!kind) erros.push('Tipo de automação inválido.');
  const base = automacaoNova(kind ?? 'grupo');

  const inteiro = (campo: keyof DadosAutomacao, rotulo: string, min: number, max: number): number => {
    const v = e[campo] === undefined ? base[campo] : e[campo];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
      erros.push(`${rotulo}: use um número inteiro entre ${min} e ${max}.`);
      return base[campo] as number;
    }
    return v;
  };
  const bool = (campo: keyof DadosAutomacao, rotulo: string): boolean => {
    const v = e[campo] === undefined ? base[campo] : e[campo];
    if (typeof v !== 'boolean') {
      erros.push(`${rotulo} inválido.`);
      return base[campo] as boolean;
    }
    return v;
  };

  const interval_min = e.interval_min === undefined ? base.interval_min : e.interval_min;
  if (!(INTERVALOS_RODADA_MIN as readonly unknown[]).includes(interval_min)) {
    erros.push('Intervalo entre rodadas: escolha 15, 20, 30 ou 45 min, ou 1h, 2h, 3h, 4h ou 5h (mínimo 15 min).');
  }
  const hora = (campo: 'window_start' | 'window_end', rotulo: string) => {
    const v = e[campo] === undefined ? base[campo] : e[campo];
    try {
      if (typeof v !== 'string') throw new Error();
      const m = minutosDe(v);
      return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    } catch {
      erros.push(`${rotulo}: use o formato HH:MM.`);
      return base[campo];
    }
  };
  const window_start = hora('window_start', 'Início da janela');
  const window_end = hora('window_end', 'Fim da janela');

  const items_per_round_tg = inteiro('items_per_round_tg', 'Itens por rodada no Telegram', ...LIMITES_AUTOMACAO.itensTg);
  const items_per_round_wa = inteiro('items_per_round_wa', 'Itens por rodada no WhatsApp', ...LIMITES_AUTOMACAO.itensWa);
  const gap_tg_min_s = inteiro('gap_tg_min_s', 'Intervalo mínimo entre posts no Telegram (s)', ...LIMITES_AUTOMACAO.gapTg);
  const gap_tg_max_s = inteiro('gap_tg_max_s', 'Intervalo máximo entre posts no Telegram (s)', ...LIMITES_AUTOMACAO.gapTg);
  const gap_wa_min_s = inteiro('gap_wa_min_s', 'Intervalo mínimo entre posts no WhatsApp (s)', ...LIMITES_AUTOMACAO.gapWa);
  const gap_wa_max_s = inteiro('gap_wa_max_s', 'Intervalo máximo entre posts no WhatsApp (s)', ...LIMITES_AUTOMACAO.gapWa);
  if (gap_tg_max_s < gap_tg_min_s) erros.push('Telegram: o intervalo máximo entre posts não pode ser menor que o mínimo.');
  if (gap_wa_max_s < gap_wa_min_s) erros.push('WhatsApp: o intervalo máximo entre posts não pode ser menor que o mínimo.');
  const send_whatsapp = bool('send_whatsapp', '"Enviar no WhatsApp"');
  const dispatch_enabled = bool('dispatch_enabled', 'Ativo');
  if (items_per_round_tg === 0 && (items_per_round_wa === 0 || !send_whatsapp)) erros.push('A rodada precisa enviar pelo menos 1 item em algum canal.');

  let group_id: string | null = null;
  let group_ids: string[] = [];
  let mix_marketplaces: Marketplace[] = [];
  if (kind === 'grupo') {
    if (typeof e.group_id !== 'string' || !UUID.test(e.group_id)) erros.push('Escolha o grupo de disparo.');
    else group_id = e.group_id;
  } else if (kind === 'mix') {
    const ids = Array.isArray(e.group_ids) ? [...new Set(e.group_ids)] : [];
    if (!ids.length || ids.some((g) => typeof g !== 'string' || !UUID.test(g))) erros.push('Escolha pelo menos um grupo de destino para o Mix.');
    else group_ids = ids as string[];
    const lojas = Array.isArray(e.mix_marketplaces) ? [...new Set(e.mix_marketplaces)] : [];
    if (lojas.some((m) => typeof m !== 'string' || !(MARKETPLACE_IDS as readonly string[]).includes(m))) erros.push('Loja do Mix desconhecida.');
    else mix_marketplaces = lojas as Marketplace[];
  }

  if (erros.length) return { ok: false, erros };
  return {
    ok: true,
    dados: {
      kind: kind!,
      group_id,
      group_ids,
      mix_marketplaces,
      dispatch_enabled,
      interval_min: interval_min as number,
      window_start,
      window_end,
      items_per_round_tg,
      items_per_round_wa,
      gap_tg_min_s,
      gap_tg_max_s,
      gap_wa_min_s,
      gap_wa_max_s,
      send_whatsapp,
    },
  };
}

export interface DadosConfigTetos {
  cap_hour_tg: number;
  cap_hour_wa: number;
  cap_day_tg: number;
  cap_day_wa: number;
  cap_hour_wa_instance: number;
}

export const CONFIG_TETOS_PADRAO: DadosConfigTetos = {
  cap_hour_tg: TETOS_PADRAO.porHora.telegram,
  cap_hour_wa: TETOS_PADRAO.porHora.whatsapp,
  cap_day_tg: TETOS_PADRAO.porDia.telegram,
  cap_day_wa: TETOS_PADRAO.porDia.whatsapp,
  cap_hour_wa_instance: TETOS_PADRAO.instanciaWaHora,
};

const FAIXAS_TETOS: Record<keyof DadosConfigTetos, [number, number, string]> = {
  cap_hour_tg: [1, 60, 'Telegram por hora (por destino)'],
  cap_hour_wa: [1, 30, 'WhatsApp por hora (por destino)'],
  cap_day_tg: [1, 500, 'Telegram por dia (por destino)'],
  cap_day_wa: [1, 200, 'WhatsApp por dia (por destino)'],
  cap_hour_wa_instance: [1, 120, 'WhatsApp por hora (instância, todos os grupos)'],
};

export function validarTetos(entrada: unknown): { ok: true; dados: DadosConfigTetos } | { ok: false; erros: string[] } {
  if (!ehObj(entrada)) return { ok: false, erros: ['Tetos inválidos.'] };
  const erros: string[] = [];
  const dados = { ...CONFIG_TETOS_PADRAO };
  for (const [campo, [min, max, rotulo]] of Object.entries(FAIXAS_TETOS) as [keyof DadosConfigTetos, [number, number, string]][]) {
    const v = entrada[campo] === undefined ? dados[campo] : entrada[campo];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) erros.push(`${rotulo}: use um número inteiro entre ${min} e ${max}.`);
    else dados[campo] = v;
  }
  return erros.length ? { ok: false, erros } : { ok: true, dados };
}

export const tetosDeConfig = (c: DadosConfigTetos): ConfigTetos => ({
  porHora: { telegram: c.cap_hour_tg, whatsapp: c.cap_hour_wa },
  porDia: { telegram: c.cap_day_tg, whatsapp: c.cap_day_wa },
  instanciaWaHora: c.cap_hour_wa_instance,
});

// ===== Mix: re-sorteio quando a loja da vez não rende =====

/**
 * Ordem em que o Mix tenta as lojas numa rodada. A primeira é a sorteada (nunca a da rodada anterior, havendo outra);
 * se ela não render, as demais vêm sorteadas e a da rodada anterior fica por último. Sem repetir loja.
 */
export function ordemLojasMix<T extends string>(opcoes: readonly T[], anterior: T | undefined, aleatorio: () => number): T[] {
  const lojas = [...new Set(opcoes)];
  if (lojas.length <= 1) return lojas;
  const pool = anterior && lojas.includes(anterior) ? lojas.filter((m) => m !== anterior) : lojas;
  const primeira = pool[Math.min(pool.length - 1, Math.floor(aleatorio() * pool.length))]!;
  const resto = lojas.filter((m) => m !== primeira && m !== anterior);
  for (let i = resto.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(aleatorio() * (i + 1)));
    [resto[i], resto[j]] = [resto[j]!, resto[i]!];
  }
  const ultima = anterior && anterior !== primeira && lojas.includes(anterior) ? [anterior] : [];
  return [primeira, ...resto, ...ultima];
}

/** A loja "rendeu" quando a rodada mandou ao menos um post a mais depois dela. Fila cheia sem envio não conta: o que importa é sair. */
export function lojaRendeu(enviadosAntes: number, enviadosDepois: number): boolean {
  return enviadosDepois > enviadosAntes;
}

/** O que descartou entre dois retratos da rodada (para explicar só a loja que acabou de rodar). */
export function diferencaDescartes(antes: readonly ContagemDescarte[], depois: readonly ContagemDescarte[]): ContagemDescarte[] {
  const base = new Map(antes.map((c) => [c.chave, c.total] as const));
  return depois
    .map((c) => ({ ...c, total: c.total - (base.get(c.chave) ?? 0) }))
    .filter((c) => c.total > 0)
    .sort((a, b) => b.total - a.total);
}

export interface RetratoLojaMix {
  loja: string;
  buscados: number;
  enfileirados: number;
  descartes: readonly ContagemDescarte[];
  /** Próxima loja a tentar; ausente quando era a última. */
  proxima?: string;
}

/** Nota da rodada quando a loja do Mix não mandou nada: diz o que aconteceu e o que foi feito em seguida. */
export function notaLojaSemEnvio(r: RetratoLojaMix): string {
  const principais = r.descartes.slice(0, 3).map((c) => `${c.rotulo} ${c.total}`);
  let oQue: string;
  if (r.buscados === 0) oQue = 'não trouxe nenhum produto';
  else {
    const entrou = r.enfileirados === 1 ? '1 entrou na fila' : `${r.enfileirados} entraram na fila`;
    oQue = `trouxe ${r.buscados} produto${r.buscados === 1 ? '' : 's'}, ${entrou}${principais.length ? `; o resto caiu em: ${principais.join(', ')}` : ''}`;
  }
  const depois = r.proxima ? ` Tentei ${r.proxima} em seguida.` : '';
  return `Mix: ${r.loja} ${oQue}, e nenhum post saiu por ela.${depois}`;
}

/** Fecho do Mix quando nenhuma loja mandou nada: a fila (que cada tentativa já consulta) também não tinha item pronto. */
export function notaMixSemOferta(lojasTentadas: number): string {
  const tentou = lojasTentadas === 1 ? 'A loja do Mix não rendeu' : `Nenhuma das ${lojasTentadas} lojas do Mix rendeu`;
  return `${tentou} e a fila não tinha item pronto: nada saiu nesta rodada.`;
}

// ===== Mercado Livre: por que nenhum ML saiu na rodada (02/11) =====

export interface FilaMl {
  /** Prontos para sair (não precisam de aprovação, ou já aprovados) que ficaram para depois (rateio, tetos). */
  prontos: number;
  /** Catálogo pendente: só sai aprovado na Fila, em qualquer modo (7A.6). */
  catalogoPendente: number;
  /** Anúncio comum pendente num grupo que exige aprovação (semi-automático do ML ou "exigir aprovação"). */
  aguardandoAprovacao: number;
}

/** Classifica o ML pendente/aprovado da fila do grupo (mesma regra da reserva: `soSaiAprovado`). */
export function contarFilaMl(
  itens: readonly { status: string; ml_catalog?: boolean | null }[],
  grupo: { require_approval?: boolean | null; ml_require_approval?: boolean | null },
): FilaMl {
  const f: FilaMl = { prontos: 0, catalogoPendente: 0, aguardandoAprovacao: 0 };
  for (const i of itens) {
    if (i.status === 'aprovado' || !soSaiAprovado(grupo, { marketplace: 'mercadolivre', ml_catalog: i.ml_catalog })) f.prontos++;
    else if (i.status !== 'pendente') continue;
    else if (i.ml_catalog === true) f.catalogoPendente++;
    else f.aguardandoAprovacao++;
  }
  return f;
}

export interface SituacaoMlRodada {
  /** Posts do ML que saíram nesta rodada (itens). Com ao menos 1, não há nota. */
  enviados: number;
  /** Só quando esta rodada coletou o ML. */
  coleta?: { vieram: number; entraram: number; descartes: readonly ContagemDescarte[] };
  /** Fila do grupo SEM os itens coletados agora (a coleta não envia na mesma rodada). */
  fila: FilaMl;
  semCategoria: boolean;
}

/**
 * Notas da rodada quando o grupo tem ML e nenhum ML saiu. Antes a rodada que coletava terminava com `notes = []` e a tela
 * não dizia que a fila só tinha catálogo (02/11 08h: 13 na fila, todos catálogo, 0 enviados, nenhuma nota).
 */
export function notasMl(s: SituacaoMlRodada): string[] {
  if (s.enviados > 0) return [];
  const notas: string[] = [];
  const c = s.coleta;
  if (c) {
    if (c.entraram > 0) {
      notas.push(`Mercado Livre: ${c.entraram === 1 ? '1 entrou' : `${c.entraram} entraram`} na fila nesta coleta. A coleta não envia: ${c.entraram === 1 ? 'ele sai' : 'eles saem'} a partir da próxima rodada.`);
    } else if (c.vieram > 0) {
      const principais = [...c.descartes].filter((d) => d.total > 0).sort((a, b) => b.total - a.total).slice(0, 3);
      const lista = principais.map((d) => `${d.rotulo}: ${d.total}`).join('; ');
      let n = `Mercado Livre: a coleta trouxe ${c.vieram} e nenhum entrou${lista ? ` (${lista})` : ''}.`;
      if (s.semCategoria && principais[0]?.chave === 'repetido') {
        n += ' Sem categoria no grupo, o Mercado Livre devolve sempre os mesmos mais vendidos: escolha categorias em Grupos → Editar.';
      }
      notas.push(n);
    } else notas.push('Mercado Livre: a coleta não trouxe nenhum produto.');
  }
  const f = s.fila;
  if (f.prontos > 0) notas.push(`Mercado Livre: ${f.prontos === 1 ? '1 pronto ficou' : `${f.prontos} prontos ficaram`} na fila para as próximas rodadas (rateio até a próxima coleta ou tetos).`);
  if (f.catalogoPendente > 0) {
    const todos = f.prontos === 0 && f.aguardandoAprovacao === 0;
    notas.push(
      `Mercado Livre: ${f.catalogoPendente} na fila ${todos ? (f.catalogoPendente === 1 ? 'e é de catálogo' : 'e todos são de catálogo') : (f.catalogoPendente === 1 ? 'é de catálogo' : 'são de catálogo')}: catálogo só sai aprovado na Fila (confira o preço em "Abrir anúncio").`,
    );
  }
  if (f.aguardandoAprovacao > 0) notas.push(`Mercado Livre: ${f.aguardandoAprovacao} aguardando aprovação na Fila (grupo no semi-automático).`);
  if (f.prontos + f.catalogoPendente + f.aguardandoAprovacao === 0 && !(c && c.entraram > 0)) notas.push('Mercado Livre: nenhum item na fila para enviar.');
  return notas;
}

// ===== Tela Automações: "por que não saiu nada" =====

export interface RodadaParaExplicar {
  status: string;
  fetched: number;
  queued: number;
  sent_tg: number;
  sent_wa: number;
  discards: readonly ContagemDescarte[];
  notes: readonly string[];
  reason?: string | null;
}

export interface ExplicacaoRodada {
  /** true quando a rodada terminou normalmente e nenhum post saiu: a tela destaca o porquê. */
  nadaSaiu: boolean;
  titulo: string;
  /** Números da rodada numa linha: o que veio, o que entrou na fila e o que saiu. */
  resumo: string;
  /** Descartes do maior para o menor, já em texto. */
  descartes: string[];
  /** Notas da rodada, todas (a tela não corta). */
  notas: string[];
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Monta o que a tela mostra sobre a última rodada, sempre com os números, e destaca o porquê quando nada saiu. */
export function explicarRodada(r: RodadaParaExplicar): ExplicacaoRodada {
  const enviados = r.sent_tg + r.sent_wa;
  const terminouBem = r.status === 'concluida' || r.status === 'fim_da_janela';
  const nadaSaiu = enviados === 0 && terminouBem;
  const resumo = `Veio ${plural(r.fetched, 'produto', 'produtos')} · ${plural(r.queued, 'entrou', 'entraram')} na fila · ${plural(enviados, 'post saiu', 'posts saíram')}`;
  const descartes = [...r.discards].filter((d) => d.total > 0).sort((a, b) => b.total - a.total).map((d) => `${d.rotulo}: ${d.total}`);
  const notas = [...r.notes];
  if (r.reason && !notas.includes(r.reason)) notas.unshift(r.reason);
  return { nadaSaiu, titulo: nadaSaiu ? 'Nada saiu nesta rodada. Por quê:' : 'Detalhes da última rodada', resumo, descartes, notas };
}
