// Liga as peças das automações: executor da rodada, agendador (tick) e relógio (pg-boss ou memória).
// O relógio é plugado depois (index.ts), para o app e os testes funcionarem sem banco Postgres direto.

import type { DepsEnvio } from '../envio/enviarItem';
import { log } from '../log';
import type { Adaptadores } from '../marketplaces/registro';
import { criarTesteDiarioMl } from '../marketplaces/sessaoMl';
import { iniciarTransmissoesVencidas, recuperarTransmissoes } from '../transmissao/servico';
import { iniciarConvitesDevidos } from '../convite/servico';
import { criarJobBonus } from '../bonus/job';
import { criarMonitoramento } from '../monitoramento/servico';
import { recuperarRodadas, tick, type PedidoRodada } from './agendador';
import { executarRodada, type GatilhoRodada, type ResultadoRodada } from './rodada';
import { esperarComParada, Paradas } from './paradas';

export interface ServicoAutomacoes {
  paradas: Paradas;
  rodar(contaId: string, automacaoId: string, gatilho: GatilhoRodada, programada?: number | null): Promise<ResultadoRodada>;
  tick(): Promise<{ enfileiradas: PedidoRodada[] }>;
  recuperar(): Promise<number>;
  /** Troca o destino das rodadas vencidas (pg-boss em produção). Padrão: roda direto em segundo plano. */
  usarFila(enfileirar: (p: PedidoRodada) => Promise<void>): void;
}

export function criarServicoAutomacoes(
  deps: DepsEnvio & { adaptadores: Adaptadores; esperarRodada?: (ms: number, sinal: AbortSignal) => Promise<void>; segundoPlano?: (p: Promise<unknown>) => void; timeoutMarketplaceMs?: number; intervaloColetaMlMs?: number; urlWebhookWa?: string; corteAvisosDiferenca?: boolean; corteColunas?: boolean; corteLeituraPorTick?: boolean },
): ServicoAutomacoes {
  const paradas = new Paradas();
  const depsRodada = { ...deps, paradas, esperarRodada: deps.esperarRodada ?? esperarComParada };
  const rodar = (contaId: string, automacaoId: string, gatilho: GatilhoRodada, programada: number | null = null) =>
    executarRodada(depsRodada, contaId, automacaoId, gatilho, programada);
  let enfileirar = async (p: PedidoRodada) => {
    const promessa = rodar(p.contaId, p.automacaoId, 'agenda', p.programada).catch((e) => log.erro(`[automacao] ${(e as Error).message}`));
    (deps.segundoPlano ?? ((x) => void x))(promessa);
  };
  const transmissoes = () =>
    iniciarTransmissoesVencidas({ db: deps.db, chave: deps.chave, chamarTelegram: deps.chamarTelegram, evolution: deps.evolution, agora: deps.agora, esperar: deps.esperar, segundoPlano: deps.segundoPlano });
  const convites = () => iniciarConvitesDevidos({ db: deps.db, evolution: deps.evolution, agora: deps.agora, esperar: deps.esperar, segundoPlano: deps.segundoPlano });
  const monitor = criarMonitoramento({ db: deps.db, evolution: deps.evolution, chave: deps.chave, urlWebhook: deps.urlWebhookWa, agora: deps.agora });
  const monitoramento = () => monitor.tick();
  const bonus = criarJobBonus({ db: deps.db, agora: deps.agora });
  const testeDiario = criarTesteDiarioMl({ db: deps.db, chave: deps.chave, adaptadores: deps.adaptadores, agora: deps.agora });
  return {
    paradas,
    rodar,
    tick: () => tick({ db: deps.db, agora: deps.agora, enfileirarRodada: (p) => enfileirar(p), testeDiario, transmissoes, convites, monitoramento, bonus, corteAvisosDiferenca: deps.corteAvisosDiferenca, corteColunas: deps.corteColunas, corteLeituraPorTick: deps.corteLeituraPorTick }),
    recuperar: async () => {
      await recuperarTransmissoes(deps.db, deps.agora()).catch((e) => log.erro(`[transmissao] recuperação falhou: ${(e as Error).message}`));
      return recuperarRodadas(deps.db, deps.agora());
    },
    usarFila: (f) => {
      enfileirar = f;
    },
  };
}
