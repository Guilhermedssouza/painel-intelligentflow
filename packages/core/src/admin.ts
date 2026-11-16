// Administração da plataforma: regras puras para criar conta de outra pessoa e trocar o plano dela.
// Quem usa: rotas /admin do worker (valida o corpo) e a tela Administração (gera senha, mostra planos).
// Nada aqui toca em rede ou banco.

/** Planos que o administrador pode atribuir. "owner" (Dono) fica de fora de propósito: é só o do dono da plataforma. */
export const PLANOS_ATRIBUIVEIS = ['trial', 'basico', 'profissional', 'premium', 'cortesia'] as const;
export type PlanoAtribuivel = (typeof PLANOS_ATRIBUIVEIS)[number];

export function ehPlanoAtribuivel(v: unknown): v is PlanoAtribuivel {
  return typeof v === 'string' && (PLANOS_ATRIBUIVEIS as readonly string[]).includes(v);
}

/** Planos sem cobrança nem vencimento: a conta não pode ter "fim de teste" nesses. */
export function planoSemVencimento(plano: PlanoAtribuivel): boolean {
  return plano !== 'trial';
}

export const SENHA_MIN = 10;
/** O bcrypt do Supabase Auth só lê os 72 primeiros bytes; acima disso a senha seria cortada em silêncio. */
export const SENHA_MAX = 72;
export const NOME_MAX = 60;
export const EMAIL_MAX = 254;

const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

export interface NovoUsuario {
  email: string;
  senha: string;
  nome: string;
  plano: PlanoAtribuivel;
}

export type ResultadoNovoUsuario = { ok: true; valor: NovoUsuario } | { ok: false; erro: string };

/** Valida o corpo de "criar conta". Devolve a mensagem em português para mostrar na tela. */
export function validarNovoUsuario(corpo: unknown): ResultadoNovoUsuario {
  const b = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>;

  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  if (!email || email.length > EMAIL_MAX || !EMAIL.test(email)) return { ok: false, erro: 'E-mail inválido.' };

  const senha = typeof b.senha === 'string' ? b.senha : '';
  if (senha.length < SENHA_MIN) return { ok: false, erro: `A senha precisa ter pelo menos ${SENHA_MIN} caracteres.` };
  if (new TextEncoder().encode(senha).length > SENHA_MAX) return { ok: false, erro: `A senha pode ter no máximo ${SENHA_MAX} caracteres.` };
  if (senha !== senha.trim()) return { ok: false, erro: 'A senha não pode começar nem terminar com espaço.' };

  const nomeBruto = typeof b.nome === 'string' ? b.nome.trim() : '';
  const nome = nomeBruto || (email.split('@')[0] ?? '');
  if (!nome || nome.length > NOME_MAX) return { ok: false, erro: `O nome precisa ter de 1 a ${NOME_MAX} caracteres.` };

  if (!ehPlanoAtribuivel(b.plano)) return { ok: false, erro: 'Plano inválido.' };

  return { ok: true, valor: { email, senha, nome, plano: b.plano } };
}

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/**
 * Senha aleatória a partir de bytes sorteados pelo chamador (no navegador: crypto.getRandomValues).
 * O alfabeto tem 64 símbolos, então "byte & 63" não enviesa o sorteio. 16 bytes ≈ 96 bits.
 */
export function gerarSenha(bytes: ArrayLike<number>): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += ALFABETO[(bytes[i] ?? 0) & 63];
  return s;
}

// ===== Suspender e excluir conta (30/10/2026) =====

export const MOTIVO_SUSPENSAO_MAX = 200;

/** Corpo de "suspender/reativar": { suspender: boolean, motivo?: string }. */
export function validarSuspensao(corpo: unknown): { ok: true; suspender: boolean; motivo: string | null } | { ok: false; erro: string } {
  const b = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>;
  if (typeof b.suspender !== 'boolean') return { ok: false, erro: 'Diga se é para suspender ou reativar.' };
  const motivo = typeof b.motivo === 'string' ? b.motivo.trim() : '';
  if (motivo.length > MOTIVO_SUSPENSAO_MAX) return { ok: false, erro: `O motivo pode ter no máximo ${MOTIVO_SUSPENSAO_MAX} caracteres.` };
  return { ok: true, suspender: b.suspender, motivo: b.suspender ? motivo || null : null };
}

/**
 * Excluir conta é irreversível: só passa se o administrador digitou o e-mail da conta (sem diferença de maiúsculas e
 * espaços nas pontas). Conta sem e-mail conhecido não é excluída por aqui.
 */
export function confirmaExclusao(digitado: unknown, emailDaConta: string | null): boolean {
  if (!emailDaConta || typeof digitado !== 'string') return false;
  return digitado.trim().toLowerCase() === emailDaConta.trim().toLowerCase();
}

export const MENSAGEM_CONTA_SUSPENSA = 'Esta conta está suspensa. Fale com o suporte para reativar.';

export type SituacaoDaConta = 'ok' | 'suspensa' | 'sem_conta';

/**
 * O painel lê `account_members` com a conta embutida (`accounts(...)`). O vínculo tem policy própria; a conta passa por
 * `private.is_member`, que recusa conta suspensa (migration 0021). Então: vínculo visível + conta invisível = suspensa
 * (conta excluída leva o vínculo junto, em cascata). Sem vínculo = usuário sem conta.
 */
export function situacaoDaConta(membro: { accounts?: unknown } | null | undefined): SituacaoDaConta {
  if (!membro) return 'sem_conta';
  const conta = Array.isArray(membro.accounts) ? membro.accounts[0] : membro.accounts;
  return conta && typeof conta === 'object' ? 'ok' : 'suspensa';
}
