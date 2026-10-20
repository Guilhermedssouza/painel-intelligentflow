// Sessão do navegador do Mercado Livre (cookie + X-Csrf-Token): ela EXPIRA, então o worker
//   - testa uma vez por dia (mesma chamada barata do "Testar de novo"),
//   - marca a credencial como erro e abre o aviso crítico `ml_sessao_expirada` (mesmo mecanismo do WhatsApp da 4A),
//   - e a rodada descarta só o Mercado Livre (motivo próprio no resumo), nunca aborta.
// Renovação é manual, pela tela Marketplaces.

import { abrirAlerta, resolverAlerta } from '../alertas';
import { credenciaisDaLoja, credencialMarketplace, registrarTesteMarketplace, type Db } from '../db';
import { log } from '../log';
import type { Adaptadores } from './registro';
import { abrirCredencial } from './rotas';
import { PREFIXO_SESSAO_EXPIRADA } from './mercadolivre';

export const CODIGO_ALERTA_ML_SESSAO = 'ml_sessao_expirada';
export const CODIGO_ALERTA_ML_RECUSADA = 'ml_credencial_recusada';

export const UM_DIA_MS = 24 * 60 * 60 * 1000;
/** Quanto esperar antes de testar de novo depois de uma falha de rede/limite (não conta como teste do dia). */
export const REPETIR_APOS_FALHA_TEMPORARIA_MS = 60 * 60 * 1000;
/** De quanto em quanto tempo o agendador olha se há teste vencido (o tick roda todo minuto). */
export const VARREDURA_MS = 10 * 60 * 1000;

export const ehMensagemSessaoExpirada = (m: string | null | undefined) => !!m && m.startsWith(PREFIXO_SESSAO_EXPIRADA);

/** O Mercado Livre da conta está em ERRO por sessão expirada? */
export async function sessaoMlExpirada(db: Db, contaId: string): Promise<boolean> {
  const salva = await credencialMarketplace(db, contaId, 'mercadolivre');
  return salva?.status === 'erro' && ehMensagemSessaoExpirada(salva.last_error);
}

/** Marca erro na credencial (a loja sai das rodadas) e abre o aviso crítico. */
export async function marcarFalhaMl(db: Db, contaId: string, mensagem: string, agoraIso: string): Promise<void> {
  const expirada = ehMensagemSessaoExpirada(mensagem);
  await registrarTesteMarketplace(db, contaId, 'mercadolivre', { ok: false, erro: mensagem, testadoEm: agoraIso, status: 'erro' });
  const criou = await abrirAlerta(
    db,
    contaId,
    {
      level: 'critico',
      code: expirada ? CODIGO_ALERTA_ML_SESSAO : CODIGO_ALERTA_ML_RECUSADA,
      message: expirada
        ? 'Sessão do Mercado Livre expirada: os links de afiliado dele não estão sendo gerados e a loja está fora das rodadas. Cole o cookie e o X-Csrf-Token de novo em Marketplaces.'
        : `Credencial do Mercado Livre recusada: ${mensagem}`,
      action_label: 'Renovar no Marketplaces',
      action_href: '/marketplaces',
    },
    agoraIso,
  );
  if (criou) log.aviso(`[mercadolivre] ${expirada ? 'sessão expirada' : 'credencial recusada'}: conta=${contaId} (aviso crítico aberto)`);
}

/** Credencial voltou a funcionar (teste ok ou colada de novo): fecha os avisos. */
export async function limparAvisosMl(db: Db, contaId: string, agoraIso: string): Promise<void> {
  await resolverAlerta(db, contaId, CODIGO_ALERTA_ML_SESSAO, agoraIso);
  await resolverAlerta(db, contaId, CODIGO_ALERTA_ML_RECUSADA, agoraIso);
}

export interface DepsTesteDiario {
  db: Db;
  chave: Buffer;
  adaptadores: Adaptadores;
  agora: () => number;
}

/**
 * Teste diário. Chamado a cada tick; só consulta o banco a cada VARREDURA_MS. Credencial 'conectado' sem teste há 24 h
 * é testada: sessão recusada → erro + aviso; ok → renova a data e fecha avisos; rede/limite → tenta de novo em 1 h.
 */
export function criarTesteDiarioMl(deps: DepsTesteDiario): () => Promise<void> {
  let ultimaVarredura = -Infinity;
  const proximaTentativa = new Map<string, number>();
  return async () => {
    const adaptador = deps.adaptadores.mercadolivre;
    const agora = deps.agora();
    if (!adaptador || agora - ultimaVarredura < VARREDURA_MS) return;
    ultimaVarredura = agora;
    const iso = new Date(agora).toISOString();
    for (const c of await credenciaisDaLoja(deps.db, 'mercadolivre', 'conectado')) {
      try {
        if (c.last_test_at && agora - Date.parse(c.last_test_at) < UM_DIA_MS) continue;
        if ((proximaTentativa.get(c.account_id) ?? 0) > agora) continue;
        const salva = await credencialMarketplace(deps.db, c.account_id, 'mercadolivre');
        const segredo = abrirCredencial(deps.chave, c.account_id, 'mercadolivre', salva);
        const valido = salva && segredo ? adaptador.validar({ ...salva.publicos, ...segredo }) : null;
        if (!valido?.ok) {
          await marcarFalhaMl(deps.db, c.account_id, 'Não consegui abrir a credencial salva (a chave do servidor mudou?). Configure de novo.', iso);
          continue;
        }
        const teste = await adaptador.testCredentials(valido.credencial);
        if (teste.ok) {
          await registrarTesteMarketplace(deps.db, c.account_id, 'mercadolivre', { ok: true, erro: null, testadoEm: iso, status: 'conectado' });
          await limparAvisosMl(deps.db, c.account_id, iso);
          proximaTentativa.delete(c.account_id);
        } else if (teste.tipo === 'credencial') {
          await marcarFalhaMl(deps.db, c.account_id, teste.mensagem, iso);
        } else {
          log.aviso(`[mercadolivre] teste diário sem resposta útil: conta=${c.account_id} (nova tentativa em 1 h)`);
          proximaTentativa.set(c.account_id, agora + REPETIR_APOS_FALHA_TEMPORARIA_MS);
        }
      } catch (e) {
        log.erro(`[mercadolivre] teste diário: conta=${c.account_id}: ${(e as Error).message}`);
      }
    }
  };
}
