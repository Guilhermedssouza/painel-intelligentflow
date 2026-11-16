// Excluir conta: a instância do WhatsApp dela sai da Evolution junto (item 2b, 16/11/2026).
// Antes ficava lá, ainda pareada com o celular da pessoa, até alguém apagar à mão na VPS.
// Nunca lança: o resultado vai para o admin_log e, quando não deu certo, para o aviso da tela. O erro não é escondido.

import { ErroEvolution, type ApiEvolution } from '../whatsapp/evolution';

export type ResultadoInstancia =
  | { instancia: string; resultado: 'apagada' | 'nao_existia' | 'sem_evolution' }
  | { instancia: string; resultado: 'falhou'; erro: string }
  | { instancia: null; resultado: 'sem_instancia' };

const MAX_ERRO = 300;

export async function apagarInstanciaDaConta(api: ApiEvolution | undefined, instancia: string | null): Promise<ResultadoInstancia> {
  if (!instancia) return { instancia: null, resultado: 'sem_instancia' };
  if (!api) return { instancia, resultado: 'sem_evolution' };
  // Logout primeiro (despareia o celular). Falha aqui não decide nada: "não conectada" (400) e "não existe" (404) são
  // normais, e um erro de verdade aparece de novo no delete logo abaixo.
  await api.logout(instancia).catch(() => undefined);
  try {
    await api.apagar(instancia);
    return { instancia, resultado: 'apagada' };
  } catch (e) {
    if (e instanceof ErroEvolution && e.codigo === 404) return { instancia, resultado: 'nao_existia' };
    // ErroEvolution traz só o HTTP e a mensagem da Evolution (nunca a chave). Outro erro: só o nome.
    const erro = e instanceof ErroEvolution ? e.message : `erro inesperado (${(e as Error)?.name ?? 'Error'})`;
    return { instancia, resultado: 'falhou', erro: erro.slice(0, MAX_ERRO) };
  }
}

/** Texto para o administrador quando a instância ficou na Evolution. null = nada a avisar. */
export function avisoDaInstancia(r: ResultadoInstancia): string | null {
  if (r.resultado === 'falhou') {
    return `A instância "${r.instancia}" do WhatsApp NÃO foi apagada na Evolution (${r.erro}). Apague à mão na VPS (docs/DEPLOY-VPS.md).`;
  }
  if (r.resultado === 'sem_evolution') {
    return `A instância "${r.instancia}" do WhatsApp NÃO foi apagada: este worker está sem a Evolution configurada. Se ela existir, apague à mão na VPS (docs/DEPLOY-VPS.md).`;
  }
  return null;
}
