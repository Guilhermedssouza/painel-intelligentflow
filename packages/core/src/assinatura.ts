// Vencimento do plano e regras de licença (item 4a). Puro; "hoje" é sempre o dia de Brasília.
import { validarNovoUsuario } from './admin';
import { diaBrasiliaDe, diasEntre, ehDia, somarDias } from './campanhas';
import { validarDataDaVenda } from './garantia';
import { validarBonusDaLicenca, type BonusDaLicenca } from './bonus';

/** Dias depois do vencimento em que tudo ainda funciona (a faixa avisa). */
export const DIAS_CARENCIA = 7;

/** Planos que um dono de conta pode comprar por licença. `trial`, `cortesia` e `owner` ficam de fora de propósito. */
export const PLANOS_VENDAVEIS = ['basico', 'profissional', 'premium'] as const;
export type PlanoVendavel = (typeof PLANOS_VENDAVEIS)[number];
export const ehPlanoVendavel = (v: unknown): v is PlanoVendavel => typeof v === 'string' && (PLANOS_VENDAVEIS as readonly string[]).includes(v);

/** Planos que nunca vencem, mesmo com data preenchida por engano. */
export const PLANOS_SEM_PRAZO: readonly string[] = ['owner', 'cortesia'];

export const MAX_DIAS_LICENCA = 730;
export const MAX_DIAS_PARA_RESGATAR = 365;
export const MAX_ROTULO_LICENCA = 80;
/** Ajuste manual do vencimento: não aceita data muito no passado nem absurdamente longe. */
export const AJUSTE_MAX_PASSADO_DIAS = 365;
export const AJUSTE_MAX_FUTURO_DIAS = 1100;

export const MENSAGEM_LICENCA_INVALIDA = 'Licença inválida ou indisponível. Confira o código ou fale com o suporte.';
export const MENSAGEM_ASSINATURA_VENCIDA = 'Sua assinatura venceu. Cole uma nova licença ou fale com o suporte para renovar.';

export type EstadoAssinatura = 'ativa' | 'carencia' | 'bloqueada';

export interface SituacaoAssinatura {
  estado: EstadoAssinatura;
  /** 'AAAA-MM-DD' ou null (sem prazo). */
  vencimento: string | null;
  semPrazo: boolean;
  /** Dias depois do vencimento (0 ou negativo = ainda não venceu). null quando sem prazo. */
  diasDepois: number | null;
  /** Só na carência: dias que faltam para bloquear (0 = último dia de carência). */
  diasRestantes: number | null;
}

/**
 * Estado da assinatura no dia de Brasília de `agoraMs`.
 *   hoje ≤ vencimento                → ativa
 *   vencimento+1 … vencimento+7      → carência (tudo funciona)
 *   vencimento+8 em diante           → bloqueada
 * Sem vencimento, ou plano owner/cortesia → ativa sem prazo. Data que não existe → bloqueada (falha fechando).
 */
export function situacaoAssinatura(conta: { planId?: string | null; vencimento?: unknown }, agoraMs: number): SituacaoAssinatura {
  const semPrazo: SituacaoAssinatura = { estado: 'ativa', vencimento: null, semPrazo: true, diasDepois: null, diasRestantes: null };
  if (conta.planId && PLANOS_SEM_PRAZO.includes(conta.planId)) return semPrazo;
  if (conta.vencimento === null || conta.vencimento === undefined) return semPrazo;
  if (!ehDia(conta.vencimento)) return { estado: 'bloqueada', vencimento: null, semPrazo: false, diasDepois: null, diasRestantes: null };
  const venc = conta.vencimento;
  const diasDepois = diasEntre(venc, diaBrasiliaDe(agoraMs));
  if (diasDepois <= 0) return { estado: 'ativa', vencimento: venc, semPrazo: false, diasDepois, diasRestantes: null };
  if (diasDepois <= DIAS_CARENCIA) return { estado: 'carencia', vencimento: venc, semPrazo: false, diasDepois, diasRestantes: DIAS_CARENCIA - diasDepois };
  return { estado: 'bloqueada', vencimento: venc, semPrazo: false, diasDepois, diasRestantes: null };
}

/**
 * Vencimento depois de resgatar `dias`: soma ao vencimento se ele ainda não passou; senão, a partir de hoje.
 * `hoje` e o resultado são 'AAAA-MM-DD'.
 */
export function novoVencimento(vencimento: string | null, dias: number, hoje: string): string {
  const base = vencimento && ehDia(vencimento) && vencimento >= hoje ? vencimento : hoje;
  return somarDias(base, dias);
}

export const MENSAGEM_CONTA_SEM_PRAZO = 'Esta conta não tem prazo de assinatura. A licença não foi usada.';

/** Mensagem de licença de OUTRO plano usada antes de o plano atual vencer. `vencimento` é o último dia de acesso. */
export function mensagemPlanoAindaAtivo(nomePlano: string, vencimento: string): string {
  return `Você ainda tem o plano ${nomePlano} ativo até ${formatarDia(vencimento).slice(0, 5)}. Use esta licença depois dessa data.`;
}

export type DecisaoRenovacao = { ok: true; vencimento: string; trocaPlano: boolean } | { ok: false; erro: string };

/**
 * Renovação por licença (item 5a, E). `hoje` e `vencimento` são 'AAAA-MM-DD' (dia de Brasília).
 *   - conta sem prazo (owner/cortesia): recusa, a licença não vale;
 *   - MESMO plano: soma os dias ao vencimento (ou a partir de hoje, se já passou);
 *   - plano DIFERENTE: só depois que o vencimento passou (o último dia de acesso é o próprio vencimento, então no dia
 *     do vencimento ainda recusa e no dia seguinte aceita); aí conta a partir de hoje e troca o plano;
 *   - sem vencimento (teste gratuito ou conta paga ainda sem data) ou data malformada (a conta já está bloqueada):
 *     não há plano pago ativo a proteger, qualquer plano vale, a partir de hoje.
 * Quem chama decide se grava; esta função não toca em nada e não sabe de concorrência: o worker a chama de novo dentro da
 * gravação, com o que acabou de ler.
 */
export function decidirRenovacao(
  conta: { planId: string | null; nomePlano?: string | null; vencimento: string | null },
  licenca: { plano: string; dias: number },
  hoje: string,
): DecisaoRenovacao {
  if (conta.planId && PLANOS_SEM_PRAZO.includes(conta.planId)) return { ok: false, erro: MENSAGEM_CONTA_SEM_PRAZO };
  const trocaPlano = conta.planId !== licenca.plano;
  if (trocaPlano && conta.vencimento && ehDia(conta.vencimento) && conta.vencimento >= hoje) {
    return { ok: false, erro: mensagemPlanoAindaAtivo(conta.nomePlano || conta.planId || 'atual', conta.vencimento) };
  }
  return { ok: true, vencimento: novoVencimento(conta.vencimento, licenca.dias, hoje), trocaPlano };
}

type Ok<T> = { ok: true; valor: T };
type Erro = { ok: false; erro: string };

export interface DadosNovaLicenca {
  plano: PlanoVendavel;
  dias: number;
  validaAte: string;
  rotulo: string;
  /** Dia da venda ('AAAA-MM-DD', Brasília): base do prazo de reembolso. Padrão: hoje. */
  vendidaEm: string;
  /** Bônus de plano dentro do prazo pago (item 4c), ou null. */
  bonus: BonusDaLicenca | null;
}

/** Corpo de "gerar licença": { plano, dias, valida_ate, rotulo, vendida_em?, bonus_plano?, bonus_dias? }. */
export function validarNovaLicenca(corpo: unknown, agoraMs: number): Ok<DadosNovaLicenca> | Erro {
  const b = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>;
  if (!ehPlanoVendavel(b.plano)) return { ok: false, erro: 'Escolha um plano: Básico, Profissional ou Premium.' };
  const dias = b.dias;
  if (typeof dias !== 'number' || !Number.isInteger(dias) || dias < 1 || dias > MAX_DIAS_LICENCA) {
    return { ok: false, erro: `Os dias da licença precisam ser um número inteiro de 1 a ${MAX_DIAS_LICENCA}.` };
  }
  const hoje = diaBrasiliaDe(agoraMs);
  const validaAte = b.valida_ate;
  if (!ehDia(validaAte)) return { ok: false, erro: 'Informe até quando a licença pode ser resgatada (AAAA-MM-DD).' };
  if (validaAte < hoje) return { ok: false, erro: 'A validade do resgate não pode estar no passado.' };
  if (validaAte > somarDias(hoje, MAX_DIAS_PARA_RESGATAR)) return { ok: false, erro: `A validade do resgate pode ir no máximo ${MAX_DIAS_PARA_RESGATAR} dias à frente.` };
  const rotulo = typeof b.rotulo === 'string' ? b.rotulo.trim() : '';
  if (!rotulo || rotulo.length > MAX_ROTULO_LICENCA) return { ok: false, erro: `Dê um nome ao cliente (de 1 a ${MAX_ROTULO_LICENCA} caracteres).` };
  const venda = validarDataDaVenda(b.vendida_em, agoraMs);
  if (!venda.ok) return venda;
  const bonus = validarBonusDaLicenca(b.plano, dias, b);
  if (!bonus.ok) return bonus;
  return { ok: true, valor: { plano: b.plano, dias, validaAte, rotulo, vendidaEm: venda.valor, bonus: bonus.valor } };
}

/** Corpo de "ajustar vencimento": { vencimento: 'AAAA-MM-DD' | null }. */
export function validarAjusteVencimento(corpo: unknown, agoraMs: number): Ok<{ vencimento: string | null }> | Erro {
  const b = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>;
  if (b.vencimento === null) return { ok: true, valor: { vencimento: null } };
  if (!ehDia(b.vencimento)) return { ok: false, erro: 'Informe a data de vencimento (AAAA-MM-DD) ou deixe sem prazo.' };
  const hoje = diaBrasiliaDe(agoraMs);
  if (b.vencimento < somarDias(hoje, -AJUSTE_MAX_PASSADO_DIAS) || b.vencimento > somarDias(hoje, AJUSTE_MAX_FUTURO_DIAS)) {
    return { ok: false, erro: 'Essa data está longe demais de hoje.' };
  }
  return { ok: true, valor: { vencimento: b.vencimento } };
}

export type StatusLicenca = 'disponivel' | 'usada' | 'revogada' | 'expirada' | 'reembolsada';

/** Status exibido na listagem. Revogada e usada nunca coincidem (check do banco). */
export function statusDaLicenca(l: { revoked_at: string | null; redeemed_at: string | null; redeemable_until: string; refunded_at?: string | null }, hoje: string): StatusLicenca {
  if (l.refunded_at) return 'reembolsada';
  if (l.revoked_at) return 'revogada';
  if (l.redeemed_at) return 'usada';
  return l.redeemable_until < hoje ? 'expirada' : 'disponivel';
}

/**
 * Corpo do cadastro por licença. Valida e-mail, senha e aceite ANTES de a licença ser tocada. A licença mal formada
 * NÃO é checada aqui: ela cai na resposta genérica do worker, igual à inexistente.
 */
export function validarCadastroComLicenca(corpo: unknown): Ok<{ licenca: unknown; email: string; senha: string; nome: string }> | Erro {
  const b = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>;
  // Mesmas regras de e-mail, senha e nome da criação de conta pela Administração (uma regra só).
  const u = validarNovoUsuario({ email: b.email, senha: b.senha, nome: b.nome, plano: 'trial' });
  if (!u.ok) return { ok: false, erro: u.erro };
  const { email, senha, nome } = u.valor;
  if (b.aceitouTermos !== true) return { ok: false, erro: 'Para criar a conta, marque que leu e aceita os Termos de uso e a Política de Privacidade.' };
  return { ok: true, valor: { licenca: b.licenca, email, senha, nome } };
}

/** 'AAAA-MM-DD' → 'DD/MM/AAAA'. Só troca a ordem: nada de Date, então nenhum fuso desloca o dia. Data que não existe → '—'. */
export function formatarDia(dia: string | null | undefined): string {
  if (!dia || !ehDia(dia)) return '—';
  return `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
}

/** Frase da faixa de carência: quanto falta para o bloqueio (0 = último dia). */
export function textoCarencia(diasRestantes: number): string {
  if (diasRestantes <= 0) return 'Hoje é o último dia: amanhã o painel e os envios ficam bloqueados.';
  if (diasRestantes === 1) return 'Falta 1 dia para o painel e os envios ficarem bloqueados.';
  return `Faltam ${diasRestantes} dias para o painel e os envios ficarem bloqueados.`;
}

/** Rótulo curto do estado, para a lista de contas da Administração. */
export function rotuloEstadoAssinatura(estado: EstadoAssinatura, semPrazo: boolean): string {
  if (semPrazo) return 'Sem prazo';
  return estado === 'ativa' ? 'Em dia' : estado === 'carencia' ? 'Em carência' : 'Bloqueada';
}
