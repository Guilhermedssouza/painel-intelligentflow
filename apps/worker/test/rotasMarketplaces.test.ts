// Rotas de credencial e "Testar busca": teste falhando não grava; teste ok grava cifrado; a resposta
// nunca contém o segredo; o log nunca contém o segredo; isolamento conta A × conta B; limite de 10 s.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decifrar, deBytea } from '../src/cripto';
import { contextoCredencial } from '../src/marketplaces/rotas';
import { A, B, cenario } from './cenario';
import { AE_CERTA, SHOPEE_CERTA, lojasFalsas } from './lojasFalsas';

type Corpo = { ok: boolean; erro?: string; status?: string; ofertas?: Record<string, unknown>[] };
const corpo = async (r: Response) => (await r.json()) as Corpo;

let relogio = 1_759_800_000_000;
const agora = () => relogio;
const passar = (ms: number) => (relogio += ms);

let logs: string[] = [];
beforeEach(() => {
  logs = [];
  for (const m of ['log', 'warn', 'error', 'info'] as const) {
    vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' ')));
  }
});
afterEach(() => vi.restoreAllMocks());

function preparar(o: { aeFora?: boolean } = {}) {
  const lojas = lojasFalsas(o);
  const c = cenario({}, { agora, adaptadores: lojas.adaptadores });
  const linha = (conta: string, m: string) => c.banco.linhas('marketplace_credentials').find((l) => l.account_id === conta && l.marketplace === m);
  const segredoDe = (conta: string, m: string) => {
    const l = linha(conta, m)!;
    return JSON.parse(
      decifrar({ ciphertext: deBytea(l.secret_ciphertext), iv: deBytea(l.secret_iv), tag: deBytea(l.secret_tag) }, c.chave, contextoCredencial(conta, m)),
    ) as Record<string, string>;
  };
  return { ...c, lojas, linha, segredoDe };
}

const SEGREDOS = [AE_CERTA.app_secret, SHOPEE_CERTA.secret, AE_CERTA.app_key, SHOPEE_CERTA.app_id];
function semSegredo(texto: string) {
  for (const s of SEGREDOS) expect(texto).not.toContain(s);
}

describe('POST /credentials/:marketplace', () => {
  it('AliExpress certa: testa, grava cifrado (tracking_id em public_fields), status conectado', async () => {
    const { pedir, linha, segredoDe } = preparar();
    const r = await pedir(A, 'POST', '/credentials/aliexpress', { campos: AE_CERTA });
    const texto = await r.text();
    expect(r.status).toBe(200);
    expect(JSON.parse(texto)).toMatchObject({ ok: true, status: 'conectado' });
    semSegredo(texto);

    const l = linha(A.conta, 'aliexpress')!;
    expect(l).toMatchObject({ status: 'conectado', last_test_ok: true, last_error: null, public_fields: { tracking_id: 'meutracking' } });
    expect(l.last_test_at).toBe(new Date(relogio).toISOString());
    expect(JSON.stringify(l)).not.toContain(AE_CERTA.app_secret);
    expect(JSON.stringify(l)).not.toContain(AE_CERTA.app_key);
    expect(segredoDe(A.conta, 'aliexpress')).toEqual({ app_key: AE_CERTA.app_key, app_secret: AE_CERTA.app_secret });
    semSegredo(logs.join('\n'));
  });

  it('Shopee certa: grava cifrado, public_fields vazio', async () => {
    const { pedir, linha, segredoDe } = preparar();
    const r = await pedir(A, 'POST', '/credentials/shopee', { campos: SHOPEE_CERTA });
    expect(r.status).toBe(200);
    semSegredo(await r.text());
    expect(linha(A.conta, 'shopee')).toMatchObject({ status: 'conectado', public_fields: {} });
    expect(segredoDe(A.conta, 'shopee')).toEqual(SHOPEE_CERTA);
  });

  it('secret errado: não grava nada, mensagem exata em português, segredo fora da resposta e do log', async () => {
    const { pedir, linha } = preparar();
    const errado = { ...AE_CERTA, app_secret: 'OUTROSEGREDOERRADO0123456789AB' };
    const r = await pedir(A, 'POST', '/credentials/aliexpress', { campos: errado });
    const texto = await r.text();
    expect(r.status).toBe(400);
    expect(JSON.parse(texto).erro).toMatch(/^A AliExpress recusou a assinatura: confira o App Secret/);
    expect(texto).not.toContain('OUTROSEGREDOERRADO');
    expect(logs.join('\n')).not.toContain('OUTROSEGREDOERRADO');
    expect(linha(A.conta, 'aliexpress')).toBeUndefined(); // não havia credencial: nem linha de erro
  });

  it('App Key inexistente → mensagem própria', async () => {
    const { pedir } = preparar();
    const r = await pedir(A, 'POST', '/credentials/aliexpress', { campos: { ...AE_CERTA, app_key: '999999' } });
    expect((await corpo(r)).erro).toMatch(/App Key não existe/);
  });

  it('Shopee errada: não grava', async () => {
    const { pedir, linha } = preparar();
    const r = await pedir(A, 'POST', '/credentials/shopee', { campos: { ...SHOPEE_CERTA, secret: 'ERRADOERRADOERRADOERRADO' } });
    expect(r.status).toBe(400);
    expect((await corpo(r)).erro).toMatch(/AppID e o Secret/);
    expect(linha(A.conta, 'shopee')).toBeUndefined();
  });

  it('teste falhou com credencial já salva: NÃO troca nem apaga o segredo anterior; grava last_error e last_test_ok=false', async () => {
    const { pedir, linha, segredoDe } = preparar();
    await pedir(A, 'POST', '/credentials/aliexpress', { campos: AE_CERTA });
    const antes = { ...linha(A.conta, 'aliexpress')! };
    passar(11_000);
    const r = await pedir(A, 'POST', '/credentials/aliexpress', { campos: { ...AE_CERTA, app_secret: 'OUTROSEGREDOERRADO0123456789AB' } });
    expect(r.status).toBe(400);
    const depois = linha(A.conta, 'aliexpress')!;
    expect(depois.secret_ciphertext).toBe(antes.secret_ciphertext);
    expect(segredoDe(A.conta, 'aliexpress').app_secret).toBe(AE_CERTA.app_secret);
    expect(depois).toMatchObject({ last_test_ok: false, status: 'conectado' });
    expect(depois.last_error).toMatch(/assinatura/);
    expect(depois.last_test_at).toBe(new Date(relogio).toISOString());
  });

  it('campo secreto em branco mantém o salvo (trocar só o tracking_id)', async () => {
    const { pedir, linha, segredoDe } = preparar();
    await pedir(A, 'POST', '/credentials/aliexpress', { campos: AE_CERTA });
    passar(11_000);
    const r = await pedir(A, 'POST', '/credentials/aliexpress', { campos: { app_key: '', app_secret: '', tracking_id: 'novo_tracking' } });
    expect(r.status).toBe(200);
    expect(linha(A.conta, 'aliexpress')!.public_fields).toEqual({ tracking_id: 'novo_tracking' });
    expect(segredoDe(A.conta, 'aliexpress').app_secret).toBe(AE_CERTA.app_secret);
  });

  it('formato inválido → 400 sem chamar a loja e sem gastar o limite', async () => {
    const { pedir, lojas } = preparar();
    const r = await pedir(A, 'POST', '/credentials/shopee', { campos: { app_id: 'abc', secret: 'x' } });
    expect(r.status).toBe(400);
    expect(lojas.urls).toHaveLength(0);
    expect((await pedir(A, 'POST', '/credentials/shopee', { campos: SHOPEE_CERTA })).status).toBe(200);
  });

  it('loja fora de rede: falha temporária (502), não grava', async () => {
    const { pedir, linha } = preparar({ aeFora: true });
    const r = await pedir(A, 'POST', '/credentials/aliexpress', { campos: AE_CERTA });
    expect(r.status).toBe(502);
    expect((await corpo(r)).erro).toMatch(/inalcançável/);
    expect(linha(A.conta, 'aliexpress')).toBeUndefined();
  });

  it('lojas de outras fases → 400 com a fase; loja inexistente → 404', async () => {
    const { pedir } = preparar();
    expect((await corpo(await pedir(A, 'POST', '/credentials/amazon', { campos: { tag: 'x-20' } }))).erro).toBe('Amazon BR fica disponível na Fase 7.');
    expect((await corpo(await pedir(A, 'POST', '/credentials/kabum', { campos: {} }))).erro).toMatch(/Fase 6/);
    expect((await corpo(await pedir(A, 'POST', '/credentials/temu', { campos: {} }))).erro).toMatch(/Fase 11/);
    expect((await pedir(A, 'POST', '/credentials/ebay', { campos: {} })).status).toBe(404);
  });

  it('limite: 1 teste a cada 10 s por conta e loja', async () => {
    const { pedir } = preparar();
    expect((await pedir(A, 'POST', '/credentials/aliexpress', { campos: AE_CERTA })).status).toBe(200);
    const r = await pedir(A, 'POST', '/credentials/aliexpress', { campos: AE_CERTA });
    expect(r.status).toBe(429);
    expect((await corpo(r)).erro).toMatch(/Aguarde 10 s/);
    expect((await pedir(A, 'POST', '/credentials/shopee', { campos: SHOPEE_CERTA })).status).toBe(200); // outra loja
    expect((await pedir(B, 'POST', '/credentials/aliexpress', { campos: AE_CERTA })).status).toBe(200); // outra conta
    passar(10_000);
    expect((await pedir(A, 'POST', '/credentials/aliexpress/retest')).status).toBe(200);
  });

  it('sem login → 401', async () => {
    const { pedir } = preparar();
    expect((await pedir(null, 'POST', '/credentials/aliexpress', { campos: AE_CERTA })).status).toBe(401);
  });
});

describe('retest e desconectar', () => {
  it('retest usa a credencial salva e marca conectado', async () => {
    const { pedir, linha, lojas } = preparar();
    await pedir(A, 'POST', '/credentials/shopee', { campos: SHOPEE_CERTA });
    passar(11_000);
    const r = await pedir(A, 'POST', '/credentials/shopee/retest');
    expect(r.status).toBe(200);
    semSegredo(await r.text());
    expect(lojas.urls).toHaveLength(2);
    expect(linha(A.conta, 'shopee')).toMatchObject({ status: 'conectado', last_test_ok: true });
  });

  it('retest sem credencial → 404', async () => {
    const { pedir } = preparar();
    expect((await pedir(A, 'POST', '/credentials/aliexpress/retest')).status).toBe(404);
  });

  it('retest com credencial recusada → status ERRO e last_error', async () => {
    const { pedir, linha, lojas } = preparar();
    await pedir(A, 'POST', '/credentials/aliexpress', { campos: AE_CERTA });
    passar(11_000);
    lojas.estado.aeSecret = 'SEGREDOTROCADONAALIEXPRESS0000'; // o secret foi trocado no App Console
    const r = await pedir(A, 'POST', '/credentials/aliexpress/retest');
    expect(r.status).toBe(400);
    expect(linha(A.conta, 'aliexpress')).toMatchObject({ status: 'erro', last_test_ok: false });
    expect(linha(A.conta, 'aliexpress')!.last_error).toMatch(/assinatura/);
  });

  it('retest com a chave do servidor trocada → ERRO pedindo para configurar de novo', async () => {
    const ok = preparar();
    await ok.pedir(A, 'POST', '/credentials/aliexpress', { campos: AE_CERTA });
    const outro = preparar(); // outra CREDENTIALS_KEY
    outro.banco.linhas('marketplace_credentials').push(...ok.banco.linhas('marketplace_credentials'));
    const r = await outro.pedir(A, 'POST', '/credentials/aliexpress/retest');
    expect((await corpo(r)).erro).toMatch(/chave do servidor mudou/);
    expect(outro.lojas.urls).toHaveLength(0);
    expect(outro.linha(A.conta, 'aliexpress')).toMatchObject({ status: 'erro' });
  });

  it('retest com a loja fora do ar: falha temporária (502), NÃO marca ERRO', async () => {
    const { pedir, linha, lojas } = preparar();
    await pedir(A, 'POST', '/credentials/aliexpress', { campos: AE_CERTA });
    passar(11_000);
    lojas.estado.aeFora = true;
    const r = await pedir(A, 'POST', '/credentials/aliexpress/retest');
    expect(r.status).toBe(502);
    expect(linha(A.conta, 'aliexpress')).toMatchObject({ status: 'conectado', last_test_ok: false });
    expect(linha(A.conta, 'aliexpress')!.last_error).toMatch(/inalcançável/);
  });

  it('DELETE desconecta (apaga a linha)', async () => {
    const { pedir, linha } = preparar();
    await pedir(A, 'POST', '/credentials/shopee', { campos: SHOPEE_CERTA });
    const r = await pedir(A, 'DELETE', '/credentials/shopee');
    expect(r.status).toBe(200);
    expect(linha(A.conta, 'shopee')).toBeUndefined();
  });
});

describe('isolamento conta A × conta B', () => {
  async function comAConectada() {
    const c = preparar();
    await c.pedir(A, 'POST', '/credentials/aliexpress', { campos: AE_CERTA });
    await c.pedir(A, 'POST', '/credentials/shopee', { campos: SHOPEE_CERTA });
    c.lojas.urls.length = 0;
    passar(11_000);
    return c;
  }
  const INJECAO = { account_id: A.conta, accountId: A.conta, conta: A.conta };

  it('B não testa a credencial da A (retest de B → 404, nenhuma chamada à loja)', async () => {
    const { pedir, lojas, linha } = await comAConectada();
    const r = await pedir(B, 'POST', '/credentials/aliexpress/retest', INJECAO);
    expect(r.status).toBe(404);
    expect(lojas.urls).toHaveLength(0);
    expect(linha(A.conta, 'aliexpress')!.last_test_at).toBe(new Date(relogio - 11_000).toISOString());
  });

  it('B não usa a credencial da A no "Testar busca"', async () => {
    const { pedir, lojas } = await comAConectada();
    const r = await pedir(B, 'POST', '/marketplaces/aliexpress/preview', { keyword: 'fone', ...INJECAO });
    expect(r.status).toBe(400);
    expect(lojas.urls).toHaveLength(0);
  });

  it('B não apaga a credencial da A', async () => {
    const { pedir, linha } = await comAConectada();
    await pedir(B, 'DELETE', '/credentials/aliexpress');
    await pedir(B, 'DELETE', `/credentials/aliexpress?account_id=${A.conta}`);
    expect(linha(A.conta, 'aliexpress')).toBeDefined();
  });

  it('B salvando a própria credencial não mexe na da A', async () => {
    const { pedir, linha, segredoDe } = await comAConectada();
    const antes = { ...linha(A.conta, 'shopee')! };
    await pedir(B, 'POST', '/credentials/shopee', { campos: SHOPEE_CERTA, ...INJECAO });
    expect(linha(A.conta, 'shopee')).toEqual(antes);
    expect(linha(B.conta, 'shopee')).toBeDefined();
    expect(segredoDe(B.conta, 'shopee')).toEqual(SHOPEE_CERTA);
  });

  it('B não lê: campo em branco não herda o segredo da A', async () => {
    const { pedir, lojas } = await comAConectada();
    const r = await pedir(B, 'POST', '/credentials/aliexpress', { campos: { app_key: '', app_secret: '', tracking_id: 'x' }, ...INJECAO });
    expect(r.status).toBe(400);
    expect(lojas.urls).toHaveLength(0);
  });

  it('segredo copiado para a linha da B não decifra (AAD da conta)', async () => {
    const { pedir, banco, lojas } = await comAConectada();
    const l = banco.linhas('marketplace_credentials').find((x) => x.account_id === A.conta && x.marketplace === 'shopee')!;
    banco.linhas('marketplace_credentials').push({ ...l, account_id: B.conta });
    const r = await pedir(B, 'POST', '/credentials/shopee/retest');
    expect(r.status).toBe(400);
    expect(lojas.urls).toHaveLength(0);
  });
});

describe('POST /marketplaces/:marketplace/preview', () => {
  it('AliExpress: ofertas normalizadas, sem raw, sem gravar nada, com link de afiliado', async () => {
    const { pedir, banco } = preparar();
    await pedir(A, 'POST', '/credentials/aliexpress', { campos: AE_CERTA });
    const antes = JSON.stringify(banco.tabelas);
    const r = await pedir(A, 'POST', '/marketplaces/aliexpress/preview', { keyword: 'fone', limit: 5 });
    const texto = await r.text();
    expect(r.status).toBe(200);
    semSegredo(texto);
    const { ofertas } = JSON.parse(texto) as Corpo;
    expect(ofertas!.length).toBeGreaterThan(0);
    expect(ofertas![0]).toEqual({
      externalId: '1005006000000001',
      title: 'Fone de Ouvido Bluetooth 5.3 TWS com Cancelamento de Ruído',
      imageUrl: 'https://ae-pic-a1.aliexpress-media.com/kf/S0000000000000001.jpg',
      price: 14990,
      originalPrice: 27990,
      discountPct: 46,
      descontoInformadoPelaLoja: false,
      descontoCalculadoPct: 46,
      rating: 4.6,
      sales: 5321,
      coupon: 'BRAE10',
      affiliateUrl: 'https://s.click.aliexpress.com/e/_oFicticio1',
      linkTamanho: 44,
      linkCurto: true,
      limiteLink: 100,
    });
    expect(JSON.stringify(banco.tabelas)).toBe(antes);
  });

  it('Shopee: sem preço antigo, desconto marcado como "da loja"', async () => {
    const { pedir } = preparar();
    await pedir(A, 'POST', '/credentials/shopee', { campos: SHOPEE_CERTA });
    const { ofertas } = await corpo(await pedir(A, 'POST', '/marketplaces/shopee/preview', { keyword: 'fone' }));
    expect(ofertas![0]).toMatchObject({ price: 14990, originalPrice: null, discountPct: 46, descontoInformadoPelaLoja: true, descontoCalculadoPct: null, coupon: null });
  });

  it('limite de 10 s por conta e loja; palavra-chave obrigatória', async () => {
    const { pedir } = preparar();
    await pedir(A, 'POST', '/credentials/shopee', { campos: SHOPEE_CERTA });
    expect((await pedir(A, 'POST', '/marketplaces/shopee/preview', { keyword: ' ' })).status).toBe(400);
    expect((await pedir(A, 'POST', '/marketplaces/shopee/preview', { keyword: 'fone' })).status).toBe(200);
    expect((await pedir(A, 'POST', '/marketplaces/shopee/preview', { keyword: 'fone' })).status).toBe(429);
    passar(10_000);
    expect((await pedir(A, 'POST', '/marketplaces/shopee/preview', { keyword: 'fone' })).status).toBe(200);
  });

  it('limit acima de 10 é cortado', async () => {
    const { pedir, lojas } = preparar();
    await pedir(A, 'POST', '/credentials/aliexpress', { campos: AE_CERTA });
    await pedir(A, 'POST', '/marketplaces/aliexpress/preview', { keyword: 'fone', limit: 500 });
    const busca = lojas.urls.filter((u) => u.includes('product.query')).at(-1)!;
    expect(new URL(busca).searchParams.get('page_size')).toBe('10');
  });
});

describe('CORS', () => {
  it('libera DELETE para o painel', async () => {
    const { app } = preparar();
    const r = await app.request('/credentials/shopee', {
      method: 'OPTIONS',
      headers: { origin: 'https://painel-intelligentflow.netlify.app', 'access-control-request-method': 'DELETE' },
    });
    expect(r.headers.get('access-control-allow-methods')).toContain('DELETE');
  });
});
