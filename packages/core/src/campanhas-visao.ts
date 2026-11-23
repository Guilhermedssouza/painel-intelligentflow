// Visão da campanha para quem não é técnico: status, funil e diagnóstico em português simples.
// Tudo puro e testado. Não inventa número: só compara o que já foi medido e diz onde a conta não fecha.
import { formatarCentavos, type ResumoCampanha } from './campanhas';

export type StatusCampanha = 'agendada' | 'rodando' | 'encerrada';

/** `hoje` e as datas são 'AAAA-MM-DD' de Brasília (comparação de texto é correta nesse formato). */
export function statusCampanha(c: { starts_on: string; ends_on: string }, hoje: string): StatusCampanha {
  if (hoje < c.starts_on) return 'agendada';
  if (hoje > c.ends_on) return 'encerrada';
  return 'rodando';
}

export interface EtapaFunil {
  id: 'visitas' | 'botao' | 'entradas';
  rotulo: string;
  valor: number;
  /** % em relação à etapa anterior (null na primeira ou quando a anterior é 0). Uma casa decimal. */
  taxaDaAnterior: number | null;
}

const pct = (parte: number, todo: number): number | null => (todo > 0 ? Math.round((parte / todo) * 1000) / 10 : null);

/** Funil visitas → cliques no botão → entradas. Link excluído (visitas null) = sem funil. */
export function funilCampanha(r: Pick<ResumoCampanha, 'visitas' | 'botao' | 'entradas'>): EtapaFunil[] {
  if (r.visitas === null || r.botao === null) return [];
  return [
    { id: 'visitas', rotulo: 'Visitaram o link', valor: r.visitas, taxaDaAnterior: null },
    { id: 'botao', rotulo: 'Clicaram no botão', valor: r.botao, taxaDaAnterior: pct(r.botao, r.visitas) },
    { id: 'entradas', rotulo: 'Entraram no grupo', valor: r.entradas, taxaDaAnterior: pct(r.entradas, r.botao) },
  ];
}

export type Tom = 'ok' | 'atencao' | 'problema' | 'info';
export interface Achado {
  tom: Tom;
  titulo: string;
  texto: string;
}

/** Volume mínimo para comentar uma taxa: com poucas visitas a porcentagem é ruído. */
export const MIN_VISITAS_PARA_TAXA = 50;
/** Referência de bolso, não regra: abaixo disso a página ponte está perdendo a maior parte da gente. */
export const TAXA_BOTAO_BAIXA = 10;

/**
 * O que olhar primeiro, na ordem de importância. `grupos` = quantos grupos a campanha mede; `semMonitoramento` = quantos
 * deles não têm nenhum evento registrado (o painel já calcula isso em `monitoramento_incompleto`).
 */
export function diagnosticoCampanha(
  r: ResumoCampanha,
  ctx: { status: StatusCampanha; grupos: number; semMonitoramento: number },
): Achado[] {
  const a: Achado[] = [];
  if (r.visitas === null) {
    a.push({ tom: 'problema', titulo: 'O link desta campanha foi excluído', texto: 'Sem o link não dá para contar visitas nem cliques. Edite a campanha e escolha outro link.' });
    return a;
  }
  if (r.visitas === 0 && r.entradas > 0 && ctx.status !== 'agendada') {
    a.push({
      tom: 'info',
      titulo: 'Este link não recebeu visitas no período',
      texto: 'As entradas contadas vieram do grupo, não deste link: de indicação, de outro link ou de outra campanha. Não dá para atribuí-las ao anúncio por aqui.',
    });
  }
  if (ctx.grupos === 0) {
    a.push({ tom: 'problema', titulo: 'Nenhum grupo marcado', texto: 'Sem grupo, as entradas ficam sempre em zero. Edite a campanha e marque o grupo que o link abre.' });
  }
  if (ctx.semMonitoramento > 0) {
    a.push({
      tom: 'atencao',
      titulo: 'O Monitoramento não está vendo o grupo',
      texto: 'Se o grupo é de outra conta ou o WhatsApp não estava conectado, as entradas não aparecem aqui. Confira em Monitoramento antes de confiar no custo por entrada.',
    });
  }
  if (r.gasto_centavos === 0 && ctx.status !== 'agendada') {
    a.push({ tom: 'atencao', titulo: 'Falta lançar o gasto', texto: 'Copie o valor do Gerenciador de Anúncios e lance aqui. Sem ele não existe custo por entrada.' });
  }
  if (r.visitas >= MIN_VISITAS_PARA_TAXA && r.botao !== null) {
    const taxa = pct(r.botao, r.visitas) ?? 0;
    if (taxa < TAXA_BOTAO_BAIXA) {
      a.push({
        tom: 'problema',
        titulo: `Só ${taxa.toString().replace('.', ',')}% de quem visita clica no botão`,
        texto: 'O anúncio traz gente, mas a página do link não convence. Teste um destino direto ao convite do grupo ou reescreva a página.',
      });
    }
  }
  if (r.botao !== null && r.botao >= 5 && r.entradas === 0 && ctx.semMonitoramento === 0 && ctx.grupos > 0) {
    a.push({ tom: 'atencao', titulo: 'Teve clique no botão e nenhuma entrada', texto: 'Confira se o grupo marcado é o mesmo que o convite abre.' });
  }
  if (r.custo_por_entrada_centavos !== null) {
    a.push({
      tom: 'info',
      titulo: `Cada entrada custou cerca de ${formatarCentavos(r.custo_por_entrada_centavos)}`,
      texto: 'É o gasto dividido por todas as entradas do grupo no período, inclusive as que não vieram do anúncio. O real é igual ou maior.',
    });
  }
  if (a.length === 0 && ctx.status === 'rodando') a.push({ tom: 'ok', titulo: 'Nada fora do normal', texto: 'Os números estão chegando. Volte amanhã para comparar com hoje.' });
  return a;
}
