import type { LinhaGrupo, Marketplace } from '@intelligentflow/core';
import { inicioDoDiaBrasilia } from '@/lib/datas';
import { supabase } from '@/lib/supabase';

export interface DestinoLinha {
  id: string;
  channel: 'whatsapp' | 'telegram';
  name: string | null;
  external_id: string;
  participants: number | null;
  active: boolean;
  is_admin: boolean | null;
}

export interface DadosGrupos {
  grupos: LinhaGrupo[];
  /** group_id → ids dos destinos ligados */
  ligacoes: Record<string, string[]>;
  destinos: DestinoLinha[];
  /** Lojas com credencial 'conectado' (view marketplace_status). */
  lojasConectadas: Marketplace[];
  /** group_id → itens enviados hoje (Brasília) */
  enviadosHoje: Record<string, number>;
  telegramConectado: boolean;
  whatsappConectado: boolean;
}

/** Leitura direta pelo Supabase (RLS filtra pela conta). A gravação de grupos passa só pelo worker. */
export async function carregarGrupos(): Promise<DadosGrupos> {
  const desde = inicioDoDiaBrasilia();
  const [g, l, d, m, e, tg, wa] = await Promise.all([
    supabase.from('dispatch_groups').select('*').order('created_at', { ascending: false }),
    supabase.from('dispatch_group_destinations').select('group_id, destination_id'),
    supabase.from('destinations').select('id, channel, name, external_id, participants, active, is_admin').order('name'),
    supabase.from('marketplace_status').select('marketplace, status, configured'),
    supabase.from('queue_items').select('group_id').eq('status', 'enviado').gte('sent_at', desde),
    supabase.from('channel_telegram').select('status, bot_username').maybeSingle(),
    supabase.from('channel_whatsapp').select('status').maybeSingle(),
  ]);
  for (const r of [g, l, d, m, e]) if (r.error) throw new Error(r.error.message);

  const ligacoes: Record<string, string[]> = {};
  for (const x of (l.data ?? []) as { group_id: string; destination_id: string }[]) (ligacoes[x.group_id] ??= []).push(x.destination_id);
  const enviadosHoje: Record<string, number> = {};
  for (const x of (e.data ?? []) as { group_id: string }[]) enviadosHoje[x.group_id] = (enviadosHoje[x.group_id] ?? 0) + 1;

  return {
    grupos: (g.data ?? []) as LinhaGrupo[],
    ligacoes,
    destinos: (d.data ?? []) as DestinoLinha[],
    lojasConectadas: ((m.data ?? []) as { marketplace: Marketplace; status: string; configured: boolean }[])
      .filter((x) => x.configured && x.status === 'conectado')
      .map((x) => x.marketplace),
    enviadosHoje,
    telegramConectado: (tg.data as { status?: string; bot_username?: string | null } | null)?.status === 'conectado',
    whatsappConectado: (wa.data as { status?: string } | null)?.status === 'conectado',
  };
}
