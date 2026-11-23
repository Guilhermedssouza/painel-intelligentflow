// "O que melhorar" do Monitoramento: achados em português simples a partir do resumo já calculado.
// Puro e testado. Não afirma causa: diz o que os números mostram e sugere o que vale testar.
import type { ResumoMonitoramento } from './monitoramento';
import type { Achado } from './campanhas-visao';

/** Mínimo de pessoas na base para comentar uma taxa de retenção. Abaixo disso é ruído. */
export const MIN_BASE_RETENCAO = 10;
/** Referência de bolso, não regra: abaixo disso a maioria dos novatos some logo. */
export const RETENCAO_D7_BAIXA = 0.5;

const pc = (v: number) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

/** Participantes no começo do período, como a tela calcula a evasão (atual − entradas + saídas). */
export function baseInicial(r: Pick<ResumoMonitoramento, 'participantes' | 'entradas' | 'saidas'>): number | null {
  return r.participantes === null ? null : r.participantes - r.entradas + r.saidas;
}

export function achadosMonitoramento(r: ResumoMonitoramento): Achado[] {
  const a: Achado[] = [];
  if (r.entradas === 0 && r.saidas === 0) {
    a.push({
      tom: 'info',
      titulo: 'Sem movimento neste período',
      texto: 'Ninguém entrou nem saiu. Se o grupo está ativo, confira se o WhatsApp está conectado: a contagem só existe enquanto ele está.',
    });
    return a;
  }

  const d7 = r.retencaoD7;
  if (d7 && d7.base >= MIN_BASE_RETENCAO && d7.taxa < RETENCAO_D7_BAIXA) {
    a.push({
      tom: 'problema',
      titulo: `${pc(1 - d7.taxa)} dos novos membros saem em até 7 dias`,
      texto: 'O grupo recebe gente, mas não segura. Vale testar uma mensagem de boas-vindas logo na entrada, um ritmo de ofertas que não canse e ver se o anúncio atrai quem realmente quer ofertas.',
    });
  } else if (d7 && d7.base >= MIN_BASE_RETENCAO) {
    a.push({ tom: 'ok', titulo: `${pc(d7.taxa)} dos novos ficam pelo menos 7 dias`, texto: 'Os novos membros estão ficando. Mantenha o ritmo de postagem que você está usando.' });
  } else if (d7) {
    a.push({ tom: 'info', titulo: 'Poucos dados para medir a retenção', texto: `Só ${d7.base} pessoas entraram há mais de 7 dias. Com menos de ${MIN_BASE_RETENCAO}, a porcentagem muda muito de um dia para o outro.` });
  }

  const inicio = baseInicial(r);
  if (r.saidas >= 5 && r.saidas >= r.entradas) {
    a.push({
      tom: 'atencao',
      titulo: `O grupo está só trocando de gente: ${r.entradas} entraram e ${r.saidas} saíram`,
      texto:
        inicio !== null && inicio > 0 && r.saidas > inicio
          ? 'As saídas passam do tamanho que o grupo tinha no começo. Ou seja, muita gente que entrou no período também saiu. A evasão mostra 100% porque a conta não passa disso.'
          : 'O tamanho do grupo ficou parado ou caiu. Atrair mais gente não adianta enquanto a mesma quantidade sai.',
    });
  } else if (r.saldo > 0) {
    a.push({ tom: 'ok', titulo: `O grupo cresceu ${r.saldo} no período`, texto: `Entraram ${r.entradas} e saíram ${r.saidas}.` });
  }

  if (!r.retencaoD30) {
    a.push({
      tom: 'info',
      titulo: 'Retenção de 30 dias ainda sem dados',
      texto: 'Ela só aparece quando houver pessoas que entraram há mais de 30 dias e que o monitoramento viu entrar.',
    });
  }
  return a;
}
