// Avisos da promoção de bônus (item 4c, I). O cliente precisa entender que o plano maior é TEMPORÁRIO.
// Tudo aqui é puro e testado: datas em 'AAAA-MM-DD' (dia de Brasília), textos em PT-BR; a tela só mostra.
// A lista do que a conta perde NÃO é escrita à mão: sai da diferença entre os dois planos (recursos e limites).
import { formatarDia } from './assinatura';
import { diasRestantesDoBonus, estadoBonus, type ContaBonus } from './bonus';
import type { PlanFeature } from './types';

/** Dias finais do bônus em que o aviso reforçado aparece (7 dentro, 8 fora; o último dia = 0 também). */
export const DIAS_AVISO_FIM_DO_BONUS = 7;

/** Nome de cada recurso de plano para o cliente. Só os rótulos são fixos; quais recursos a conta perde vem do cálculo. */
export const ROTULO_RECURSO: Record<PlanFeature, string> = {
  transmissao: 'Transmissão',
  monitoramento: 'Monitoramento de grupos',
  links: 'Links inteligentes',
  paginas_ponte: 'Páginas ponte',
  campanhas: 'Campanhas',
};

/** O que importa de um plano para comparar dois planos (linha da tabela `plans`). */
export interface PlanoParaComparar {
  id: string;
  nome: string;
  features: readonly string[];
  max_groups: number | null;
  max_marketplaces: number | null;
  max_dispatches_day: number | null;
  min_interval_min: number | null;
}

const dm = (dia: string | null) => formatarDia(dia).slice(0, 5);
const umOuVarios = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const minutos = (m: number) => (m >= 60 && m % 60 === 0 ? `${m / 60} h` : `${m} min`);

/**
 * O que a conta perde ao voltar do plano do bônus para o plano pago: recursos que o bônus tem e o pago não, e limites que
 * ficam menores (null = ilimitado). Vazio quando os dois planos são equivalentes.
 */
export function perdasAoVoltar(bonus: PlanoParaComparar, pago: PlanoParaComparar): string[] {
  const perdas: string[] = [];
  for (const f of bonus.features) {
    if (!pago.features.includes(f)) perdas.push(`${(ROTULO_RECURSO as Record<string, string>)[f] ?? f} (recurso do plano ${bonus.nome})`);
  }
  const limite = (rotulo: string, doBonus: number | null, doPago: number | null, unidade: (n: number) => string) => {
    if (doPago === null) return; // o plano pago é ilimitado: nada se perde
    if (doBonus === null || doBonus > doPago) perdas.push(`${rotulo}: de ${doBonus === null ? 'ilimitado' : unidade(doBonus)} para ${unidade(doPago)}`);
  };
  limite('Grupos de disparo', bonus.max_groups, pago.max_groups, (n) => umOuVarios(n, 'grupo', 'grupos'));
  limite('Lojas conectadas', bonus.max_marketplaces, pago.max_marketplaces, (n) => umOuVarios(n, 'loja', 'lojas'));
  limite('Posts por dia', bonus.max_dispatches_day, pago.max_dispatches_day, (n) => String(n));
  if (bonus.min_interval_min !== null && pago.min_interval_min !== null && pago.min_interval_min > bonus.min_interval_min) {
    perdas.push(`Intervalo mínimo entre rodadas: de ${minutos(bonus.min_interval_min)} para ${minutos(pago.min_interval_min)}`);
  }
  return perdas;
}

/** Confirmação ao colar a chave e no cadastro. `ate` é o último dia do bônus (inclusive). */
export function textoBonusAtivado(nomePago: string, nomeBonus: string, ate: string): string {
  return `Plano ${nomePago} ativado, com ${nomeBonus} grátis até ${dm(ate)}. Depois dessa data a conta volta para o ${nomePago}.`;
}

/** Faixa fixa no painel enquanto o bônus dura. */
export function textoFaixaBonus(nomePago: string, nomeBonus: string, ate: string): string {
  return `${nomeBonus} promocional até ${dm(ate)}. Depois volta para o ${nomePago}.`;
}

export interface AvisoFimDoBonus {
  titulo: string;
  texto: string;
  perdas: string[];
}

/** Aviso reforçado nos últimos 7 dias (e no último dia). Fora dessa janela: null. */
export function avisoFimDoBonus(diasRestantes: number | null, nomePago: string, nomeBonus: string, ate: string, perdas: readonly string[]): AvisoFimDoBonus | null {
  if (diasRestantes === null || diasRestantes < 0 || diasRestantes > DIAS_AVISO_FIM_DO_BONUS) return null;
  const quando =
    diasRestantes === 0 ? `Hoje é o último dia do ${nomeBonus} promocional.` : diasRestantes === 1 ? `Falta 1 dia para o ${nomeBonus} promocional acabar.` : `Faltam ${diasRestantes} dias para o ${nomeBonus} promocional acabar.`;
  const texto =
    perdas.length > 0
      ? `Depois de ${dm(ate)} a conta volta para o ${nomePago} e perde o que está abaixo. Para manter, fale com a gente antes dessa data.`
      : `Depois de ${dm(ate)} a conta volta para o ${nomePago}.`;
  return { titulo: quando, texto, perdas: [...perdas] };
}

export interface SituacaoBonus {
  plano_bonus_id: string;
  plano_bonus: string;
  plano_pago_id: string;
  plano_pago: string;
  /** Último dia do bônus (inclusive). */
  ate: string;
  /** 0 = hoje é o último dia. */
  dias_restantes: number;
  texto_faixa: string;
  /** Preenchido só nos últimos 7 dias. */
  aviso: AvisoFimDoBonus | null;
}

/**
 * Tudo que a tela precisa do bônus de uma conta. null quando não há bônus ativo hoje (inclusive depois do último dia: o plano
 * pago já vale) ou quando falta alguma linha de plano para dar nome ao aviso (melhor sem faixa que com plano errado).
 */
export function situacaoBonus(conta: ContaBonus, hoje: string, planos: readonly PlanoParaComparar[]): SituacaoBonus | null {
  if (estadoBonus(conta, hoje) !== 'ativo' || !conta.planId || !conta.paidPlanId || !conta.bonusEndsOn) return null;
  const bonus = planos.find((p) => p.id === conta.planId);
  const pago = planos.find((p) => p.id === conta.paidPlanId);
  const dias = diasRestantesDoBonus(conta, hoje);
  if (!bonus || !pago || dias === null) return null;
  return {
    plano_bonus_id: bonus.id,
    plano_bonus: bonus.nome,
    plano_pago_id: pago.id,
    plano_pago: pago.nome,
    ate: conta.bonusEndsOn,
    dias_restantes: dias,
    texto_faixa: textoFaixaBonus(pago.nome, bonus.nome, conta.bonusEndsOn),
    aviso: avisoFimDoBonus(dias, pago.nome, bonus.nome, conta.bonusEndsOn, perdasAoVoltar(bonus, pago)),
  };
}
