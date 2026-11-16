// Documentos legais (Termos, Privacidade, Contato e reembolso) e o aceite no cadastro.
// Os textos são Markdown em apps/web/src/legal; aqui ficam a versão, a lista e as regras puras (testadas).

/**
 * Versão dos documentos = data da última mudança ('AAAA-MM-DD'). É o valor gravado em terms_acceptances.terms_version.
 * Mudou o texto de qualquer um dos três documentos? Troque esta data E crie uma migration nova recriando
 * handle_new_user com a data na lista `versoes_conhecidas` (a mais recente: supabase/migrations/0034_termos_versao_2026_11_19.sql).
 * Sem a migration o banco não conhece a versão e o cadastro fica sem aceite gravado; o teste legal.test.ts acusa,
 * inclusive quando o texto muda e a data não (impressão digital dos três textos presa à versão).
 */
export const VERSAO_TERMOS = '2026-11-19';

export interface DocumentoLegal {
  slug: 'termos' | 'privacidade' | 'contato';
  rota: string;
  rotulo: string;
}

/** Ordem do rodapé. A rota é pública (abre sem login). */
export const DOCUMENTOS_LEGAIS: readonly DocumentoLegal[] = [
  { slug: 'termos', rota: '/termos', rotulo: 'Termos de uso' },
  { slug: 'privacidade', rota: '/privacidade', rotulo: 'Privacidade' },
  { slug: 'contato', rota: '/contato', rotulo: 'Contato e reembolso' },
];

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** '2026-11-14' → '14 de novembro de 2026'. Data que não existe devolve null (a tela não mostra data errada). */
export function dataPorExtenso(versao: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(versao);
  if (!m) return null;
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  if (d.getUTCFullYear() !== ano || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null;
  return `${dia} de ${MESES[mes - 1]} de ${ano}`;
}

/** Campos que o dono ainda precisa preencher no texto: "[PREENCHER: nome completo]" → "nome completo". Sem repetição. */
export function pendenciasDoTexto(markdown: string): string[] {
  const achados = [...markdown.matchAll(/\[PREENCHER(?::\s*([^\]]*))?\]/g)].map((m) => (m[1] ?? '').trim() || 'sem descrição');
  return [...new Set(achados)];
}

export interface FormularioCadastro {
  nome: string;
  email: string;
  senha: string;
  confirmar: string;
  aceitouTermos: boolean;
}

export interface CadastroValido {
  email: string;
  senha: string;
  /** Vai em `options.data` do signUp: o gatilho handle_new_user lê `name` e `terms_version`. */
  metadados: { name: string; terms_version: string };
}

export const SENHA_MINIMA = 8;

/**
 * Confere o formulário de /cadastro ANTES de chamar o Supabase. Sem o aceite, nada é enviado.
 * A data do aceite não sai daqui: quem grava é o banco, com a hora do servidor.
 */
export function validarCadastro(f: FormularioCadastro): { ok: true; valor: CadastroValido } | { ok: false; erro: string } {
  const nome = f.nome.trim();
  const email = f.email.trim();
  if (!nome) return { ok: false, erro: 'Informe seu nome.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, erro: 'Informe um email válido.' };
  if (f.senha.length < SENHA_MINIMA) return { ok: false, erro: `A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.` };
  if (f.senha !== f.confirmar) return { ok: false, erro: 'As senhas não conferem.' };
  if (f.aceitouTermos !== true) {
    return { ok: false, erro: 'Para criar a conta, marque que leu e aceita os Termos de uso e a Política de Privacidade.' };
  }
  return { ok: true, valor: { email, senha: f.senha, metadados: { name: nome, terms_version: VERSAO_TERMOS } } };
}
