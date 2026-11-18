// Cliente da Evolution API v2.3.7 (self-hosted na VPS, rede interna if_internal).
// Rotas e formatos conferidos no código-fonte da tag 2.3.7 (src/api/routes/*.router.ts,
// src/api/controllers/instance.controller.ts, whatsapp.baileys.service.ts) e na doc v2
// (EvolutionAPI/docs-evolution, openapi-v2.json). Lista com links em docs/02-ARQUITETURA.md.
//
// A chave (AUTHENTICATION_API_KEY) vai no header "apikey". NUNCA logar a chave nem o corpo das respostas.

export class ErroEvolution extends Error {
  constructor(
    /** HTTP da Evolution. 0 = não conseguiu falar com a Evolution. */
    readonly codigo: number,
    readonly descricao: string,
  ) {
    super(`Evolution ${codigo}: ${descricao}`);
  }
}

/** QR / código de pareamento devolvido por instance/create e instance/connect. */
export interface QrEvolution {
  base64: string | null;
  pairingCode: string | null;
}

export type EstadoEvolution = 'open' | 'connecting' | 'close' | 'refused' | string;

export interface GrupoEvolution {
  id: string;
  subject: string;
  size: number | null;
  isCommunity?: boolean;
}

export interface ConviteEvolution {
  id: string | null;
  subject: string;
  size: number | null;
}

export interface WebhookInstancia {
  url: string;
  /** Vai no header x-if-webhook-secret de todo evento. */
  segredo: string;
}

export const HEADER_SEGREDO_WA = 'x-if-webhook-secret';
/**
 * Só o que o painel usa. Nada de MESSAGES_UPSERT (o número fica em muitos grupos).
 * GROUP_PARTICIPANTS_UPDATE: entradas e saídas dos grupos (Monitoramento). Poucos eventos (um por entrada/saída).
 */
export const EVENTOS_WEBHOOK = ['QRCODE_UPDATED', 'CONNECTION_UPDATE', 'GROUP_PARTICIPANTS_UPDATE'] as const;

export interface ApiEvolution {
  /** POST /instance/create. "Já existe" (403 "already in use") → { jaExistia: true }. */
  criarInstancia(nome: string, webhook: WebhookInstancia, numero?: string): Promise<{ jaExistia: boolean; qr: QrEvolution | null }>;
  /** POST /webhook/set/{instance} */
  configurarWebhook(nome: string, webhook: WebhookInstancia): Promise<void>;
  /** GET /instance/connect/{instance}[?number=] → QR (ou o estado, se já está conectada). */
  conectar(nome: string, numero?: string): Promise<{ estado: EstadoEvolution } | { qr: QrEvolution }>;
  /** GET /instance/connectionState/{instance}. Instância inexistente → null. */
  estado(nome: string): Promise<EstadoEvolution | null>;
  /** DELETE /instance/logout/{instance} */
  logout(nome: string): Promise<void>;
  /** DELETE /instance/delete/{instance} */
  apagar(nome: string): Promise<void>;
  /** GET /group/fetchAllGroups/{instance}?getParticipants=false */
  grupos(nome: string): Promise<GrupoEvolution[]>;
  /** GET /group/inviteInfo/{instance}?inviteCode= */
  infoConvite(nome: string, codigo: string): Promise<ConviteEvolution>;
  /** GET /group/acceptInviteCode/{instance}?inviteCode= */
  aceitarConvite(nome: string, codigo: string): Promise<{ groupJid: string | null }>;
  /** GET /group/findGroupInfos/{instance}?groupJid= → nº de participantes (Monitoramento). Grupo não encontrado → null. */
  infoGrupo(nome: string, groupJid: string): Promise<{ participantes: number } | null>;
  /** GET /group/inviteCode/{instance}?groupJid= → link oficial de convite (o número precisa ser admin do grupo). */
  linkConvite(nome: string, groupJid: string): Promise<string | null>;
  /** POST /message/sendText/{instance}. `previa`: o WhatsApp monta a prévia do primeiro link (padrão: sem prévia). */
  enviarTexto(nome: string, numero: string, texto: string, opcoes?: { previa?: boolean }): Promise<void>;
  /** POST /message/sendMedia/{instance}: imagem pela URL, com legenda (opcional). */
  enviarImagem(nome: string, numero: string, imagem: { url: string; legenda?: string }): Promise<{ id: string | null }>;
}

type Metodo = 'GET' | 'POST' | 'DELETE';

function mensagemDoErro(corpo: unknown, status: number): string {
  const c = corpo as { response?: { message?: unknown }; message?: unknown } | null;
  const m = c?.response?.message ?? c?.message;
  const texto = Array.isArray(m) ? m.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('; ') : m;
  return typeof texto === 'string' && texto ? texto.slice(0, 300) : `resposta inesperada (HTTP ${status})`;
}

function lerQr(v: unknown): QrEvolution | null {
  const q = v as { base64?: unknown; pairingCode?: unknown } | null | undefined;
  if (!q || typeof q !== 'object') return null;
  const base64 = typeof q.base64 === 'string' && q.base64 ? q.base64 : null;
  const pairingCode = typeof q.pairingCode === 'string' && q.pairingCode ? q.pairingCode : null;
  return base64 || pairingCode ? { base64, pairingCode } : null;
}

export function criarApiEvolution(opcoes: { url: string; apiKey: string; fetchFn?: typeof fetch }): ApiEvolution {
  const base = opcoes.url.replace(/\/+$/, '');
  const fetchFn = opcoes.fetchFn ?? fetch;

  async function chamar<T>(metodo: Metodo, caminho: string, corpo?: unknown, timeoutMs = 30_000): Promise<T> {
    let r: Response;
    try {
      r = await fetchFn(`${base}${caminho}`, {
        method: metodo,
        headers: { apikey: opcoes.apiKey, ...(corpo !== undefined ? { 'content-type': 'application/json' } : {}) },
        body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new ErroEvolution(0, 'Não consegui falar com a Evolution API. Ela está no ar?');
    }
    const json = (await r.json().catch(() => null)) as unknown;
    if (!r.ok) throw new ErroEvolution(r.status, mensagemDoErro(json, r.status));
    // instance/connect e restart devolvem 200 com { error: true, message } quando falham por dentro.
    const e = json as { error?: unknown; message?: unknown } | null;
    if (e && e.error === true) throw new ErroEvolution(500, mensagemDoErro(json, 500));
    return json as T;
  }

  const inst = (nome: string) => encodeURIComponent(nome);
  const webhookCorpo = (w: WebhookInstancia) => ({
    enabled: true,
    url: w.url,
    byEvents: false,
    base64: false,
    headers: { [HEADER_SEGREDO_WA]: w.segredo },
    events: [...EVENTOS_WEBHOOK],
  });

  return {
    async criarInstancia(nome, webhook, numero) {
      try {
        const r = await chamar<{ qrcode?: unknown }>(
          'POST',
          '/instance/create',
          {
            instanceName: nome,
            integration: 'WHATSAPP-BAILEYS',
            qrcode: true,
            ...(numero ? { number: numero } : {}),
            // Sem histórico, sem ler mensagens, sem ficar "online": o número só dispara em grupos.
            syncFullHistory: false,
            readMessages: false,
            readStatus: false,
            alwaysOnline: false,
            rejectCall: false,
            // groupsIgnore fica false: com true o Baileys também ignora os pedidos de reenvio vindos
            // dos grupos, e membro pode ficar com "Aguardando mensagem" nos nossos posts.
            groupsIgnore: false,
            webhook: webhookCorpo(webhook),
          },
          60_000,
        );
        return { jaExistia: false, qr: lerQr(r?.qrcode) };
      } catch (e) {
        if (e instanceof ErroEvolution && e.codigo === 403 && /already in use/i.test(e.descricao)) return { jaExistia: true, qr: null };
        throw e;
      }
    },

    async configurarWebhook(nome, webhook) {
      await chamar('POST', `/webhook/set/${inst(nome)}`, { webhook: webhookCorpo(webhook) });
    },

    async conectar(nome, numero) {
      const q = numero ? `?number=${encodeURIComponent(numero)}` : '';
      const r = await chamar<{ instance?: { state?: string }; base64?: unknown; pairingCode?: unknown }>(
        'GET',
        `/instance/connect/${inst(nome)}${q}`,
        undefined,
        30_000,
      );
      if (r?.instance?.state) return { estado: r.instance.state };
      return { qr: lerQr(r) ?? { base64: null, pairingCode: null } };
    },

    async estado(nome) {
      try {
        const r = await chamar<{ instance?: { state?: string } }>('GET', `/instance/connectionState/${inst(nome)}`);
        return r?.instance?.state ?? 'close';
      } catch (e) {
        if (e instanceof ErroEvolution && e.codigo === 404) return null;
        throw e;
      }
    },

    async logout(nome) {
      await chamar('DELETE', `/instance/logout/${inst(nome)}`);
    },

    async apagar(nome) {
      await chamar('DELETE', `/instance/delete/${inst(nome)}`);
    },

    async grupos(nome) {
      // Mesmo sem participantes na resposta, a Evolution busca todos os grupos e uma foto por grupo: é lento.
      const r = await chamar<unknown[]>('GET', `/group/fetchAllGroups/${inst(nome)}?getParticipants=false`, undefined, 180_000);
      if (!Array.isArray(r)) throw new ErroEvolution(502, 'lista de grupos em formato inesperado');
      return r
        .map((g) => g as { id?: unknown; subject?: unknown; size?: unknown; isCommunity?: unknown })
        .filter((g) => typeof g.id === 'string' && g.id.endsWith('@g.us'))
        .map((g) => ({
          id: g.id as string,
          subject: typeof g.subject === 'string' && g.subject ? g.subject : (g.id as string),
          size: typeof g.size === 'number' ? g.size : null,
          isCommunity: g.isCommunity === true,
        }));
    },

    async infoConvite(nome, codigo) {
      const r = await chamar<{ id?: unknown; subject?: unknown; size?: unknown; participants?: unknown }>(
        'GET',
        `/group/inviteInfo/${inst(nome)}?inviteCode=${encodeURIComponent(codigo)}`,
      );
      const size = typeof r?.size === 'number' ? r.size : Array.isArray(r?.participants) ? r.participants.length : null;
      return {
        id: typeof r?.id === 'string' ? r.id : null,
        subject: typeof r?.subject === 'string' && r.subject ? r.subject : 'Grupo sem nome',
        size,
      };
    },

    async aceitarConvite(nome, codigo) {
      const r = await chamar<{ groupJid?: unknown }>('GET', `/group/acceptInviteCode/${inst(nome)}?inviteCode=${encodeURIComponent(codigo)}`);
      return { groupJid: typeof r?.groupJid === 'string' ? r.groupJid : null };
    },

    async infoGrupo(nome, groupJid) {
      try {
        const r = await chamar<{ size?: unknown; participants?: unknown }>('GET', `/group/findGroupInfos/${inst(nome)}?groupJid=${encodeURIComponent(groupJid)}`);
        const n = typeof r?.size === 'number' ? r.size : Array.isArray(r?.participants) ? r.participants.length : null;
        return n !== null && Number.isInteger(n) && n >= 0 ? { participantes: n } : null;
      } catch (e) {
        // Grupo que o número não participa mais: a Evolution responde 404 "Error fetching group".
        if (e instanceof ErroEvolution && e.codigo === 404) return null;
        throw e;
      }
    },

    async linkConvite(nome, groupJid) {
      const r = await chamar<{ inviteUrl?: unknown }>('GET', `/group/inviteCode/${inst(nome)}?groupJid=${encodeURIComponent(groupJid)}`);
      return typeof r?.inviteUrl === 'string' ? r.inviteUrl : null;
    },

    async enviarTexto(nome, numero, texto, opcoes) {
      await chamar('POST', `/message/sendText/${inst(nome)}`, { number: numero, text: texto, linkPreview: opcoes?.previa === true }, 60_000);
    },

    async enviarImagem(nome, numero, imagem) {
      const url = urlDeImagemParaWhatsapp(imagem.url);
      const ext = /\.(png|webp|gif)(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase() ?? 'jpg';
      const mimetype = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
      const r = await chamar<{ key?: { id?: unknown } }>(
        'POST',
        `/message/sendMedia/${inst(nome)}`,
        {
          number: numero,
          mediatype: 'image',
          mimetype,
          media: url,
          fileName: `oferta.${ext}`,
          ...(imagem.legenda ? { caption: imagem.legenda } : {}),
        },
        90_000,
      );
      return { id: typeof r?.key?.id === 'string' ? r.key.id : null };
    },
  };
}

/**
 * O WhatsApp não exibe `.webp` como foto (esse formato é o da figurinha): a Evolution aceita o envio, devolve o id e a
 * mensagem não chega. As fotos do Mercado Livre são todas `-F.webp`, e só elas falhavam no WhatsApp (18/11/2026).
 * O mesmo endereço com `.jpg` é servido pelo ML (verificado na VPS em 18/11/2026: HTTP 200, image/jpeg).
 * Só troca em domínio mlstatic.com; o Telegram segue com a URL original.
 */
export function urlDeImagemParaWhatsapp(url: string): string {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' && /(^|\.)mlstatic\.com$/i.test(u.hostname) && /\.webp$/i.test(u.pathname)) {
      u.pathname = u.pathname.replace(/\.webp$/i, '.jpg');
      return u.toString();
    }
  } catch {
    // URL inválida: segue como veio, a Evolution devolve o erro de sempre.
  }
  return url;
}

/** Mensagem para o painel (pt-BR) a partir do erro da Evolution. */
export function traduzirErroEvolution(e: ErroEvolution): string {
  const d = e.descricao.toLowerCase();
  if (e.codigo === 0) return e.descricao;
  if (e.codigo === 401) return 'A Evolution API recusou a chave do worker (EVOLUTION_API_KEY diferente de AUTHENTICATION_API_KEY).';
  if (e.codigo === 404 && d.includes('does not exist')) return 'A instância do WhatsApp não existe na Evolution. Clique em Conectar.';
  if (d.includes('connection closed') || d.includes('not connected')) return 'O WhatsApp não está conectado. Conecte pelo QR Code ou pelo código.';
  // A 2.3.7 responde '{"message":["[object Object]"]}' quando o envio falha por dentro (ex.: número fora do grupo).
  if (d.includes('[object object]')) return 'O WhatsApp não aceitou o envio. Confira se o número está conectado e ainda é membro do grupo.';
  return `A Evolution API recusou o pedido: ${e.descricao}`;
}
