// Convite Automático: posta a mensagem de convite nos grupos de WhatsApp marcados, com o link OFICIAL de convite de cada
// grupo (Evolution: GET /group/inviteCode, confirmado ao vivo em 26/10/2026; o número precisa ser admin do grupo).
// O tick do agendador chama `iniciarConvitesDevidos` a cada minuto: na hora marcada (Brasília), cada conta envia UMA vez
// por hora (a "vaga" AAAA-MM-DDTHH é reivindicada com troca condicional; dois ticks nunca enviam a mesma).

import { motivoSemDisparo } from '../assinatura';
import { linkConviteValido, montarMensagemConvite, vagaConvite, type ResultadoGrupoConvite } from '@intelligentflow/core';
import { checar, whatsappPorConta, type Db, type Destino } from '../db';
import { log } from '../log';
import { ErroEvolution, traduzirErroEvolution, type ApiEvolution } from '../whatsapp/evolution';

export interface DepsConvite {
  db: Db;
  evolution?: ApiEvolution;
  agora: () => number;
  /** Espera entre um grupo e o próximo (o teste troca por uma que só registra). */
  esperar: (ms: number) => Promise<void>;
  /** Onde a tarefa em segundo plano é registrada (o teste espera por ela). */
  segundoPlano?: (p: Promise<unknown>) => void;
}

export interface LinhaConvite {
  account_id: string;
  active: boolean;
  destination_ids: string[] | null;
  message: string;
  image_url: string | null;
  interval_seconds: number;
  hours: number[] | null;
  last_slot: string | null;
}

export const COLUNAS_CONVITE = 'account_id, active, destination_ids, message, image_url, interval_seconds, hours, last_slot, last_run_at, last_results';

/** Grupos de WhatsApp ATIVOS da conta. */
export async function gruposWhatsappAtivos(db: Db, contaId: string): Promise<Destino[]> {
  const r = await db
    .from('destinations')
    .select('id, channel, external_id, name, active')
    .eq('account_id', contaId)
    .eq('channel', 'whatsapp')
    .eq('active', true)
    .order('name');
  return checar(r) as Destino[];
}

export async function lerConvite(db: Db, contaId: string): Promise<LinhaConvite | null> {
  return checar(await db.from('invite_settings').select(COLUNAS_CONVITE).eq('account_id', contaId).maybeSingle()) as LinhaConvite | null;
}

async function gravarResultado(db: Db, contaId: string, resultados: ResultadoGrupoConvite[], agoraIso: string): Promise<void> {
  checar(await db.from('invite_settings').update({ last_results: resultados, last_run_at: agoraIso }).eq('account_id', contaId));
}

/** Envia o convite da conta agora (agendado ou "Enviar agora"). Grava o resultado de cada grupo. Nunca lança. */
export async function executarConvite(deps: DepsConvite, cfg: LinhaConvite): Promise<ResultadoGrupoConvite[]> {
  const contaId = cfg.account_id;
  const agoraIso = () => new Date(deps.agora()).toISOString();
  const resultados: ResultadoGrupoConvite[] = [];
  try {
    const wa = await whatsappPorConta(deps.db, contaId);
    const escolhidos = new Set(cfg.destination_ids ?? []);
    const grupos = (await gruposWhatsappAtivos(deps.db, contaId)).filter((g) => escolhidos.has(g.id));
    const motivoGeral = !deps.evolution
      ? 'WhatsApp não configurado no servidor.'
      : !wa || wa.status !== 'conectado'
        ? 'O WhatsApp está desconectado. Conecte em Canais.'
        : grupos.length === 0
          ? 'Nenhum dos grupos escolhidos está ativo.'
          : null;
    if (motivoGeral) {
      resultados.push({ destination_id: '', nome: '', ok: false, erro: motivoGeral, em: agoraIso() });
      await gravarResultado(deps.db, contaId, resultados, agoraIso()).catch(() => undefined);
      return resultados;
    }
    for (const [i, g] of grupos.entries()) {
      if (i > 0) await deps.esperar(cfg.interval_seconds * 1000);
      const nome = g.name ?? g.external_id;
      try {
        const link = linkConviteValido(await deps.evolution!.linkConvite(wa!.instancia, g.external_id));
        if (!link) {
          resultados.push({ destination_id: g.id, nome, ok: false, erro: 'O WhatsApp não devolveu o link de convite. O número do bot é admin desse grupo?', em: agoraIso() });
        } else {
          const texto = montarMensagemConvite(cfg.message, link);
          if (cfg.image_url) await deps.evolution!.enviarImagem(wa!.instancia, g.external_id, { url: cfg.image_url, legenda: texto });
          else await deps.evolution!.enviarTexto(wa!.instancia, g.external_id, texto, { previa: true });
          resultados.push({ destination_id: g.id, nome, ok: true, em: agoraIso() });
        }
      } catch (e) {
        const erro =
          e instanceof ErroEvolution
            ? /not-authorized|forbidden|admin/i.test(e.descricao)
              ? 'O número do bot não é admin desse grupo: sem isso o WhatsApp não entrega o link de convite.'
              : traduzirErroEvolution(e)
            : 'Erro inesperado ao enviar o convite (veja os logs do worker).';
        if (!(e instanceof ErroEvolution)) log.erro(`[convite] conta=${contaId} grupo=${g.id}: ${(e as Error).name}: ${(e as Error).message}`);
        resultados.push({ destination_id: g.id, nome, ok: false, erro, em: agoraIso() });
      }
      await gravarResultado(deps.db, contaId, resultados, agoraIso()).catch(() => undefined);
    }
  } catch (e) {
    log.erro(`[convite] conta=${contaId} falhou: ${(e as Error).name}: ${(e as Error).message}`);
    if (!resultados.length) resultados.push({ destination_id: '', nome: '', ok: false, erro: 'Erro inesperado no convite (veja os logs do worker).', em: agoraIso() });
  }
  await gravarResultado(deps.db, contaId, resultados, agoraIso()).catch(() => undefined);
  return resultados;
}

/**
 * Reivindica a vaga (hora marcada) da conta: grava last_slot = vaga só se ainda for diferente. Quem chegar primeiro leva.
 * last_slot é NOT NULL DEFAULT '' (0014), então o "diferente" funciona também na primeira vez.
 */
export async function reivindicarVaga(db: Db, contaId: string, vaga: string): Promise<boolean> {
  const r = await db.from('invite_settings').update({ last_slot: vaga }).eq('account_id', contaId).eq('active', true).neq('last_slot', vaga).select('account_id');
  return (checar(r) as unknown[]).length > 0;
}

/** Tick do agendador: contas com convite ligado e hora marcada agora → reivindica a vaga e envia em segundo plano. */
export async function iniciarConvitesDevidos(deps: DepsConvite): Promise<number> {
  const agora = deps.agora();
  const ligados = checar(await deps.db.from('invite_settings').select(COLUNAS_CONVITE).eq('active', true).limit(500)) as LinhaConvite[];
  let iniciados = 0;
  for (const cfg of ligados) {
    const vaga = vagaConvite(cfg.hours ?? [], agora);
    if (!vaga || cfg.last_slot === vaga) continue;
    // Conta suspensa ou com a assinatura bloqueada: o convite não sai e a vaga não é gasta (sai se a conta voltar na mesma hora).
    if ((await motivoSemDisparo(deps.db, cfg.account_id, agora).catch(() => 'bloqueada' as const)) !== null) continue;
    if (!(await reivindicarVaga(deps.db, cfg.account_id, vaga).catch(() => false))) continue;
    iniciados++;
    (deps.segundoPlano ?? ((p) => void p))(executarConvite(deps, cfg));
  }
  return iniciados;
}

