// Fase 7A.7: cliente da API oficial do Mercado Livre (token de aplicação + /products/{id}/items). Sem rede: fetch falso.
import { describe, expect, it, vi } from 'vitest';
import { criarClienteApiMl, RENOVAR_TOKEN_APOS_MS, VALIDADE_CACHE_ITENS_MS, URL_TOKEN_API_ML, urlItensDoProduto } from '../src/marketplaces/apiMl';
import { lerConfig } from '../src/config';
import { ErroMarketplace } from '../src/marketplaces/tipos';

const CRED = { clientId: 'APP_ID_123', clientSecret: 'SEGREDO_MUITO_SECRETO_456' };
const H = 3600_000;
const ITENS = { paging: { total: 2 }, results: [{ item_id: 'MLB4592957308', seller_id: 1, price: 31.24, original_price: 35.5, currency_id: 'BRL', condition: 'new' }, { item_id: 'MLB1', price: 40 }, { lixo: true }, null] };

interface Chamada { url: string; metodo: string; auth?: string; corpo?: string }
function api(opcoes: { token?: () => Response; itens?: (n: number) => Response } = {}) {
  const chamadas: Chamada[] = [];
  let relogio = 1_000_000;
  let nToken = 0;
  let nItens = 0;
  const fetchFn = (async (url: string, init: RequestInit = {}) => {
    const h = (init.headers ?? {}) as Record<string, string>;
    chamadas.push({ url, metodo: init.method ?? 'GET', auth: h.authorization, corpo: init.body as string | undefined });
    if (url === URL_TOKEN_API_ML) return opcoes.token ? opcoes.token() : Response.json({ access_token: `TOKEN-${++nToken}`, expires_in: 21600, token_type: 'Bearer' });
    return opcoes.itens ? opcoes.itens(++nItens) : Response.json(ITENS);
  }) as typeof fetch;
  const cliente = criarClienteApiMl({ credencial: CRED, fetchFn, agora: () => relogio });
  return { cliente, chamadas, passar: (ms: number) => (relogio += ms), tokens: () => chamadas.filter((c) => c.url === URL_TOKEN_API_ML), itens: () => chamadas.filter((c) => c.url !== URL_TOKEN_API_ML) };
}

describe('API do ML: token de aplicação', () => {
  it('pede o token com client_credentials (id e secret no corpo, nunca na URL) e usa Bearer na consulta', async () => {
    const t = api();
    await t.cliente.precoDoCatalogo('MLB22480475');
    expect(t.tokens()).toHaveLength(1);
    expect(t.tokens()[0]!.metodo).toBe('POST');
    expect(t.tokens()[0]!.url).toBe(URL_TOKEN_API_ML);
    const corpo = new URLSearchParams(t.tokens()[0]!.corpo);
    expect(Object.fromEntries(corpo)).toEqual({ grant_type: 'client_credentials', client_id: CRED.clientId, client_secret: CRED.clientSecret });
    expect(t.itens()[0]).toMatchObject({ url: urlItensDoProduto('MLB22480475'), metodo: 'GET', auth: 'Bearer TOKEN-1' });
    expect(t.itens()[0]!.url).not.toContain(CRED.clientSecret);
  });

  it('guarda o token em memória: várias consultas, um pedido só; renova aos 5 h (não aos 6 h)', async () => {
    const t = api();
    for (const id of ['MLB1', 'MLB2', 'MLB3']) await t.cliente.precoDoCatalogo(id);
    expect(t.tokens()).toHaveLength(1);
    t.passar(RENOVAR_TOKEN_APOS_MS - 1000);
    await t.cliente.precoDoCatalogo('MLB4');
    expect(t.tokens()).toHaveLength(1);
    t.passar(2000); // 5 h + 1 s
    await t.cliente.precoDoCatalogo('MLB5');
    expect(t.tokens()).toHaveLength(2);
    expect(t.itens().at(-1)!.auth).toBe('Bearer TOKEN-2');
  });

  it('se o ML disser que o token vale menos de 6 h, renova 1 h antes do fim (mínimo 60 s)', async () => {
    const t = api({ token: () => Response.json({ access_token: 'CURTO', expires_in: 2 * 3600 }) });
    await t.cliente.precoDoCatalogo('MLB1');
    t.passar(1 * H - 1000);
    await t.cliente.precoDoCatalogo('MLB2');
    expect(t.tokens()).toHaveLength(1);
    t.passar(2000);
    await t.cliente.precoDoCatalogo('MLB3');
    expect(t.tokens()).toHaveLength(2);
  });

  it('consultas simultâneas esperam o MESMO pedido de token', async () => {
    const t = api();
    await Promise.all(['MLB1', 'MLB2', 'MLB3', 'MLB4'].map((id) => t.cliente.precoDoCatalogo(id)));
    expect(t.tokens()).toHaveLength(1);
  });

  it('401 na consulta: renova o token e tenta UMA vez; 401 de novo vira erro (sem laço)', async () => {
    const t = api({ itens: (n) => (n === 1 ? new Response('{}', { status: 401 }) : Response.json(ITENS)) });
    const r = await t.cliente.precoDoCatalogo('MLB1');
    expect(r).toHaveLength(2);
    expect(t.tokens()).toHaveLength(2);
    const sempre401 = api({ itens: () => new Response('{}', { status: 401 }) });
    await expect(sempre401.cliente.precoDoCatalogo('MLB1')).rejects.toMatchObject({ codigo: 'api_ml_401' });
    expect(sempre401.tokens()).toHaveLength(2);
  });

  it('sem credencial no ambiente: ErroMarketplace claro, sem chamar a rede', async () => {
    const fetchFn = vi.fn();
    const c = criarClienteApiMl({ fetchFn: fetchFn as never });
    await expect(c.precoDoCatalogo('MLB1')).rejects.toMatchObject({ codigo: 'api_ml_sem_config', tipo: 'credencial' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('credencial recusada (400/401/403 no token): erro de credencial; 429: temporário; 5xx: temporário', async () => {
    for (const status of [400, 401, 403]) {
      const t = api({ token: () => new Response('{}', { status }) });
      await expect(t.cliente.precoDoCatalogo('MLB1')).rejects.toMatchObject({ codigo: 'api_ml_credencial', tipo: 'credencial' });
    }
    await expect(api({ token: () => new Response('{}', { status: 429 }) }).cliente.precoDoCatalogo('MLB1')).rejects.toMatchObject({ codigo: 'api_ml_limite', tipo: 'temporario' });
    await expect(api({ token: () => new Response('x', { status: 503 }) }).cliente.precoDoCatalogo('MLB1')).rejects.toBeInstanceOf(ErroMarketplace);
    await expect(api({ token: () => Response.json({ foo: 1 }) }).cliente.precoDoCatalogo('MLB1')).rejects.toMatchObject({ tipo: 'temporario' });
  });

  it('o segredo e o token nunca aparecem nas mensagens de erro', async () => {
    const t = api({ token: () => new Response('{}', { status: 401 }) });
    const e = (await t.cliente.precoDoCatalogo('MLB1').catch((x) => x)) as ErroMarketplace;
    expect(e.message).not.toContain(CRED.clientSecret);
    expect(e.message).not.toContain(CRED.clientId);
    const t2 = api({ itens: () => new Response('{}', { status: 403 }) });
    const e2 = (await t2.cliente.precoDoCatalogo('MLB1').catch((x) => x)) as ErroMarketplace;
    expect(e2.message).not.toContain('TOKEN-1');
  });
});

describe('API do ML: /products/{id}/items', () => {
  it('devolve os anúncios (item_id, preço, preço original, moeda), ignorando entradas sem item_id', async () => {
    const r = await api().cliente.precoDoCatalogo('MLB22480475');
    expect(r).toEqual([
      { item_id: 'MLB4592957308', price: 31.24, original_price: 35.5, currency_id: 'BRL', condition: 'new' },
      { item_id: 'MLB1', price: 40, original_price: null, currency_id: null, condition: null },
    ]);
  });

  it('404 = produto sem anúncios ([]); 429 e formato inesperado são ErroMarketplace temporário', async () => {
    expect(await api({ itens: () => new Response('{}', { status: 404 }) }).cliente.precoDoCatalogo('MLB1')).toEqual([]);
    await expect(api({ itens: () => new Response('{}', { status: 429 }) }).cliente.precoDoCatalogo('MLB1')).rejects.toMatchObject({ codigo: 'api_ml_limite', tipo: 'temporario' });
    await expect(api({ itens: () => Response.json({ results: 'x' }) }).cliente.precoDoCatalogo('MLB1')).rejects.toMatchObject({ codigo: 'api_ml_formato' });
    await expect(api({ itens: () => new Response('{}', { status: 418 }) }).cliente.precoDoCatalogo('MLB1')).rejects.toBeInstanceOf(ErroMarketplace);
  });

  it('erro de rede vira ErroMarketplace temporário (o envio adia)', async () => {
    const c = criarClienteApiMl({ credencial: CRED, fetchFn: (async () => { throw new TypeError('fetch failed'); }) as never });
    await expect(c.precoDoCatalogo('MLB1')).rejects.toMatchObject({ name: 'ErroMarketplace', tipo: 'temporario' });
  });

  it('id de produto fora do formato MLB<dígitos> é recusado ANTES de chamar a rede (nada vai para a URL)', async () => {
    const t = api();
    for (const ruim of ['', 'mlb1', 'MLB1/../x', 'MLB1?x=1', 'MLBU123', 'MLB', '../../items/MLB1', 'MLB1234567890123456']) {
      await expect(t.cliente.precoDoCatalogo(ruim)).rejects.toMatchObject({ codigo: 'api_ml_id_invalido' });
    }
    expect(t.chamadas).toHaveLength(0);
  });

  it('o mesmo produto em vários itens da rodada: uma consulta só dentro do prazo do cache', async () => {
    const t = api();
    await t.cliente.precoDoCatalogo('MLB9');
    await t.cliente.precoDoCatalogo('MLB9');
    expect(t.itens()).toHaveLength(1);
    t.passar(VALIDADE_CACHE_ITENS_MS + 1);
    await t.cliente.precoDoCatalogo('MLB9');
    expect(t.itens()).toHaveLength(2);
  });

  it('erro não é guardado no cache: a próxima chamada tenta de novo', async () => {
    const t = api({ itens: (n) => (n === 1 ? new Response('{}', { status: 429 }) : Response.json(ITENS)) });
    await expect(t.cliente.precoDoCatalogo('MLB9')).rejects.toBeInstanceOf(ErroMarketplace);
    expect(await t.cliente.precoDoCatalogo('MLB9')).toHaveLength(2);
  });
});

describe('config: MELI_API_CLIENT_ID / MELI_API_CLIENT_SECRET', () => {
  const base = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', CREDENTIALS_KEY: Buffer.alloc(32, 1).toString('base64'), PUBLIC_API_URL: 'https://api.exemplo.test' };
  it('os dois juntos viram a credencial do sistema; nenhum = ausente (catálogo não sai); só um = erro explícito', () => {
    expect(lerConfig({ ...base, MELI_API_CLIENT_ID: ' id ', MELI_API_CLIENT_SECRET: ' segredo ' }).meliApi).toEqual({ clientId: 'id', clientSecret: 'segredo' });
    expect(lerConfig(base).meliApi).toBeUndefined();
    expect(() => lerConfig({ ...base, MELI_API_CLIENT_ID: 'id' })).toThrow(/precisam vir juntos/);
    expect(() => lerConfig({ ...base, MELI_API_CLIENT_SECRET: 's' })).toThrow(/precisam vir juntos/);
  });
});
