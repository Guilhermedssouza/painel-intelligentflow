import type { DadosConfigTetos, Marketplace, ModoAgenda } from '@intelligentflow/core';

export interface RodadaResumo {
  id: string;
  status: 'rodando' | 'concluida' | 'interrompida' | 'pausada' | 'fim_da_janela' | 'erro';
  started_at: string;
  finished_at: string | null;
  reason: string | null;
  trigger: 'agenda' | 'manual';
  fetched: number;
  queued: number;
  sent_tg: number;
  sent_wa: number;
  discarded: number;
  discards: { chave: string; rotulo: string; total: number }[];
  notes: string[];
  origins: string[];
}

export interface AutomacaoPainel {
  id: string;
  kind: 'grupo' | 'mix';
  group_id: string | null;
  mix_marketplaces: Marketplace[];
  dispatch_enabled: boolean;
  interval_min: number;
  window_start: string;
  window_end: string;
  items_per_round_tg: number;
  items_per_round_wa: number;
  gap_tg_min_s: number;
  gap_tg_max_s: number;
  gap_wa_min_s: number;
  gap_wa_max_s: number;
  send_whatsapp: boolean;
  next_cycle_at: string | null;
  last_dispatch_at: string | null;
  paused_reason: string | null;
  grupos: { id: string; name: string; marketplaces: Marketplace[]; peak_hours: number[]; geral: boolean; active: boolean }[];
  lojas: Marketplace[];
  previa: string;
  modo_agenda: ModoAgenda;
  aviso_horarios: string;
  em_andamento: boolean;
  ultima_rodada: RodadaResumo | null;
  conflitos: string[];
}

export interface PainelAutomacoes {
  agora: string;
  configuracoes: DadosConfigTetos & { paused_all: boolean; paused_all_at: string | null };
  automacoes: AutomacaoPainel[];
  destinos: { id: string; name: string; channel: 'telegram' | 'whatsapp'; active: boolean; hoje: number; teto_dia: number; ultima_hora: number; teto_hora: number }[];
  cards: { frescos: number; buscados_hoje: number; ultimo_disparo: string | null };
  aviso_whatsapp: string;
}

export const ROTULO_STATUS_RODADA: Record<RodadaResumo['status'], string> = {
  rodando: 'Rodando',
  concluida: 'Concluída',
  interrompida: 'Interrompida',
  pausada: 'Parada (pausa)',
  fim_da_janela: 'Parou no fim da janela',
  erro: 'Erro',
};

export const rotuloIntervalo = (min: number) => (min >= 60 ? `${min / 60}h` : `${min} min`);
