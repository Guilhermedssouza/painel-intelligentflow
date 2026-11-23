// Custo fixo, margem por plano e capacidade da VPS (decisão de 23/11/2026). Puro, em centavos inteiros.
//
// Premissas (todas editáveis na tela do Admin; nada aqui é medição exata):
//  * A capacidade é limitada pelas rodadas simultâneas do worker (RODADAS_SIMULTANEAS = 4), não pela RAM da VPS: em 23/11 o painel
//    inteiro usava ~340 MiB e quase 0% de CPU.
//  * O consumo de cada conta é uma estimativa PARA CIMA: horas de "espaço de rodada" por dia = base (conta de 3 grupos) + um
//    acréscimo por grupo extra do limite do plano. A conta do Roberto, com 15 grupos, usa 0,47 h/dia medido.
//  * O imposto é informado pelo dono (regime ainda não definido): sem ele a margem sai "antes do imposto".

export interface PlanoCusto {
  id: string;
  nome: string;
  /** Preço mensal em centavos. */
  precoCentavos: number;
  maxGrupos: number;
  /** Fatia deste plano no mix de contas, de 0 a 100 (as fatias são normalizadas, não precisam somar 100). */
  fatiaMix: number;
}

export interface ParamsCusto {
  cotacaoDolar: number;
  supabaseUsd: number;
  vpsCentavos: number;
  hostgatorCentavos: number;
  outrosCentavos: number;
  kiwifyPercent: number;
  kiwifyFixaCentavos: number;
  /** % de imposto sobre o preço bruto da venda; null = ainda não informado. */
  impostoPercent: number | null;
  rodadasSimultaneas: number;
  /** Fração do tempo que os espaços de rodada podem ser usados de verdade (0 a 1). */
  aproveitamento: number;
  horasBasePorDia: number;
  gruposBase: number;
  horasPorGrupoExtra: number;
  planos: PlanoCusto[];
}

export const PARAMS_CUSTO_PADRAO: ParamsCusto = {
  cotacaoDolar: 6.15,
  supabaseUsd: 25,
  vpsCentavos: 15999, // R$ 1.919,88 por 12 meses, sem impostos (hPanel, 23/11/2026)
  hostgatorCentavos: 2500, // a confirmar na fatura
  outrosCentavos: 0,
  kiwifyPercent: 8.99, // Financeiro > Taxas e Prazos da conta, 23/11/2026
  kiwifyFixaCentavos: 249,
  impostoPercent: null,
  rodadasSimultaneas: 4,
  aproveitamento: 0.7,
  horasBasePorDia: 2,
  gruposBase: 3,
  horasPorGrupoExtra: 0.15,
  planos: [
    { id: 'basico', nome: 'Básico', precoCentavos: 2700, maxGrupos: 3, fatiaMix: 60 },
    { id: 'profissional', nome: 'Profissional', precoCentavos: 5700, maxGrupos: 10, fatiaMix: 30 },
    { id: 'premium', nome: 'Premium', precoCentavos: 9700, maxGrupos: 30, fatiaMix: 10 },
  ],
};

const HORAS_DO_DIA = 24;

function naoNegativo(n: number): number {
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Soma dos custos fixos do mês, em centavos (Supabase convertido pela cotação). */
export function custoFixoMensalCentavos(p: ParamsCusto): number {
  const supabase = Math.round(naoNegativo(p.supabaseUsd) * naoNegativo(p.cotacaoDolar) * 100);
  return supabase + Math.round(naoNegativo(p.vpsCentavos)) + Math.round(naoNegativo(p.hostgatorCentavos)) + Math.round(naoNegativo(p.outrosCentavos));
}

export interface LiquidoVenda {
  taxaKiwifyCentavos: number;
  impostoCentavos: number | null;
  /** Quanto sobra da venda: preço − Kiwify − imposto (imposto 0 quando ainda não informado, veja `antesDoImposto`). */
  liquidoCentavos: number;
  antesDoImposto: boolean;
}

/** Líquido de uma venda de um plano. Arredonda cada taxa ao centavo. */
export function liquidoPorVenda(plano: PlanoCusto, p: ParamsCusto): LiquidoVenda {
  const preco = Math.max(0, Math.round(plano.precoCentavos));
  if (preco === 0) return { taxaKiwifyCentavos: 0, impostoCentavos: p.impostoPercent === null ? null : 0, liquidoCentavos: 0, antesDoImposto: p.impostoPercent === null };
  const taxa = Math.round((preco * naoNegativo(p.kiwifyPercent)) / 100) + Math.round(naoNegativo(p.kiwifyFixaCentavos));
  const imposto = p.impostoPercent === null ? null : Math.round((preco * naoNegativo(p.impostoPercent)) / 100);
  return {
    taxaKiwifyCentavos: taxa,
    impostoCentavos: imposto,
    liquidoCentavos: preco - taxa - (imposto ?? 0),
    antesDoImposto: p.impostoPercent === null,
  };
}

/** Horas de espaço de rodada que uma conta do plano consome por dia (estimativa para cima). */
export function horasPorContaDia(plano: PlanoCusto, p: ParamsCusto): number {
  const extra = Math.max(0, plano.maxGrupos - naoNegativo(p.gruposBase));
  return naoNegativo(p.horasBasePorDia) + extra * naoNegativo(p.horasPorGrupoExtra);
}

/** Horas por dia realmente utilizáveis: espaços × 24 h × aproveitamento. */
export function horasUteisPorDia(p: ParamsCusto): number {
  const aprov = Math.min(1, naoNegativo(p.aproveitamento));
  return naoNegativo(p.rodadasSimultaneas) * HORAS_DO_DIA * aprov;
}

/** Fatias do mix normalizadas para somar 1. Todas zero → mix igual entre os planos. */
export function fatiasNormalizadas(planos: PlanoCusto[]): number[] {
  if (planos.length === 0) return [];
  const brutas = planos.map((pl) => naoNegativo(pl.fatiaMix));
  const soma = brutas.reduce((a, b) => a + b, 0);
  return soma === 0 ? planos.map(() => 1 / planos.length) : brutas.map((b) => b / soma);
}

export interface CapacidadePlano {
  id: string;
  nome: string;
  horasPorConta: number;
  /** Quantas contas SÓ desse plano cabem (arredondado para baixo). */
  contasSoDestePlano: number;
  liquidoCentavos: number;
}

export interface ResultadoCusto {
  custoFixoCentavos: number;
  horasUteis: number;
  planos: CapacidadePlano[];
  /** Horas por dia de uma conta média do mix. */
  horasPorContaMedia: number;
  /** Quantas contas cabem no mix informado (arredondado para baixo). */
  contasNoMix: number;
  /** Líquido médio por conta no mix, em centavos; já sem imposto quando informado. */
  liquidoMedioCentavos: number;
  /** Contas pagantes para cobrir o custo fixo (arredondado para cima); null se o líquido médio não é positivo. */
  contasParaEquilibrio: number | null;
  /** Com `contasNoMix` contas: custo fixo por conta e lucro mensal. */
  custoPorContaNoLimiteCentavos: number | null;
  lucroNoLimiteCentavos: number;
  antesDoImposto: boolean;
  /** true se o ponto de equilíbrio passa da capacidade do mix: não fecha sem aumentar a capacidade ou o preço. */
  equilibrioAcimaDaCapacidade: boolean;
}

export function calcularCusto(p: ParamsCusto): ResultadoCusto {
  const fixo = custoFixoMensalCentavos(p);
  const horasUteis = horasUteisPorDia(p);
  const fatias = fatiasNormalizadas(p.planos);
  const liquidos = p.planos.map((pl) => liquidoPorVenda(pl, p));

  const planos: CapacidadePlano[] = p.planos.map((pl, i) => {
    const h = horasPorContaDia(pl, p);
    return { id: pl.id, nome: pl.nome, horasPorConta: h, contasSoDestePlano: h > 0 ? Math.floor(horasUteis / h) : 0, liquidoCentavos: liquidos[i]!.liquidoCentavos };
  });

  const horasMedia = planos.reduce((s, pl, i) => s + pl.horasPorConta * fatias[i]!, 0);
  const liquidoMedio = Math.round(planos.reduce((s, pl, i) => s + pl.liquidoCentavos * fatias[i]!, 0));
  const contasNoMix = horasMedia > 0 ? Math.floor(horasUteis / horasMedia) : 0;
  const equilibrio = liquidoMedio > 0 ? Math.ceil(fixo / liquidoMedio) : null;

  return {
    custoFixoCentavos: fixo,
    horasUteis,
    planos,
    horasPorContaMedia: horasMedia,
    contasNoMix,
    liquidoMedioCentavos: liquidoMedio,
    contasParaEquilibrio: equilibrio,
    custoPorContaNoLimiteCentavos: contasNoMix > 0 ? Math.round(fixo / contasNoMix) : null,
    lucroNoLimiteCentavos: contasNoMix * liquidoMedio - fixo,
    antesDoImposto: p.impostoPercent === null,
    equilibrioAcimaDaCapacidade: equilibrio !== null && equilibrio > contasNoMix,
  };
}

/** Custo fixo dividido entre `contas` contas (para a tabela "custo por conta"); null sem contas. */
export function custoPorConta(custoFixoCentavos: number, contas: number): number | null {
  return contas > 0 ? Math.round(custoFixoCentavos / contas) : null;
}
