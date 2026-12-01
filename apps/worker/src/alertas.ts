// Avisos (tabela alerts). Um aviso ABERTO por código e conta (índice único alerts_abertos, 0001): abrir de novo o
// mesmo código não duplica. Toda função recebe `contaId` e filtra por account_id.

import { checar, UNICO_VIOLADO, type Db } from './db';

export interface NovoAlerta {
  level: 'critico' | 'atencao' | 'info';
  code: string;
  message: string;
  action_label?: string;
  action_href?: string;
}

/** Códigos de todos os alertas abertos (resolved_at IS NULL) da conta. */
export async function alertasAbertos(db: Db, contaId: string): Promise<Set<string>> {
  const r = checar(await db.from('alerts').select('code').eq('account_id', contaId).is('resolved_at', null).limit(500)) as { code: string }[];
  return new Set(r.map((a) => a.code));
}

/** Abre o aviso se não houver um aberto com o mesmo código. Devolve true se criou. */
export async function abrirAlerta(db: Db, contaId: string, a: NovoAlerta, agoraIso: string): Promise<boolean> {
  const aberto = checar(await db.from('alerts').select('id').eq('account_id', contaId).eq('code', a.code).is('resolved_at', null).limit(1)) as unknown[];
  if (aberto.length) return false;
  const r = await db.from('alerts').insert({ account_id: contaId, ...a, created_at: agoraIso });
  if (r.error?.code === UNICO_VIOLADO) return false;
  checar(r);
  return true;
}

/** Resolve o aviso aberto com o código (ex.: WhatsApp voltou). */
export async function resolverAlerta(db: Db, contaId: string, code: string, agoraIso: string): Promise<void> {
  checar(await db.from('alerts').update({ resolved_at: agoraIso }).eq('account_id', contaId).eq('code', code).is('resolved_at', null));
}
