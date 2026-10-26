// Evolution API 2.3.7 de mentira, no nível HTTP (substitui o fetch do cliente real).
// Imita as rotas, os códigos e os corpos de resposta lidos no código-fonte da tag 2.3.7:
// - guard de apikey → 401; instância inexistente → 404 "The "x" instance does not exist";
// - instance/create com nome em uso → 403 "This name "x" is already in use.";
// - logout de instância desconectada → 400 "... is not connected";
// - connect: open → { instance: { state } }; connecting → QR atual; close → conecta e devolve QR.

export const CHAVE_EVOLUTION = 'chave-global-de-teste';
export const QR_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

export interface ChamadaEvolution {
  metodo: string;
  caminho: string;
  query: Record<string, string>;
  corpo: any;
  apikey: string | null;
}

interface Instancia {
  estado: 'open' | 'connecting' | 'close';
  numero: string | null;
  webhook: any;
}

export interface OpcoesEvolutionFalsa {
  grupos?: { id: string; subject: string; size: number; isCommunity?: boolean }[];
  convites?: Record<string, { id: string; subject: string; size: number }>;
  /** Link de convite por groupJid (GET /group/inviteCode). Ausente = o número não é admin (erro da Evolution). */
  linksConvite?: Record<string, string>;
  /** Quantas vezes o create ainda responde "em uso" depois de um delete (remoção em segundo plano). */
  createEmUsoAposDelete?: number;
  /** Nomes que já existem na Evolution mas o connectionState não viu (corrida): o create responde 403 "em uso". */
  existeSemEstado?: string[];
  /** Status HTTP forçado por rota (ex.: { 'POST /message/sendText': 500 }). */
  falhas?: Record<string, number>;
}

const erro = (status: number, mensagem: string | string[]) =>
  new Response(JSON.stringify({ status, error: 'Erro', response: { message: Array.isArray(mensagem) ? mensagem : [mensagem] } }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const ok = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });

export function evolutionFalsa(opcoes: OpcoesEvolutionFalsa = {}) {
  const instancias = new Map<string, Instancia>();
  const chamadas: ChamadaEvolution[] = [];
  let emUso = new Set<string>();
  let restanteEmUso = 0;

  const qr = (i: Instancia) => ({ pairingCode: i.numero ? 'ABCD1234' : null, code: '2@abc', base64: QR_PNG, count: 1 });

  const fetchFn = (async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(entrada));
    const metodo = (init?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const corpo = init?.body ? JSON.parse(String(init.body)) : undefined;
    const query = Object.fromEntries(url.searchParams.entries());
    chamadas.push({ metodo, caminho: url.pathname, query, corpo, apikey: headers.get('apikey') });

    if (headers.get('apikey') !== CHAVE_EVOLUTION) return erro(401, 'Unauthorized');
    const [, grupo, acao, nomeCod] = url.pathname.split('/');
    const nome = nomeCod ? decodeURIComponent(nomeCod) : '';
    const rota = `${metodo} /${grupo}/${acao}`;
    if (opcoes.falhas?.[rota]) return erro(opcoes.falhas[rota]!, 'falha simulada');

    if (rota === 'POST /instance/create') {
      const n = corpo.instanceName as string;
      if (opcoes.existeSemEstado?.includes(n) && !instancias.has(n)) {
        instancias.set(n, { estado: 'close', numero: null, webhook: null });
        return erro(403, `This name "${n}" is already in use.`);
      }
      if (instancias.has(n) || emUso.has(n)) {
        if (emUso.has(n) && --restanteEmUso <= 0) emUso = new Set();
        return erro(403, `This name "${n}" is already in use.`);
      }
      const i: Instancia = { estado: corpo.qrcode ? 'connecting' : 'close', numero: corpo.number ?? null, webhook: corpo.webhook };
      instancias.set(n, i);
      return ok({ instance: { instanceName: n, status: i.estado }, hash: 'TOKEN-DA-INSTANCIA', webhook: {}, qrcode: corpo.qrcode ? qr(i) : undefined }, 201);
    }

    const i = instancias.get(nome);
    if (!i) return erro(404, `The "${nome}" instance does not exist`);

    switch (rota) {
      case 'GET /instance/connect':
        if (i.estado === 'open') return ok({ instance: { instanceName: nome, state: 'open' } });
        if (i.estado === 'close') {
          i.estado = 'connecting';
          i.numero = query.number ?? null;
        }
        return ok(qr(i));
      case 'GET /instance/connectionState':
        return ok({ instance: { instanceName: nome, state: i.estado } });
      case 'DELETE /instance/logout':
        if (i.estado === 'close') return erro(400, `The "${nome}" instance is not connected`);
        i.estado = 'close';
        return ok({ status: 'SUCCESS', error: false, response: { message: 'Instance logged out' } });
      case 'DELETE /instance/delete':
        instancias.delete(nome);
        if (opcoes.createEmUsoAposDelete) {
          emUso.add(nome);
          restanteEmUso = opcoes.createEmUsoAposDelete;
        }
        return ok({ status: 'SUCCESS', error: false, response: { message: 'Instance deleted' } });
      case 'POST /webhook/set':
        i.webhook = corpo.webhook;
        return ok({ id: 'w1', ...corpo.webhook }, 201);
      case 'GET /group/fetchAllGroups':
        if (!query.getParticipants) return erro(400, 'The getParticipants needs to be informed in the query');
        return ok(
          (opcoes.grupos ?? []).map((g) => ({ ...g, ...(query.getParticipants === 'true' ? { participants: [] } : {}) })),
        );
      case 'GET /group/inviteInfo': {
        const c = opcoes.convites?.[query.inviteCode ?? ''];
        return c ? ok(c) : erro(404, ['No invite info', query.inviteCode ?? '']);
      }
      case 'GET /group/findGroupInfos': {
        const g = (opcoes.grupos ?? []).find((x) => x.id === query.groupJid);
        return g ? ok({ id: g.id, subject: g.subject, size: g.size, participants: [] }) : erro(404, ['Error fetching group', 'item-not-found']);
      }
      case 'GET /group/inviteCode': {
        const link = opcoes.linksConvite?.[query.groupJid ?? ''];
        if (!link) return erro(400, ['not-authorized']);
        return ok({ inviteUrl: link, inviteCode: link.split('/').pop() });
      }
      case 'GET /group/acceptInviteCode': {
        const c = opcoes.convites?.[query.inviteCode ?? ''];
        return c ? ok({ accepted: true, groupJid: c.id }) : erro(404, ['Accept invite error', 'not-authorized']);
      }
      case 'POST /message/sendText':
        return ok({ key: { remoteJid: corpo.number, fromMe: true, id: 'MSG1' }, status: 'PENDING' }, 201);
      case 'POST /message/sendMedia':
        if (!corpo.media || !corpo.mediatype || !corpo.number) return erro(400, ['media, mediatype e number são obrigatórios']);
        return ok({ key: { remoteJid: corpo.number, fromMe: true, id: 'MEDIA1' }, status: 'PENDING', messageType: 'imageMessage' }, 201);
    }
    return erro(404, [`Cannot ${metodo} ${url.pathname}`]);
  }) as typeof fetch;

  return {
    fetchFn,
    instancias,
    chamadas,
    /** Chamadas que mexem numa instância (todas, menos create), com o nome dela. */
    nomesUsados: () =>
      chamadas.map((c) => (c.caminho === '/instance/create' ? c.corpo?.instanceName : decodeURIComponent(c.caminho.split('/')[3] ?? ''))),
    conectar(nome: string) {
      const i = instancias.get(nome);
      if (i) i.estado = 'open';
    },
    criar(nome: string, estado: Instancia['estado'] = 'close') {
      instancias.set(nome, { estado, numero: null, webhook: null });
    },
  };
}
