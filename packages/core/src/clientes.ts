// Gestão de clientes no /admin (item 4c, K). Puro: busca, filtros, ordem, alertas e leitura do histórico.
// A ficha do cliente (nome, WhatsApp, e-mail de contato, origem, observações) é dado pessoal e só o administrador a vê.
import { diaBrasiliaDe, diasEntre, ehDia, somarDias } from './campanhas';
import { formatarDia } from './assinatura';
import { EMAIL_MAX } from './admin';

// ===== Ficha =====
export const FICHA_NOME_MAX = 120;
export const FICHA_ORIGEM_MAX = 80;
export const FICHA_NOTAS_MAX = 2000;
/** WhatsApp só em dígitos, com DDI: de 10 (DDD + número fixo) a 15 (limite E.164). */
export const FICHA_WHATSAPP_MIN_DIGITOS = 10;
export const FICHA_WHATSAPP_MAX_DIGITOS = 15;

export interface FichaCliente {
  nome: string | null;
  /** Só dígitos (ex.: 5524999512371). */
  whatsapp: string | null;
  email_contato: string | null;
  origem: string | null;
  notas: string | null;
}

export const FICHA_VAZIA: FichaCliente = { nome: null, whatsapp: null, email_contato: null, origem: null, notas: null };
export const CAMPOS_DA_FICHA = ['nome', 'whatsapp', 'email_contato', 'origem', 'notas'] as const;

const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;
const soDigitos = (t: string) => t.replace(/\D+/g, '');

/** Corpo de "salvar ficha". Campo vazio vira nulo. Devolve a ficha limpa (WhatsApp só em dígitos). */
export function validarFicha(corpo: unknown): { ok: true; valor: FichaCliente } | { ok: false; erro: string } {
  const b = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>;
  const texto = (v: unknown): string | null | undefined => {
    if (v === undefined || v === null) return null;
    if (typeof v !== 'string') return undefined; // tipo errado
    const t = v.trim();
    return t === '' ? null : t;
  };
  const nome = texto(b.nome);
  const whatsapp = texto(b.whatsapp);
  const email = texto(b.email_contato);
  const origem = texto(b.origem);
  const notas = texto(b.notas);
  if ([nome, whatsapp, email, origem, notas].some((x) => x === undefined)) return { ok: false, erro: 'Os campos da ficha precisam ser texto.' };
  if (nome && nome.length > FICHA_NOME_MAX) return { ok: false, erro: `O nome pode ter até ${FICHA_NOME_MAX} caracteres.` };
  if (origem && origem.length > FICHA_ORIGEM_MAX) return { ok: false, erro: `A origem da venda pode ter até ${FICHA_ORIGEM_MAX} caracteres.` };
  if (notas && notas.length > FICHA_NOTAS_MAX) return { ok: false, erro: `As observações podem ter até ${FICHA_NOTAS_MAX} caracteres.` };
  let zap: string | null = null;
  if (whatsapp) {
    zap = soDigitos(whatsapp);
    if (zap.length < FICHA_WHATSAPP_MIN_DIGITOS || zap.length > FICHA_WHATSAPP_MAX_DIGITOS) {
      return { ok: false, erro: `O WhatsApp precisa ter de ${FICHA_WHATSAPP_MIN_DIGITOS} a ${FICHA_WHATSAPP_MAX_DIGITOS} números, com DDD.` };
    }
  }
  const mail = email ? email.toLowerCase() : null;
  if (mail && (mail.length > EMAIL_MAX || !EMAIL.test(mail))) return { ok: false, erro: 'O e-mail de contato é inválido.' };
  return { ok: true, valor: { nome: nome as string | null, whatsapp: zap, email_contato: mail, origem: origem as string | null, notas: notas as string | null } };
}

/** Quais campos da ficha mudaram (só os NOMES: o log de administração não guarda o dado pessoal). */
export function camposAlterados(antes: FichaCliente | null, depois: FichaCliente): string[] {
  const a = antes ?? FICHA_VAZIA;
  return CAMPOS_DA_FICHA.filter((c) => (a[c] ?? null) !== (depois[c] ?? null));
}

// ===== Lista =====
export type FiltroCliente = 'vencendo_7d' | 'suspensas' | 'em_bonus' | 'bloqueadas';
export const FILTROS_CLIENTE: readonly FiltroCliente[] = ['vencendo_7d', 'suspensas', 'em_bonus', 'bloqueadas'];
export type OrdemCliente = 'vencimento' | 'criada_em' | 'ultimo_acesso';
export const ORDENS_CLIENTE: readonly OrdemCliente[] = ['vencimento', 'criada_em', 'ultimo_acesso'];
export const ehFiltroCliente = (v: unknown): v is FiltroCliente => typeof v === 'string' && (FILTROS_CLIENTE as readonly string[]).includes(v);
export const ehOrdemCliente = (v: unknown): v is OrdemCliente => typeof v === 'string' && (ORDENS_CLIENTE as readonly string[]).includes(v);

/** Dias à frente em que um vencimento conta como "vencendo" (7 dentro, 8 fora). */
export const DIAS_VENCENDO = 7;
/** Dias para o fim do bônus em que a conta entra no alerta "bônus terminando" (3 dentro, 4 fora). */
export const DIAS_BONUS_TERMINANDO = 3;

/** O que a lista precisa de cada conta (é a linha que o worker devolve em GET /admin/contas). */
export interface LinhaCliente {
  id: string;
  nome: string | null;
  email: string | null;
  /** Plano que vale agora. */
  plano: string;
  criada_em: string | null;
  ultimo_login: string | null;
  vencimento: string | null;
  assinatura: { estado: 'ativa' | 'carencia' | 'bloqueada'; sem_prazo: boolean };
  suspensa: boolean;
  administrador: boolean;
  bonus: { estado: 'ativo' | 'vencido'; ate: string | null; sem_voltar: boolean } | null;
  ficha: FichaCliente | null;
}

const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * A busca casa por nome da conta, nome da ficha, e-mail de login, e-mail de contato e WhatsApp. Texto: pedaço, sem diferença de
 * maiúscula nem de acento. Número: pelo menos 3 dígitos casam com pedaço do WhatsApp (formatado ou não na digitação).
 */
export function contaCasaBusca(c: LinhaCliente, busca: string): boolean {
  const b = busca.trim();
  if (!b) return true;
  const q = semAcento(b);
  const textos = [c.nome, c.email, c.ficha?.nome, c.ficha?.email_contato].filter((x): x is string => !!x).map(semAcento);
  if (textos.some((t) => t.includes(q))) return true;
  const digitos = soDigitos(b);
  // Só vale como número se o que foi digitado é só número (e pontuação de telefone): "ana2" não casa com todo telefone que tenha 2.
  const ehNumero = /^[\d\s()+.-]+$/.test(b) && digitos.length >= 3;
  return ehNumero && !!c.ficha?.whatsapp && c.ficha.whatsapp.includes(digitos);
}

/** `vencendo_7d`: assinatura com prazo, ainda em dia, que vence de hoje até hoje + 7 (inclusive). */
export function vencendoEmBreve(c: Pick<LinhaCliente, 'vencimento' | 'assinatura'>, hoje: string): boolean {
  if (c.assinatura.sem_prazo || c.assinatura.estado !== 'ativa' || !ehDia(c.vencimento)) return false;
  return c.vencimento >= hoje && c.vencimento <= somarDias(hoje, DIAS_VENCENDO);
}

export function contaPassaFiltro(c: LinhaCliente, filtro: FiltroCliente | null, hoje: string): boolean {
  switch (filtro) {
    case null:
      return true;
    case 'vencendo_7d':
      return vencendoEmBreve(c, hoje);
    case 'suspensas':
      return c.suspensa;
    case 'em_bonus':
      return c.bonus?.estado === 'ativo';
    case 'bloqueadas':
      return c.assinatura.estado === 'bloqueada' && !c.assinatura.sem_prazo;
  }
}

/** Filtra por busca, plano (id do plano que vale agora) e um filtro de situação. Não altera a lista de entrada. */
export function filtrarClientes(contas: readonly LinhaCliente[], p: { busca?: string; plano?: string | null; filtro?: FiltroCliente | null }, hoje: string): LinhaCliente[] {
  return contas.filter((c) => (!p.plano || c.plano === p.plano) && contaPassaFiltro(c, p.filtro ?? null, hoje) && contaCasaBusca(c, p.busca ?? ''));
}

/**
 * Ordenação estável. `vencimento`: o que vence primeiro vem primeiro; sem prazo e data quebrada por último. `criada_em` e
 * `ultimo_acesso`: o mais recente primeiro; quem nunca entrou por último.
 */
export function ordenarClientes(contas: readonly LinhaCliente[], ordem: OrdemCliente): LinhaCliente[] {
  const copia = contas.map((c, i) => ({ c, i }));
  const chave = (c: LinhaCliente): string | null => {
    if (ordem === 'vencimento') return ehDia(c.vencimento) && !c.assinatura.sem_prazo ? c.vencimento : null;
    const v = ordem === 'criada_em' ? c.criada_em : c.ultimo_login;
    return v && Number.isFinite(Date.parse(v)) ? v : null;
  };
  copia.sort((x, y) => {
    const a = chave(x.c);
    const b = chave(y.c);
    if (a === null && b === null) return x.i - y.i;
    if (a === null) return 1;
    if (b === null) return -1;
    if (a === b) return x.i - y.i;
    const menor = ordem === 'vencimento' ? a < b : Date.parse(a) > Date.parse(b);
    return menor ? -1 : 1;
  });
  return copia.map((x) => x.c);
}

export interface AlertasClientes {
  vencendo_7d: number;
  bonus_vencido_sem_voltar: number;
  bloqueadas: number;
  bonus_terminando_3d: number;
}

/** Contagens do topo da tela, sobre TODAS as contas (não só as filtradas). Conta de administrador não entra. */
export function calcularAlertas(contas: readonly LinhaCliente[], agoraMs: number): AlertasClientes {
  const hoje = diaBrasiliaDe(agoraMs);
  const a: AlertasClientes = { vencendo_7d: 0, bonus_vencido_sem_voltar: 0, bloqueadas: 0, bonus_terminando_3d: 0 };
  for (const c of contas) {
    if (c.administrador) continue;
    if (vencendoEmBreve(c, hoje)) a.vencendo_7d++;
    if (c.bonus?.sem_voltar) a.bonus_vencido_sem_voltar++;
    if (c.assinatura.estado === 'bloqueada' && !c.assinatura.sem_prazo) a.bloqueadas++;
    if (c.bonus?.estado === 'ativo' && ehDia(c.bonus.ate)) {
      const falta = diasEntre(hoje, c.bonus.ate);
      if (falta >= 0 && falta <= DIAS_BONUS_TERMINANDO) a.bonus_terminando_3d++;
    }
  }
  return a;
}

// ===== Histórico (a partir do admin_log) =====
export type TipoHistorico = 'licenca' | 'plano' | 'suspensao' | 'bonus' | 'reembolso' | 'vencimento' | 'ficha' | 'conta' | 'outro';

export interface EntradaHistorico {
  quando: string;
  tipo: TipoHistorico;
  titulo: string;
  detalhe: string;
}

const txt = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const planoTxt = (v: unknown): string => {
  const t = txt(v);
  return ({ basico: 'Básico', profissional: 'Profissional', premium: 'Premium', trial: 'Teste', cortesia: 'Cortesia', owner: 'Dono' } as Record<string, string>)[t] ?? t;
};

/** Traduz uma linha do admin_log para o histórico do cliente. Ação que não conhece vira "outro", sem esconder. */
export function descreverHistorico(l: { action: string; created_at: string; detail?: unknown }): EntradaHistorico {
  const d = (l.detail && typeof l.detail === 'object' ? l.detail : {}) as Record<string, unknown>;
  const quando = l.created_at;
  const bonus = d.bonus && typeof d.bonus === 'object' ? (d.bonus as Record<string, unknown>) : null;
  switch (l.action) {
    case 'resgatar_licenca':
      return {
        quando,
        tipo: 'licenca',
        titulo: d.origem === 'cadastro' ? 'Licença usada no cadastro' : 'Licença usada na renovação',
        detalhe: [
          `Plano ${planoTxt(d.plano)}, ${txt(d.dias)} dias`,
          d.vencimento || d.para ? `vence em ${formatarDia(txt(d.vencimento || d.para))}` : '',
          bonus ? `bônus ${planoTxt(bonus.plano)} até ${formatarDia(txt(bonus.ate))}` : '',
          d.rotulo ? `(licença de ${txt(d.rotulo)})` : '',
        ]
          .filter(Boolean)
          .join(', '),
      };
    case 'trocar_plano':
      return {
        quando,
        tipo: 'plano',
        titulo: 'Troca de plano',
        detalhe: `${planoTxt(d.de)} → ${planoTxt(d.para)}${d.bonus_encerrado ? ` (encerrou o bônus que ia até ${formatarDia(txt(d.bonus_ate))})` : ''}`,
      };
    case 'criar_conta':
      return { quando, tipo: 'conta', titulo: 'Conta criada pelo administrador', detalhe: `Plano ${planoTxt(d.plano)}` };
    case 'suspender_conta':
      return { quando, tipo: 'suspensao', titulo: 'Conta suspensa', detalhe: txt(d.motivo) ? `Motivo: ${txt(d.motivo)}` : 'Sem motivo informado' };
    case 'reativar_conta':
      return { quando, tipo: 'suspensao', titulo: 'Conta reativada', detalhe: '' };
    case 'conceder_bonus':
      return { quando, tipo: 'bonus', titulo: 'Bônus concedido pelo administrador', detalhe: `${planoTxt(d.plano_bonus)} por ${txt(d.dias)} dias, até ${formatarDia(txt(d.ate))}` };
    case 'encerrar_bonus':
      return { quando, tipo: 'bonus', titulo: 'Bônus terminou: voltou ao plano pago', detalhe: `${planoTxt(d.plano_bonus)} → ${planoTxt(d.plano_pago)}` };
    case 'reembolsar_licenca':
      return {
        quando,
        tipo: 'reembolso',
        titulo: d.fora_do_prazo ? 'Reembolso (fora do prazo de 7 dias)' : 'Reembolso',
        detalhe: [txt(d.valor) && `Valor: ${txt(d.valor)}`, txt(d.motivo) && `Motivo: ${txt(d.motivo)}`].filter(Boolean).join('. '),
      };
    case 'ajustar_vencimento':
      return { quando, tipo: 'vencimento', titulo: 'Vencimento ajustado', detalhe: `${d.de ? formatarDia(txt(d.de)) : 'sem prazo'} → ${d.para ? formatarDia(txt(d.para)) : 'sem prazo'}` };
    case 'editar_ficha':
      return { quando, tipo: 'ficha', titulo: 'Ficha editada', detalhe: Array.isArray(d.campos) ? `Campos: ${d.campos.map(txt).join(', ')}` : '' };
    default:
      return { quando, tipo: 'outro', titulo: l.action, detalhe: '' };
  }
}
