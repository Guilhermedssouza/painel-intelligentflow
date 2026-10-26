// Monitoramento de membros (docs/01-ESPECIFICACAO-TELAS.md §16): entradas e saídas dos grupos de WhatsApp, vindas do
// evento `group-participants.update` da Evolution 2.3.7 (Baileys 7.0.0-rc.9). Regras puras: interpretar o evento e
// calcular o resumo (entradas, saídas, evasão, retenção D7/D30, série diária).
//
// Formato do evento (lido no código-fonte das duas tags, 26/10/2026; CONFERIR AO VIVO):
//   data = { id: "<grupo>@g.us", author: "<jid>", authorPn?: "<jid>", action: add|remove|promote|demote|modify,
//            participants: (string | { id, lid?, phoneNumber?, admin? })[],
//            participantsData?: { jid, phoneNumber, name?, imgUrl? }[] }   ← acrescentado pela Evolution
// - No Baileys 7 `participants` traz OBJETOS; em versões antigas, strings (jid). Aceitamos os dois.
// - O id pode ser LID (`123@lid`, identificador interno do WhatsApp) em vez do número: usamos o número quando ele vem
//   (`phoneNumber`), senão o LID. A mesma pessoa pode aparecer com identidades diferentes em eventos diferentes: a
//   retenção por pessoa é aproximada (a tela avisa).
// - Sair (GROUP_PARTICIPANT_LEAVE) e ser removido (GROUP_PARTICIPANT_REMOVE) chegam os dois como `remove`: quando o
//   autor é o próprio participante, é saída; senão, remoção por um admin.

export type AcaoMembro = 'entrou' | 'saiu' | 'removido' | 'promovido' | 'rebaixado';

export interface EventoParticipantes {
  grupoJid: string;
  acao: AcaoMembro;
  /** Identidades normalizadas, sem repetição: só dígitos (número) ou `lid:<dígitos>`. */
  participantes: string[];
}

/** Teto de participantes lidos por evento (um evento normal traz 1). */
export const MAX_PARTICIPANTES_EVENTO = 1000;
/** Períodos da tela, em dias. */
export const PERIODOS_MONITORAMENTO = [7, 30] as const;

const JID_GRUPO = /^\d{5,30}(?:-\d{5,15})?@g\.us$/;

/** "5511999999999@s.whatsapp.net" / "5511…:12@s.whatsapp.net" / "5511…" → "5511…"; "123@lid" → "lid:123". Senão null. */
function normalizar(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!t) return null;
  const [usuarioDisp, dominio = ''] = t.split('@');
  const usuario = (usuarioDisp ?? '').split(':')[0] ?? '';
  if (!/^\d{5,20}$/.test(usuario)) return null;
  if (dominio === 'lid') return `lid:${usuario}`;
  if (dominio === '' || dominio === 's.whatsapp.net' || dominio === 'c.us') return usuario;
  return null;
}

const ehNumero = (id: string | null): id is string => !!id && !id.startsWith('lid:');

/**
 * Identidade de UM participante do evento: o número quando aparece (em `phoneNumber` do objeto, no `participantsData`
 * da mesma posição ou no próprio id), senão o LID. Tudo o que não tem formato de jid/número é ignorado.
 */
export function identidadeMembro(participante: unknown, dadoResolvido?: unknown): string | null {
  const candidatos: string[] = [];
  if (typeof participante === 'string') candidatos.push(participante);
  else if (participante && typeof participante === 'object') {
    const p = participante as { id?: unknown; lid?: unknown; phoneNumber?: unknown };
    for (const v of [p.phoneNumber, p.id, p.lid]) if (typeof v === 'string') candidatos.push(v);
  }
  if (dadoResolvido && typeof dadoResolvido === 'object') {
    const d = dadoResolvido as { phoneNumber?: unknown; jid?: unknown };
    if (typeof d.phoneNumber === 'string') candidatos.push(d.phoneNumber);
  }
  const ids = candidatos.map(normalizar).filter((x): x is string => !!x);
  return ids.find(ehNumero) ?? ids[0] ?? null;
}

/** Todas as identidades conhecidas de um participante (número e LID), para comparar com o autor. */
function todasIdentidades(participante: unknown, dadoResolvido?: unknown): string[] {
  const vals: unknown[] = [];
  if (typeof participante === 'string') vals.push(participante);
  else if (participante && typeof participante === 'object') {
    const p = participante as { id?: unknown; lid?: unknown; phoneNumber?: unknown };
    vals.push(p.phoneNumber, p.id, p.lid);
  }
  if (dadoResolvido && typeof dadoResolvido === 'object') vals.push((dadoResolvido as { phoneNumber?: unknown }).phoneNumber);
  return vals.map(normalizar).filter((x): x is string => !!x);
}

/** `data` do evento `group-participants.update` → evento normalizado, ou null (formato inesperado / ação ignorada). */
export function interpretarParticipantes(data: unknown): EventoParticipantes | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as { id?: unknown; action?: unknown; participants?: unknown; participantsData?: unknown; author?: unknown; authorPn?: unknown };
  if (typeof d.id !== 'string' || !JID_GRUPO.test(d.id)) return null;
  if (!Array.isArray(d.participants) || d.participants.length === 0) return null;
  const resolvidos = Array.isArray(d.participantsData) ? d.participantsData : [];
  const lista = d.participants.slice(0, MAX_PARTICIPANTES_EVENTO);

  let acao: AcaoMembro;
  if (d.action === 'add') acao = 'entrou';
  else if (d.action === 'promote') acao = 'promovido';
  else if (d.action === 'demote') acao = 'rebaixado';
  else if (d.action === 'remove') {
    const autores = new Set([normalizar(d.author), normalizar(d.authorPn)].filter((x): x is string => !!x));
    // Sem autor (formato antigo) não dá para saber quem removeu: conta como saída.
    const proprio = autores.size === 0 || lista.some((p, i) => todasIdentidades(p, resolvidos[i]).some((id) => autores.has(id)));
    acao = proprio ? 'saiu' : 'removido';
  } else return null; // 'modify' (troca de número) e o resto: não conta

  const participantes = [...new Set(lista.map((p, i) => identidadeMembro(p, resolvidos[i])).filter((x): x is string => !!x))];
  if (!participantes.length) return null;
  return { grupoJid: d.id, acao, participantes };
}

// ---------------------------------------------------------------- resumo

const MS_DIA = 86_400_000;
const FUSO_BRT_MS = -3 * 3_600_000;
const diaBrtDe = (ms: number) => new Date(ms + FUSO_BRT_MS).toISOString().slice(0, 10);

export interface EventoMembro {
  action: AcaoMembro;
  participant_hash: string | null;
  at: string;
}

export interface FotoParticipantes {
  /** AAAA-MM-DD (dia de Brasília) */
  day: string;
  participants: number | null;
}

export interface PontoMonitoramento {
  dia: string;
  rotulo: string;
  entradas: number;
  saidas: number;
  /** Participantes no fim do dia (última foto do dia ou a anterior); null antes da primeira foto. */
  participantes: number | null;
}

export interface Retencao {
  /** 0 a 1 */
  taxa: number;
  /** Quantas entradas formam a base (já com pelo menos N dias) */
  base: number;
}

export interface ResumoMonitoramento {
  dias: number;
  serie: PontoMonitoramento[];
  entradas: number;
  saidas: number;
  /** entradas − saídas no período */
  saldo: number;
  participantes: number | null;
  /** saídas ÷ participantes no início do período (atual − entradas + saídas); null sem contagem atual. 0 a 1. */
  evasao: number | null;
  retencaoD7: Retencao | null;
  retencaoD30: Retencao | null;
}

const ehSaida = (a: AcaoMembro) => a === 'saiu' || a === 'removido';

/**
 * Retenção Dn: das entradas com pelo menos `n` dias e no máximo `n + janela` dias, quantas pessoas NÃO saíram nos `n`
 * dias seguintes à entrada. Entradas sem identidade ficam fora. Sem base → null.
 */
export function retencao(eventos: readonly EventoMembro[], agoraMs: number, n: number, janelaDias = 30): Retencao | null {
  const saidas = new Map<string, number[]>();
  for (const e of eventos) {
    if (!ehSaida(e.action) || !e.participant_hash) continue;
    const ms = Date.parse(e.at);
    if (!Number.isFinite(ms)) continue;
    const l = saidas.get(e.participant_hash) ?? [];
    l.push(ms);
    saidas.set(e.participant_hash, l);
  }
  let base = 0;
  let ficaram = 0;
  for (const e of eventos) {
    if (e.action !== 'entrou' || !e.participant_hash) continue;
    const ms = Date.parse(e.at);
    if (!Number.isFinite(ms)) continue;
    const idade = agoraMs - ms;
    if (idade < n * MS_DIA || idade > (n + janelaDias) * MS_DIA) continue;
    base++;
    const saiu = (saidas.get(e.participant_hash) ?? []).some((s) => s > ms && s <= ms + n * MS_DIA);
    if (!saiu) ficaram++;
  }
  return base ? { taxa: ficaram / base, base } : null;
}

/**
 * Resumo de UM grupo para o período (`dias` terminando hoje, em Brasília). `eventos` deve cobrir pelo menos
 * `max(dias, 60)` dias para a retenção D30. `participantesAtual` = contagem mais recente (destinations.participants).
 */
export function resumoMonitoramento(d: {
  eventos: readonly EventoMembro[];
  fotos: readonly FotoParticipantes[];
  participantesAtual: number | null;
  agoraMs: number;
  dias: number;
}): ResumoMonitoramento {
  const dias = Math.max(1, Math.min(90, Math.floor(d.dias)));
  const serie: PontoMonitoramento[] = [];
  for (let i = dias - 1; i >= 0; i--) {
    const dia = diaBrtDe(d.agoraMs - i * MS_DIA);
    serie.push({ dia, rotulo: `${dia.slice(8, 10)}/${dia.slice(5, 7)}`, entradas: 0, saidas: 0, participantes: null });
  }
  const porDia = new Map(serie.map((p) => [p.dia, p]));
  for (const e of d.eventos) {
    const ms = Date.parse(e.at);
    if (!Number.isFinite(ms) || ms > d.agoraMs) continue;
    const p = porDia.get(diaBrtDe(ms));
    if (!p) continue;
    if (e.action === 'entrou') p.entradas++;
    else if (ehSaida(e.action)) p.saidas++;
  }

  // Participantes: foto do dia; dia sem foto repete o último valor conhecido (inclusive de antes do período).
  const fotos = [...d.fotos].filter((f) => typeof f.participants === 'number' && /^\d{4}-\d{2}-\d{2}$/.test(f.day)).sort((a, b) => a.day.localeCompare(b.day));
  let ultimo: number | null = null;
  let k = 0;
  for (const p of serie) {
    while (k < fotos.length && fotos[k]!.day <= p.dia) ultimo = fotos[k++]!.participants;
    p.participantes = ultimo;
  }
  const hoje = serie[serie.length - 1]!;
  if (d.participantesAtual !== null && d.participantesAtual >= 0) hoje.participantes = d.participantesAtual;

  const entradas = serie.reduce((s, p) => s + p.entradas, 0);
  const saidas = serie.reduce((s, p) => s + p.saidas, 0);
  const atual = hoje.participantes;
  const inicio = atual === null ? null : atual - entradas + saidas;
  const evasao = inicio !== null && inicio > 0 ? Math.min(1, saidas / inicio) : null;

  return {
    dias,
    serie,
    entradas,
    saidas,
    saldo: entradas - saidas,
    participantes: atual,
    evasao,
    retencaoD7: retencao(d.eventos, d.agoraMs, 7),
    retencaoD30: retencao(d.eventos, d.agoraMs, 30),
  };
}
