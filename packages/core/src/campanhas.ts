// Campanhas sem Meta: vínculo declarado entre um link inteligente, grupos de WhatsApp e um período, com gasto digitado
// à mão. Tudo aqui é puro. Dinheiro é SEMPRE inteiro em centavos; dia é SEMPRE o de Brasília (UTC−3 fixo).
//
// O "custo por entrada" é ESTIMATIVA: gasto ÷ entradas do grupo no período. A entrada no grupo de WhatsApp não carrega
// a origem, então quem entrou por indicação, por outro link ou por outra campanha conta igual.

export const AVISO_ESTIMATIVA_CAMPANHA =
  'O custo por entrada é uma estimativa: o gasto dividido por todas as entradas do grupo no período. O WhatsApp não informa por onde a pessoa chegou, então quem entrou por indicação, por outro link ou por outra campanha também é contado.';

export const MAX_DIAS_CAMPANHA = 366;
export const MAX_GRUPOS_CAMPANHA = 20;
export const MAX_NOME_CAMPANHA = 80;
export const MAX_CAMPANHAS_POR_CONTA = 100;
export const MAX_LANCAMENTOS_POR_CAMPANHA = 400;
/** Teto de um lançamento: R$ 100.000,00. Protege de dedo errado e cabe com folga em `integer`. */
export const MAX_CENTAVOS_LANCAMENTO = 10_000_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const MS_DIA = 86_400_000;
const BRT_MS = 3 * 3_600_000;

type Ok<T> = { ok: true; dados: T };
type Erro = { ok: false; erro: string };

/** 'AAAA-MM-DD' de uma data que existe (30/02 não). */
export function ehDia(v: unknown): v is string {
  if (typeof v !== 'string' || !DIA.test(v)) return false;
  const ms = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === v;
}

/** Dia de Brasília de um instante. */
export function diaBrasiliaDe(ms: number): string {
  return new Date(ms - BRT_MS).toISOString().slice(0, 10);
}

/** Instante (ms) das 00:00 de Brasília do dia. */
export function inicioDoDiaBrasiliaMs(dia: string): number {
  return Date.parse(`${dia}T00:00:00Z`) + BRT_MS;
}

export const somarDias = (dia: string, n: number): string => new Date(Date.parse(`${dia}T00:00:00Z`) + n * MS_DIA).toISOString().slice(0, 10);
export const diasEntre = (de: string, ate: string): number => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / MS_DIA);

// ---------------------------------------------------------------- dinheiro

/**
 * Texto digitado → centavos, sem passar por float. Vírgula é decimal; ponto seguido de 3 dígitos é milhar
 * ("1.234,56"); ponto seguido de 1 ou 2 dígitos no fim, sem vírgula, é decimal ("12.5"). `null` = não entendi.
 */
export function centavosDeTexto(texto: unknown): number | null {
  if (typeof texto !== 'string') return null;
  const t = texto.trim().replace(/^R\$\s*/i, '');
  let inteiro: string;
  let fracao: string;
  let m: RegExpExecArray | null;
  if ((m = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(t))) {
    inteiro = m[1]!.replace(/\./g, '');
    fracao = m[2] ?? '';
  } else if ((m = /^(\d+)\.(\d{1,2})$/.exec(t))) {
    inteiro = m[1]!;
    fracao = m[2]!;
  } else return null;
  if (inteiro.length > 9) return null;
  const centavos = Number.parseInt(inteiro, 10) * 100 + Number.parseInt(fracao.padEnd(2, '0') || '0', 10);
  return centavos > 0 ? centavos : null;
}

/** Centavos → "R$ 1.234,56", por aritmética inteira. */
export function formatarCentavos(centavos: number): string {
  const c = Math.trunc(Math.abs(centavos));
  const reais = String(Math.trunc(c / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${centavos < 0 ? '-' : ''}R$ ${reais},${String(c % 100).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- validação

export interface DadosCampanha {
  name: string;
  smart_link_id: string;
  destination_ids: string[];
  starts_on: string;
  ends_on: string;
}

export function validarCampanha(corpo: unknown): Ok<DadosCampanha> | Erro {
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) return { ok: false, erro: 'Dados da campanha inválidos.' };
  const b = corpo as Record<string, unknown>;
  const nome = typeof b.name === 'string' ? b.name.trim() : '';
  if (!nome) return { ok: false, erro: 'Dê um nome para a campanha.' };
  if (nome.length > MAX_NOME_CAMPANHA) return { ok: false, erro: `O nome pode ter até ${MAX_NOME_CAMPANHA} caracteres.` };
  if (!ehDia(b.starts_on) || !ehDia(b.ends_on)) return { ok: false, erro: 'Informe o primeiro e o último dia da campanha.' };
  if (b.ends_on < b.starts_on) return { ok: false, erro: 'O último dia não pode ser antes do primeiro.' };
  if (diasEntre(b.starts_on, b.ends_on) + 1 > MAX_DIAS_CAMPANHA) return { ok: false, erro: `A campanha pode ter até ${MAX_DIAS_CAMPANHA} dias.` };
  if (typeof b.smart_link_id !== 'string' || !UUID.test(b.smart_link_id)) return { ok: false, erro: 'Escolha o link inteligente da campanha.' };
  const grupos = b.destination_ids;
  if (!Array.isArray(grupos) || grupos.length === 0) return { ok: false, erro: 'Escolha pelo menos um grupo de WhatsApp.' };
  if (grupos.length > MAX_GRUPOS_CAMPANHA) return { ok: false, erro: `Uma campanha pode ter até ${MAX_GRUPOS_CAMPANHA} grupos.` };
  if (!grupos.every((g): g is string => typeof g === 'string' && UUID.test(g))) return { ok: false, erro: 'Grupo inválido.' };
  if (new Set(grupos.map((g) => g.toLowerCase())).size !== grupos.length) return { ok: false, erro: 'O mesmo grupo foi escolhido duas vezes.' };
  return { ok: true, dados: { name: nome, smart_link_id: b.smart_link_id, destination_ids: grupos, starts_on: b.starts_on, ends_on: b.ends_on } };
}

export interface DadosGasto {
  /** null = vale para o período todo. */
  day: string | null;
  amount_cents: number;
}

const brDia = (dia: string): string => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;

/** Lançamento de gasto. `amount_cents` tem de chegar como número inteiro (o painel converte com `centavosDeTexto`). */
export function validarGasto(corpo: unknown, campanha: { starts_on: string; ends_on: string }, agoraMs: number): Ok<DadosGasto> | Erro {
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) return { ok: false, erro: 'Dados do gasto inválidos.' };
  const b = corpo as Record<string, unknown>;
  const v = b.amount_cents;
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v <= 0) return { ok: false, erro: 'Informe o valor gasto (maior que zero).' };
  if (v > MAX_CENTAVOS_LANCAMENTO) return { ok: false, erro: `Um lançamento pode ter até ${formatarCentavos(MAX_CENTAVOS_LANCAMENTO)}.` };
  const d = b.day;
  if (d === undefined || d === null || d === '') return { ok: true, dados: { day: null, amount_cents: v } };
  if (!ehDia(d)) return { ok: false, erro: 'Dia inválido.' };
  if (d < campanha.starts_on || d > campanha.ends_on) return { ok: false, erro: `O dia tem de estar dentro da campanha (${brDia(campanha.starts_on)} a ${brDia(campanha.ends_on)}).` };
  if (d > diaBrasiliaDe(agoraMs)) return { ok: false, erro: 'Esse dia ainda não chegou.' };
  return { ok: true, dados: { day: d, amount_cents: v } };
}

/** Primeiro lançamento datado que ficaria fora do período novo (para recusar a mudança de período). */
export function gastoForaDoPeriodo(gastos: readonly { day: string | null }[], p: { starts_on: string; ends_on: string }): string | null {
  return gastos.map((g) => g.day).filter((d): d is string => !!d && (d < p.starts_on || d > p.ends_on)).sort()[0] ?? null;
}

// ---------------------------------------------------------------- janela e resumo

export interface JanelaCampanha {
  /** ISO das 00:00 de Brasília do primeiro dia (inclusive). */
  deIso: string;
  /** ISO das 00:00 de Brasília do dia seguinte ao último (EXCLUSIVE). */
  ateIso: string;
  /** Dias já começados (até hoje em Brasília), em ordem. Vazio se a campanha ainda não começou. */
  dias: string[];
}

export function janelaCampanha(c: { starts_on: string; ends_on: string }, agoraMs: number): JanelaCampanha {
  const hoje = diaBrasiliaDe(agoraMs);
  const ultimo = c.ends_on < hoje ? c.ends_on : hoje;
  const dias: string[] = [];
  for (let d = c.starts_on; d <= ultimo && dias.length < MAX_DIAS_CAMPANHA; d = somarDias(d, 1)) dias.push(d);
  return {
    deIso: new Date(inicioDoDiaBrasiliaMs(c.starts_on)).toISOString(),
    ateIso: new Date(inicioDoDiaBrasiliaMs(somarDias(c.ends_on, 1))).toISOString(),
    dias,
  };
}

export type MotivoSemCusto = 'sem_entradas' | 'sem_gasto';

/** gasto ÷ entradas, arredondado ao centavo. Sem entradas ou sem gasto não existe custo (nunca 0, Infinity ou NaN). */
export function custoPorEntrada(gastoCentavos: number, entradas: number): { centavos: number; motivo: null } | { centavos: null; motivo: MotivoSemCusto } {
  if (!(entradas > 0)) return { centavos: null, motivo: 'sem_entradas' };
  if (!(gastoCentavos > 0)) return { centavos: null, motivo: 'sem_gasto' };
  return { centavos: Math.round(gastoCentavos / entradas), motivo: null };
}

export function somarGasto(gastos: readonly { amount_cents: number }[]): number {
  let total = 0;
  for (const g of gastos) {
    if (!Number.isSafeInteger(g.amount_cents) || g.amount_cents <= 0) throw new Error('gasto de campanha que não é inteiro positivo em centavos');
    total += g.amount_cents;
  }
  return total;
}

export interface PontoCampanha {
  dia: string;
  visitas: number;
  botao: number;
  entradas: number;
  /** null quando existe lançamento sem dia (não dá para repartir sem inventar). */
  gasto_centavos: number | null;
  custo_por_entrada_centavos: number | null;
}

export interface ResumoCampanha {
  gasto_centavos: number;
  /** null = o link vinculado foi excluído. */
  visitas: number | null;
  botao: number | null;
  entradas: number;
  custo_por_entrada_centavos: number | null;
  motivo_sem_custo: MotivoSemCusto | null;
  /** true quando todo lançamento tem dia: a série traz gasto e custo por dia. */
  custo_diario: boolean;
  serie: PontoCampanha[];
}

/**
 * Resumo da campanha. `visitasEm`/`botaoEm`/`entradasEm` são instantes (ISO); o que cair fora da janela é ignorado
 * aqui também (o worker já filtra na consulta; a conta não depende disso). `visitasEm = null` = link excluído.
 */
export function resumoCampanha(d: {
  campanha: { starts_on: string; ends_on: string };
  gastos: readonly DadosGasto[];
  visitasEm: readonly string[] | null;
  botaoEm: readonly string[] | null;
  entradasEm: readonly string[];
  agoraMs: number;
}): ResumoCampanha {
  const j = janelaCampanha(d.campanha, d.agoraMs);
  const de = Date.parse(j.deIso);
  const ate = Date.parse(j.ateIso);
  const porDia = (instantes: readonly string[]): Map<string, number> => {
    const m = new Map<string, number>();
    for (const iso of instantes) {
      const ms = Date.parse(iso);
      if (!(ms >= de && ms < ate)) continue;
      const dia = diaBrasiliaDe(ms);
      m.set(dia, (m.get(dia) ?? 0) + 1);
    }
    return m;
  };
  const total = (m: Map<string, number>): number => [...m.values()].reduce((a, b) => a + b, 0);
  const visitas = d.visitasEm ? porDia(d.visitasEm) : null;
  const botao = d.botaoEm ? porDia(d.botaoEm) : null;
  const entradas = porDia(d.entradasEm);
  const gasto = somarGasto(d.gastos);
  const custoDiario = d.gastos.length > 0 && d.gastos.every((g) => g.day !== null);
  const gastoDia = new Map<string, number>();
  if (custoDiario) for (const g of d.gastos) gastoDia.set(g.day!, (gastoDia.get(g.day!) ?? 0) + g.amount_cents);
  const custo = custoPorEntrada(gasto, total(entradas));
  return {
    gasto_centavos: gasto,
    visitas: visitas ? total(visitas) : null,
    botao: botao ? total(botao) : null,
    entradas: total(entradas),
    custo_por_entrada_centavos: custo.centavos,
    motivo_sem_custo: custo.motivo,
    custo_diario: custoDiario,
    serie: j.dias.map((dia) => {
      const e = entradas.get(dia) ?? 0;
      const g = custoDiario ? (gastoDia.get(dia) ?? 0) : null;
      return {
        dia,
        visitas: visitas?.get(dia) ?? 0,
        botao: botao?.get(dia) ?? 0,
        entradas: e,
        gasto_centavos: g,
        custo_por_entrada_centavos: g === null ? null : custoPorEntrada(g, e).centavos,
      };
    }),
  };
}

// ---------------------------------------------------------------- avisos

export interface CampanhaParaCruzar {
  id: string;
  name: string;
  destination_ids: readonly string[];
  starts_on: string;
  ends_on: string;
}

export interface Sobreposicao {
  campanha_id: string;
  nome: string;
  /** Grupos que as duas campanhas dividem. */
  destination_ids: string[];
}

/** Outras campanhas com pelo menos um grupo E pelo menos um dia em comum: as entradas desses grupos aparecem nas duas. */
export function sobreposicoes(c: CampanhaParaCruzar, outras: readonly CampanhaParaCruzar[]): Sobreposicao[] {
  const meus = new Set(c.destination_ids);
  return outras
    .filter((o) => o.id !== c.id && o.starts_on <= c.ends_on && o.ends_on >= c.starts_on)
    .map((o) => ({ campanha_id: o.id, nome: o.name, destination_ids: o.destination_ids.filter((g) => meus.has(g)) }))
    .filter((s) => s.destination_ids.length > 0);
}

export interface MonitoramentoIncompleto {
  destination_id: string;
  /** Dia (Brasília) do primeiro evento gravado do grupo; null = o grupo não tem nenhum evento gravado. */
  desde: string | null;
}

/**
 * Grupos cujo Monitoramento começou DEPOIS do início da campanha (ou nunca gravou nada): as entradas anteriores não
 * existem no banco, então o total sai menor e o custo, maior. `primeiroEventoEm` = ISO do evento mais antigo do grupo.
 */
export function monitoramentoIncompleto(c: { starts_on: string }, grupos: readonly { destination_id: string; primeiroEventoEm: string | null }[]): MonitoramentoIncompleto[] {
  const inicio = inicioDoDiaBrasiliaMs(c.starts_on);
  const fora: MonitoramentoIncompleto[] = [];
  for (const g of grupos) {
    if (!g.primeiroEventoEm) fora.push({ destination_id: g.destination_id, desde: null });
    else if (Date.parse(g.primeiroEventoEm) >= inicio + MS_DIA) fora.push({ destination_id: g.destination_id, desde: diaBrasiliaDe(Date.parse(g.primeiroEventoEm)) });
  }
  return fora;
}
