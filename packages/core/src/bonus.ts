// Bônus por chave (item 4c, H). Puro; "hoje" é sempre o dia de Brasília ('AAAA-MM-DD').
//
// Modelo: durante o bônus, `accounts.plan_id` é o plano do BÔNUS e `paid_plan_id` o plano PAGO; `bonus_ends_on` é o
// ÚLTIMO dia do bônus, inclusive (no dia seguinte a conta já é a do plano pago). O vencimento (`plan_expires_on`) continua
// sendo o do prazo pago: o bônus fica dentro dele e não soma dias. `bonus_used_at` marca que a conta já usou o bônus
// (um por conta, uma vez só) e nunca volta a nulo.
//
// REGRA DE LEITURA SEGURA: quem decide o plano da conta é `planoEfetivo`, não o `plan_id` cru. Assim, mesmo com o job de
// devolução parado, a conta deixa de ter os recursos do bônus à meia-noite de Brasília do dia seguinte ao último dia.
import { diaBrasiliaDe, diasEntre, ehDia, inicioDoDiaBrasiliaMs, somarDias } from './campanhas';
import { decidirRenovacao, formatarDia, MAX_DIAS_LICENCA, PLANOS_SEM_PRAZO, PLANOS_VENDAVEIS, ehPlanoVendavel, type DecisaoRenovacao } from './assinatura';

/** O job devolve o plano de hora em hora; só depois dessa folga um bônus vencido vira alerta no /admin. */
export const TOLERANCIA_JOB_BONUS_MS = 2 * 3_600_000;

/** Posição do plano na escada de planos vendáveis (Básico < Profissional < Premium); -1 se não é vendável. */
export const posicaoDoPlano = (p: unknown): number => (typeof p === 'string' ? (PLANOS_VENDAVEIS as readonly string[]).indexOf(p) : -1);

/** `a` é um plano vendável estritamente superior a `b` (também vendável). */
export function planoSuperior(a: unknown, b: unknown): boolean {
  const pa = posicaoDoPlano(a);
  const pb = posicaoDoPlano(b);
  return pa >= 0 && pb >= 0 && pa > pb;
}

/** O que importa do bônus numa conta. Datas em 'AAAA-MM-DD'; `bonusUsedAt` é o instante (ISO) em que o bônus começou. */
export interface ContaBonus {
  planId: string | null;
  paidPlanId?: string | null;
  bonusEndsOn?: string | null;
  bonusUsedAt?: string | null;
}

export type EstadoBonus = 'nenhum' | 'ativo' | 'vencido';

/**
 * `nenhum`: sem bônus gravado. `ativo`: hoje ≤ último dia do bônus. `vencido`: o último dia passou e o plano ainda não
 * voltou na tabela (o job não rodou ainda). Data do bônus quebrada = `vencido` (falha fechando: ninguém fica com Premium por defeito).
 */
export function estadoBonus(c: ContaBonus, hoje: string): EstadoBonus {
  if (!c.paidPlanId) return 'nenhum';
  if (!ehDia(c.bonusEndsOn)) return 'vencido';
  return c.bonusEndsOn >= hoje ? 'ativo' : 'vencido';
}

/** Plano que vale AGORA (recursos e limites): o do bônus enquanto ele dura; o pago depois. */
export function planoEfetivo(c: ContaBonus, hoje: string): string | null {
  return estadoBonus(c, hoje) === 'vencido' ? (c.paidPlanId ?? c.planId) : c.planId;
}

/** Plano que a conta PAGOU: o `paid_plan_id` enquanto há bônus gravado (ativo ou vencido) e o `plan_id` quando não há. */
export function planoPago(c: ContaBonus, hoje: string): string | null {
  return estadoBonus(c, hoje) === 'nenhum' ? c.planId : (c.paidPlanId ?? c.planId);
}

/** Último dia do bônus que começa hoje e dura `dias` (mesma convenção do vencimento: hoje + dias). */
export const fimDoBonus = (hoje: string, dias: number): string => somarDias(hoje, dias);

/** Dias que faltam para o último dia do bônus (0 = hoje é o último dia). null se não há bônus ativo. */
export function diasRestantesDoBonus(c: ContaBonus, hoje: string): number | null {
  if (estadoBonus(c, hoje) !== 'ativo') return null;
  return diasEntre(hoje, c.bonusEndsOn as string);
}

/**
 * Bônus que já deveria ter voltado e não voltou: o último dia passou há mais de 2 horas (da virada do dia em Brasília).
 * Antes disso é o intervalo normal do job; depois, o job parou e o /admin avisa.
 */
export function bonusVencidoSemVoltar(c: ContaBonus, agoraMs: number): boolean {
  const hoje = diaBrasiliaDe(agoraMs);
  if (estadoBonus(c, hoje) !== 'vencido') return false;
  if (!ehDia(c.bonusEndsOn)) return true;
  return agoraMs >= inicioDoDiaBrasiliaMs(somarDias(c.bonusEndsOn, 1)) + TOLERANCIA_JOB_BONUS_MS;
}

type Ok<T> = { ok: true; valor: T };
type Erro = { ok: false; erro: string };

export interface BonusDaLicenca {
  plano: string;
  dias: number;
}

/**
 * Bônus escolhido ao gerar a licença: os dois campos ou nenhum; plano vendável, DIFERENTE e SUPERIOR ao da licença;
 * de 1 até os dias da licença (o bônus fica dentro do prazo pago).
 */
export function validarBonusDaLicenca(plano: string, diasLicenca: number, corpo: { bonus_plano?: unknown; bonus_dias?: unknown }): Ok<BonusDaLicenca | null> | Erro {
  const semPlano = corpo.bonus_plano === undefined || corpo.bonus_plano === null || corpo.bonus_plano === '';
  const semDias = corpo.bonus_dias === undefined || corpo.bonus_dias === null || corpo.bonus_dias === '';
  if (semPlano && semDias) return { ok: true, valor: null };
  if (semPlano || semDias) return { ok: false, erro: 'Para dar bônus, informe o plano do bônus e os dias do bônus (ou deixe os dois em branco).' };
  if (!ehPlanoVendavel(corpo.bonus_plano)) return { ok: false, erro: 'O plano do bônus precisa ser Básico, Profissional ou Premium.' };
  if (corpo.bonus_plano === plano) return { ok: false, erro: 'O plano do bônus precisa ser diferente do plano da licença.' };
  if (!planoSuperior(corpo.bonus_plano, plano)) return { ok: false, erro: 'O plano do bônus precisa ser superior ao plano da licença.' };
  const d = corpo.bonus_dias;
  if (typeof d !== 'number' || !Number.isInteger(d) || d < 1 || d > diasLicenca) {
    return { ok: false, erro: `Os dias do bônus precisam ser um número inteiro de 1 até os dias da licença (${diasLicenca}).` };
  }
  return { ok: true, valor: { plano: corpo.bonus_plano, dias: d } };
}

export const MENSAGEM_BONUS_JA_USADO =
  'Esta licença tem bônus de plano, mas esta conta já usou o bônus promocional (é um por conta). A licença não foi usada. Fale com o suporte para receber uma licença sem bônus.';
export const MENSAGEM_BONUS_ATIVO = 'Esta licença tem bônus de plano, mas a sua conta já está com um bônus em andamento. A licença não foi usada. Use-a depois que o bônus terminar ou fale com o suporte.';
export const MENSAGEM_BONUS_INVALIDO = 'Esta licença tem um bônus inválido e não foi usada. Fale com o suporte.';

/** Corpo gravado na conta depois de uma renovação (o worker só aplica). */
export interface GravarConta {
  planId: string;
  /** Plano pago enquanto houver bônus; null sem bônus. */
  paidPlanId: string | null;
  bonusEndsOn: string | null;
  /** true = esta renovação COMEÇA o bônus (grava `bonus_used_at`). */
  iniciaBonus: boolean;
}

export type DecisaoRenovacaoBonus =
  | { ok: true; vencimento: string; trocaPlano: boolean; gravar: GravarConta; bonus: { plano: string; dias: number; ate: string } | null }
  | { ok: false; erro: string };

export interface ContaRenovacao extends ContaBonus {
  /** Nome do plano PAGO (para a mensagem da regra E). */
  nomePlano?: string | null;
  vencimento: string | null;
}

/**
 * Renovação por licença com bônus (item 4c, H). Compõe a regra do item 5a (`decidirRenovacao`), que agora enxerga o plano
 * PAGO, nunca o plano temporário do bônus:
 *   - regra E (outro plano só depois do vencimento) e prazo: como antes, contra o plano pago;
 *   - licença COM bônus: só vale se a conta nunca usou bônus e não tem bônus ativo; senão recusa (quem chama não gasta a
 *     licença). Se vale, o bônus começa hoje e dura `bonus.dias`, dentro do prazo pago;
 *   - licença SEM bônus durante um bônus ativo: mesmo plano pago soma dias e NÃO mexe no plano da conta (continua no bônus,
 *     no máximo até o novo vencimento); outro plano pago encerra o bônus (a conta passa para o plano da licença);
 *   - bônus vencido que o job ainda não devolveu conta como bônus que acabou.
 */
export function decidirRenovacaoComBonus(
  conta: ContaRenovacao,
  licenca: { plano: string; dias: number; bonus?: BonusDaLicenca | null },
  hoje: string,
): DecisaoRenovacaoBonus {
  const pago = planoPago(conta, hoje);
  const base: DecisaoRenovacao = decidirRenovacao({ planId: pago, nomePlano: conta.nomePlano, vencimento: conta.vencimento }, licenca, hoje);
  if (!base.ok) return base;
  const estado = estadoBonus(conta, hoje);

  if (licenca.bonus) {
    if (estado === 'ativo') return { ok: false, erro: MENSAGEM_BONUS_ATIVO };
    if (conta.bonusUsedAt || estado === 'vencido') return { ok: false, erro: MENSAGEM_BONUS_JA_USADO };
    const b = licenca.bonus;
    if (!planoSuperior(b.plano, licenca.plano) || !Number.isInteger(b.dias) || b.dias < 1 || b.dias > licenca.dias) return { ok: false, erro: MENSAGEM_BONUS_INVALIDO };
    const ate = fimDoBonus(hoje, b.dias);
    return {
      ok: true,
      vencimento: base.vencimento,
      trocaPlano: base.trocaPlano,
      gravar: { planId: b.plano, paidPlanId: licenca.plano, bonusEndsOn: ate, iniciaBonus: true },
      bonus: { plano: b.plano, dias: b.dias, ate },
    };
  }

  if (estado === 'ativo' && !base.trocaPlano && conta.planId && conta.paidPlanId && ehDia(conta.bonusEndsOn)) {
    // Renovação do mesmo plano pago no meio do bônus: só soma dias ao vencimento. O bônus nunca passa do vencimento.
    const ate = conta.bonusEndsOn < base.vencimento ? conta.bonusEndsOn : base.vencimento;
    return { ok: true, vencimento: base.vencimento, trocaPlano: false, gravar: { planId: conta.planId, paidPlanId: conta.paidPlanId, bonusEndsOn: ate, iniciaBonus: false }, bonus: null };
  }
  return { ok: true, vencimento: base.vencimento, trocaPlano: base.trocaPlano, gravar: { planId: licenca.plano, paidPlanId: null, bonusEndsOn: null, iniciaBonus: false }, bonus: null };
}

/** Conta nova nascida de uma licença (cadastro): plano, vencimento e bônus (que começa hoje). */
export function gravarContaNova(licenca: { plano: string; dias: number; bonus?: BonusDaLicenca | null }, hoje: string): { vencimento: string; gravar: GravarConta; bonus: { plano: string; dias: number; ate: string } | null } {
  const vencimento = somarDias(hoje, licenca.dias);
  if (licenca.bonus && planoSuperior(licenca.bonus.plano, licenca.plano) && licenca.bonus.dias >= 1 && licenca.bonus.dias <= licenca.dias) {
    const ate = fimDoBonus(hoje, licenca.bonus.dias);
    return { vencimento, gravar: { planId: licenca.bonus.plano, paidPlanId: licenca.plano, bonusEndsOn: ate, iniciaBonus: true }, bonus: { plano: licenca.bonus.plano, dias: licenca.bonus.dias, ate } };
  }
  return { vencimento, gravar: { planId: licenca.plano, paidPlanId: null, bonusEndsOn: null, iniciaBonus: false }, bonus: null };
}

export interface ContaConcessao extends ContaBonus {
  vencimento: string | null;
}

/**
 * Concessão manual de bônus pelo administrador (ex.: presente de 15 dias de Premium). Conta como bônus usado.
 * Só em conta com plano pago vendável, que nunca usou bônus, com a assinatura em dia, e sem passar do vencimento.
 */
export function validarConcessaoBonus(corpo: unknown, conta: ContaConcessao, hoje: string): Ok<{ plano: string; dias: number; ate: string }> | Erro {
  const b = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>;
  if (!ehPlanoVendavel(b.plano)) return { ok: false, erro: 'Escolha o plano do bônus: Básico, Profissional ou Premium.' };
  const dias = b.dias;
  if (typeof dias !== 'number' || !Number.isInteger(dias) || dias < 1 || dias > MAX_DIAS_LICENCA) {
    return { ok: false, erro: `Os dias do bônus precisam ser um número inteiro de 1 a ${MAX_DIAS_LICENCA}.` };
  }
  if (conta.planId && PLANOS_SEM_PRAZO.includes(conta.planId)) return { ok: false, erro: 'Contas Dono e Cortesia já têm tudo liberado: não recebem bônus.' };
  if (conta.bonusUsedAt || estadoBonus(conta, hoje) !== 'nenhum') return { ok: false, erro: 'Esta conta já usou o bônus (é um por conta, uma vez só).' };
  if (posicaoDoPlano(conta.planId) < 0) return { ok: false, erro: 'O bônus só vale em conta com plano Básico, Profissional ou Premium.' };
  if (!planoSuperior(b.plano, conta.planId)) return { ok: false, erro: 'O plano do bônus precisa ser superior ao plano atual da conta.' };
  if (conta.vencimento !== null) {
    if (!ehDia(conta.vencimento) || conta.vencimento < hoje) return { ok: false, erro: 'A assinatura desta conta venceu. Renove antes de dar bônus.' };
    const maximo = diasEntre(hoje, conta.vencimento);
    if (dias > maximo) {
      return { ok: false, erro: maximo < 1 ? `O plano vence hoje (${formatarDia(conta.vencimento)}): o bônus não prorroga o vencimento.` : `O bônus não prorroga o vencimento (${formatarDia(conta.vencimento)}). Use no máximo ${maximo} ${maximo === 1 ? 'dia' : 'dias'}.` };
    }
  }
  return { ok: true, valor: { plano: b.plano, dias, ate: fimDoBonus(hoje, dias) } };
}

/** Ajustar o vencimento para ANTES do último dia de um bônus ativo deixaria o bônus passar do prazo pago: recusa. */
export function ajusteCortaBonus(conta: ContaBonus, novoVencimento: string | null, hoje: string): string | null {
  if (novoVencimento === null || estadoBonus(conta, hoje) !== 'ativo' || !ehDia(conta.bonusEndsOn)) return null;
  if (novoVencimento >= conta.bonusEndsOn) return null;
  return `Esta conta está com um bônus até ${formatarDia(conta.bonusEndsOn)}, e o vencimento novo seria antes disso. Escolha uma data a partir de ${formatarDia(conta.bonusEndsOn)}, ou troque o plano para encerrar o bônus.`;
}
