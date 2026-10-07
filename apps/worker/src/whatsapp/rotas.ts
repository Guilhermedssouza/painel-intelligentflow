// Rotas autenticadas do WhatsApp (Canais > WhatsApp). A conta vem SEMPRE de contaDaRequisicao(c)
// e a instância usada é SEMPRE a da linha channel_whatsapp dessa conta: não existe parâmetro de
// instância vindo do painel. Assim a conta B não tem como gerar QR, listar grupos nem enviar pela
// instância da conta A.

import { Hono, type Context } from 'hono';
import { renderizar, templatePronto } from '@intelligentflow/core';
import { contaDaRequisicao, type ComConta } from '../conta';
import { cifrar, decifrar } from '../cripto';
import {
  atualizarStatusWa,
  canalWhatsapp,
  desativarDestino,
  destino as buscarDestino,
  destinosWhatsapp,
  salvarDestinoWhatsapp,
  salvarSegredoWa,
  type CanalWhatsapp,
  type Db,
} from '../db';
import { gerarSegredo } from '../telegram/segredo';
import { LimiteTeste, OFERTA_TESTE } from '../telegram/teste';
import { ErroEvolution, traduzirErroEvolution, type ApiEvolution, type QrEvolution, type WebhookInstancia } from './evolution';
import { mapearEstado } from './eventos';
import type { CacheQr } from './qr';
import { contextoSegredoWa } from './webhook';

export interface DepsWhatsapp {
  db: Db;
  /** undefined = EVOLUTION_URL / EVOLUTION_API_KEY não configuradas no worker. */
  evolution?: ApiEvolution;
  chave: Buffer;
  /** Base do webhook na rede interna, ex.: http://if-worker:3000 */
  urlWebhook: string;
  qrs: CacheQr;
  /** Compartilhado com o Telegram: 1 teste a cada 10 s por conta, somando os dois canais. */
  limiteTeste: LimiteTeste;
  /** 1 entrada por convite a cada 60 s por conta. */
  limiteConvite: LimiteTeste;
  agora: () => number;
  /** Espera entre tentativas (o teste troca por uma que não espera). */
  esperar?: (ms: number) => Promise<void>;
}

/** Número para o código de pareamento: só dígitos, DDI 55 + DDD + 8 ou 9 dígitos. */
export function normalizarNumeroBr(entrada: unknown): string | null {
  if (typeof entrada !== 'string') return null;
  const n = entrada.replace(/\D/g, '');
  return /^55[1-9][0-9]\d{8,9}$/.test(n) ? n : null;
}

/** Link de convite ("https://chat.whatsapp.com/XXXX") ou o código puro → código (22 caracteres, como a Evolution exige). */
export function extrairCodigoConvite(entrada: unknown): string | null {
  if (typeof entrada !== 'string') return null;
  const s = entrada.trim();
  const m = /^(?:https?:\/\/)?(?:www\.)?chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9]{22})\/?(?:[?#].*)?$/.exec(s) ?? /^([A-Za-z0-9]{22})$/.exec(s);
  return m ? m[1]! : null;
}

/** Mensagem de teste no template Padrão, na marcação do WhatsApp. */
export function mensagemDeTesteWhatsApp(): string {
  const r = renderizar({ template: templatePronto('padrao_if').template, oferta: OFERTA_TESTE, canal: 'whatsapp', semente: 'teste' });
  return `🧪 *Mensagem de teste do IntelligentFlow* (pode apagar)\n\n${r.texto}`;
}

const esperarPadrao = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function rotasWhatsapp(deps: DepsWhatsapp): Hono<ComConta> {
  const app = new Hono<ComConta>();
  const esperar = deps.esperar ?? esperarPadrao;

  type Ctx = Context<ComConta>;
  type Preparo = { contaId: string; canal: CanalWhatsapp; api: ApiEvolution } | Response;

  /** Conta + canal + cliente da Evolution, ou a resposta de erro pronta. */
  async function preparar(c: Ctx): Promise<Preparo> {
    const contaId = contaDaRequisicao(c);
    if (!deps.evolution) {
      return c.json({ ok: false, erro: 'O WhatsApp ainda não foi configurado no worker (EVOLUTION_URL / EVOLUTION_API_KEY).' }, 503);
    }
    const canal = await canalWhatsapp(deps.db, contaId);
    if (!canal) return c.json({ ok: false, erro: 'Esta conta não tem instância de WhatsApp cadastrada.' }, 409);
    return { contaId, canal, api: deps.evolution };
  }

  /** Segredo do webhook da conta (gera e grava cifrado na primeira vez, ou se `novo`). */
  async function webhookDaConta(contaId: string, canal: CanalWhatsapp, novo = false): Promise<WebhookInstancia> {
    let segredo: string | null = null;
    if (canal.segredo && !novo) {
      try {
        segredo = decifrar(canal.segredo, deps.chave, contextoSegredoWa(contaId));
      } catch {
        segredo = null; // CREDENTIALS_KEY trocada: gera outro
      }
    }
    if (!segredo) {
      segredo = gerarSegredo();
      // Grava ANTES de mandar para a Evolution: o primeiro evento já precisa conferir.
      await salvarSegredoWa(deps.db, contaId, cifrar(segredo, deps.chave, contextoSegredoWa(contaId)));
    }
    return { url: `${deps.urlWebhook}/wa/webhook/${contaId}`, segredo };
  }

  function guardarQr(contaId: string, qr: QrEvolution | null) {
    if (qr && (qr.base64 || qr.pairingCode)) deps.qrs.guardar(contaId, qr, deps.agora());
  }

  /** Cria a instância; "nome em uso" logo depois de apagar (a Evolution remove em segundo plano) → tenta de novo. */
  async function criar(api: ApiEvolution, canal: CanalWhatsapp, webhook: WebhookInstancia, numero?: string, aposApagar = false) {
    for (let tentativa = 0; ; tentativa++) {
      const r = await api.criarInstancia(canal.instancia, webhook, numero);
      if (!r.jaExistia || !aposApagar || tentativa >= 5) return r;
      await esperar(1500);
    }
  }

  function erroEvolution(c: Ctx, e: unknown) {
    if (e instanceof ErroEvolution) return c.json({ ok: false, erro: traduzirErroEvolution(e) }, 502);
    throw e;
  }

  function respostaQr(contaId: string, status: string) {
    const qr = deps.qrs.ler(contaId, deps.agora());
    return { status, qr: qr ? { base64: qr.base64, codigo: qr.pairingCode } : null };
  }

  // Estado atual (o painel consulta a cada poucos segundos enquanto não conecta).
  app.post('/wa/estado', async (c) => {
    const p = await preparar(c);
    if (p instanceof Response) return p;
    const { contaId, canal, api } = p;
    let estado: string | null;
    try {
      estado = await api.estado(canal.instancia);
    } catch (e) {
      if (!(e instanceof ErroEvolution)) throw e;
      return c.json({ ok: true, instancia: canal.instancia, existe: null, status: canal.status, telefone: canal.telefone, nome: canal.nome, foto: canal.foto, qr: null, aviso: traduzirErroEvolution(e) });
    }
    const status = mapearEstado(estado);
    if (status !== canal.status) await atualizarStatusWa(deps.db, contaId, { status });
    if (status !== 'conectando') deps.qrs.limpar(contaId);
    else if (!deps.qrs.ler(contaId, deps.agora())) {
      // Conectando sem QR guardado (worker reiniciou?): instance/connect devolve o QR atual sem mexer na sessão.
      const r = await api.conectar(canal.instancia).catch(() => null);
      if (r && 'qr' in r) guardarQr(contaId, r.qr);
    }
    return c.json({
      ok: true,
      instancia: canal.instancia,
      existe: estado !== null,
      telefone: status === 'conectado' ? canal.telefone : null,
      nome: status === 'conectado' ? canal.nome : null,
      foto: status === 'conectado' ? canal.foto : null,
      ...respostaQr(contaId, status),
    });
  });

  // Conectar: QR Code (padrão) ou código por número. Cria a instância sob demanda.
  app.post('/wa/conectar', async (c) => {
    const p = await preparar(c);
    if (p instanceof Response) return p;
    const { contaId, canal, api } = p;
    const corpo = (await c.req.json().catch(() => ({}))) as { modo?: unknown; numero?: unknown };
    const modo = corpo.modo === 'codigo' ? 'codigo' : 'qr';
    const numero = modo === 'codigo' ? normalizarNumeroBr(corpo.numero) : undefined;
    if (modo === 'codigo' && !numero) {
      return c.json({ ok: false, erro: 'Número inválido. Use DDI 55 + DDD + número, só dígitos (ex.: 5511987654321).' }, 400);
    }

    try {
      const estado = await api.estado(canal.instancia);
      if (estado === 'open') {
        await atualizarStatusWa(deps.db, contaId, { status: 'conectado' });
        return c.json({ ok: true, status: 'conectado', qr: null });
      }
      const webhook = await webhookDaConta(contaId, canal);
      deps.qrs.limpar(contaId);

      if (estado === null) {
        const r = await criar(api, canal, webhook, numero ?? undefined);
        if (r.jaExistia) {
          await api.configurarWebhook(canal.instancia, webhook);
          const x = await api.conectar(canal.instancia, numero ?? undefined);
          if ('qr' in x) guardarQr(contaId, x.qr);
        } else guardarQr(contaId, r.qr);
      } else if (modo === 'codigo' && estado === 'connecting') {
        // Já está gerando QR: a Evolution só pede o código de pareamento ao iniciar a sessão.
        // Recomeça a instância com o número (delete + create).
        await api.apagar(canal.instancia).catch(() => undefined);
        const r = await criar(api, canal, webhook, numero ?? undefined, true);
        guardarQr(contaId, r.qr);
      } else {
        // close (ou connecting no modo QR): garante o webhook e conecta.
        await api.configurarWebhook(canal.instancia, webhook);
        const x = await api.conectar(canal.instancia, numero ?? undefined);
        if ('qr' in x) guardarQr(contaId, x.qr);
      }
    } catch (e) {
      return erroEvolution(c, e);
    }
    await atualizarStatusWa(deps.db, contaId, { status: 'conectando' });
    return c.json({ ok: true, ...respostaQr(contaId, 'conectando') });
  });

  // Desconectar: logout. A instância e o registro ficam (reconecta com um QR novo).
  app.post('/wa/desconectar', async (c) => {
    const p = await preparar(c);
    if (p instanceof Response) return p;
    const { contaId, canal, api } = p;
    try {
      await api.logout(canal.instancia);
    } catch (e) {
      // "não está conectada" (400) ou instância inexistente (404): já está desconectado.
      if (!(e instanceof ErroEvolution) || (e.codigo !== 400 && e.codigo !== 404)) return erroEvolution(c, e);
    }
    deps.qrs.limpar(contaId);
    await atualizarStatusWa(deps.db, contaId, { status: 'desconectado' });
    return c.json({ ok: true, status: 'desconectado' });
  });

  // Recriar instância: logout + delete + create (segredo do webhook novo). O painel pede confirmação.
  app.post('/wa/recriar', async (c) => {
    const p = await preparar(c);
    if (p instanceof Response) return p;
    const { contaId, canal, api } = p;
    try {
      await api.logout(canal.instancia).catch(() => undefined);
      await api.apagar(canal.instancia).catch((e) => {
        if (!(e instanceof ErroEvolution) || e.codigo !== 404) throw e;
      });
      deps.qrs.limpar(contaId);
      const webhook = await webhookDaConta(contaId, canal, true);
      const r = await criar(api, canal, webhook, undefined, true);
      if (r.jaExistia) return c.json({ ok: false, erro: 'A Evolution ainda está apagando a instância antiga. Tente de novo em alguns segundos.' }, 409);
      guardarQr(contaId, r.qr);
    } catch (e) {
      return erroEvolution(c, e);
    }
    await atualizarStatusWa(deps.db, contaId, { status: 'conectando' });
    return c.json({ ok: true, ...respostaQr(contaId, 'conectando') });
  });

  async function exigirConectado(c: Ctx, api: ApiEvolution, canal: CanalWhatsapp): Promise<Response | null> {
    const estado = await api.estado(canal.instancia);
    if (estado === 'open') return null;
    return c.json({ ok: false, erro: 'Conecte o WhatsApp primeiro.' }, 400);
  }

  // Atualizar grupos: busca SEM participantes; grava nome, JID e tamanho; grupo que sumiu → inativo.
  app.post('/wa/grupos/atualizar', async (c) => {
    const p = await preparar(c);
    if (p instanceof Response) return p;
    const { contaId, canal, api } = p;
    try {
      const naoConectado = await exigirConectado(c, api, canal);
      if (naoConectado) return naoConectado;
      // Comunidade "mãe" não recebe mensagem: fica de fora (o grupo de avisos dela vem como grupo comum).
      const grupos = (await api.grupos(canal.instancia)).filter((g) => !g.isCommunity);
      const antes = await destinosWhatsapp(deps.db, contaId);
      const vistos = new Set<string>();
      let novos = 0;
      for (const g of grupos) {
        vistos.add(g.id);
        if (!antes.some((d) => d.external_id === g.id)) novos++;
        await salvarDestinoWhatsapp(deps.db, contaId, { jid: g.id, nome: g.subject, participantes: g.size });
      }
      let inativados = 0;
      for (const d of antes) {
        if (d.active && !vistos.has(d.external_id)) {
          await desativarDestino(deps.db, contaId, d.id);
          inativados++;
        }
      }
      return c.json({ ok: true, total: grupos.length, novos, inativados });
    } catch (e) {
      return erroEvolution(c, e);
    }
  });

  // Consultar convite (não entra): nome e tamanho para o painel confirmar.
  app.post('/wa/convite/consultar', async (c) => {
    const p = await preparar(c);
    if (p instanceof Response) return p;
    const { canal, api } = p;
    const corpo = (await c.req.json().catch(() => ({}))) as { link?: unknown };
    const codigo = extrairCodigoConvite(corpo.link);
    if (!codigo) return c.json({ ok: false, erro: 'Link de convite inválido. Ele é parecido com https://chat.whatsapp.com/AbCdEf…' }, 400);
    try {
      const naoConectado = await exigirConectado(c, api, canal);
      if (naoConectado) return naoConectado;
      const info = await api.infoConvite(canal.instancia, codigo);
      return c.json({ ok: true, codigo, nome: info.subject, participantes: info.size });
    } catch (e) {
      if (e instanceof ErroEvolution && e.codigo === 404) return c.json({ ok: false, erro: 'Convite inválido ou revogado.' }, 404);
      return erroEvolution(c, e);
    }
  });

  // Entrar pelo convite (depois da confirmação). No máximo 1 a cada 60 s por conta.
  app.post('/wa/convite/entrar', async (c) => {
    const p = await preparar(c);
    if (p instanceof Response) return p;
    const { contaId, canal, api } = p;
    const corpo = (await c.req.json().catch(() => ({}))) as { link?: unknown };
    const codigo = extrairCodigoConvite(corpo.link);
    if (!codigo) return c.json({ ok: false, erro: 'Link de convite inválido.' }, 400);
    try {
      const naoConectado = await exigirConectado(c, api, canal);
      if (naoConectado) return naoConectado;
      const info = await api.infoConvite(canal.instancia, codigo);
      const espera = deps.limiteConvite.tentar(contaId, deps.agora());
      if (espera > 0) {
        return c.json({ ok: false, erro: `Aguarde ${Math.ceil(espera / 1000)} s para entrar em outro grupo. Entrar em muitos grupos em sequência é sinal de banimento.` }, 429);
      }
      const r = await api.aceitarConvite(canal.instancia, codigo);
      const jid = r.groupJid ?? info.id;
      if (!jid) return c.json({ ok: false, erro: 'O WhatsApp não confirmou a entrada no grupo. Clique em Atualizar grupos.' }, 502);
      const d = await salvarDestinoWhatsapp(deps.db, contaId, { jid, nome: info.subject, participantes: info.size });
      return c.json({ ok: true, destino: d });
    } catch (e) {
      if (e instanceof ErroEvolution && e.codigo === 404) return c.json({ ok: false, erro: 'Não consegui entrar: convite inválido, revogado, ou o grupo exige aprovação do admin.' }, 404);
      return erroEvolution(c, e);
    }
  });

  // Mensagem de teste para 1 grupo WA (limite compartilhado com o Telegram).
  app.post('/wa/destinos/:id/teste', async (c) => {
    const p = await preparar(c);
    if (p instanceof Response) return p;
    const { contaId, canal, api } = p;
    const d = await buscarDestino(deps.db, contaId, c.req.param('id')).catch(() => null);
    if (!d || d.channel !== 'whatsapp') return c.json({ ok: false, erro: 'Grupo não encontrado.' }, 404);
    if (!d.active) return c.json({ ok: false, erro: 'Esse grupo está inativo. Clique em Atualizar grupos.' }, 400);
    const espera = deps.limiteTeste.tentar(contaId, deps.agora());
    if (espera > 0) return c.json({ ok: false, erro: `Aguarde ${Math.ceil(espera / 1000)} s para enviar outro teste.` }, 429);
    try {
      await api.enviarTexto(canal.instancia, d.external_id, mensagemDeTesteWhatsApp());
    } catch (e) {
      return erroEvolution(c, e);
    }
    return c.json({ ok: true });
  });

  return app;
}
