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
