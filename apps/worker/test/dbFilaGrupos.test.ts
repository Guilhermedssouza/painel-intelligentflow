// Cada função de src/dbFila.ts e src/dbGrupos.ts chamada com a conta A e o id da conta B não pode tocar na B.
// (O cliente do worker é service_role: sem o filtro de account_id, nada no banco impediria.)

import { describe, expect, it } from 'vitest';
import * as fila from '../src/dbFila';
import * as grupos from '../src/dbGrupos';
import { A, B, DESTINO_A, DESTINO_B, cenario } from './cenario';

const T0 = '2026-10-07T12:00:00.000Z';
const GB = 'bb000000-0000-4000-8000-0000000000b1';
const GA = 'aa000000-0000-4000-8000-0000000000a1';
const IB = 'bb000000-0000-4000-8000-0000000000b2';
const IA = 'aa000000-0000-4000-8000-0000000000a2';

function mundo() {
  const c = cenario();
  const b = c.banco;
  b.linhas('dispatch_groups').push(
    { id: GA, account_id: A.conta, name: 'G da A', template: 'x', active: true },
    { id: GB, account_id: B.conta, name: 'G da B', template: 'x', active: true },
  );
  b.linhas('dispatch_group_destinations').push({ group_id: GA, destination_id: DESTINO_A }, { group_id: GB, destination_id: DESTINO_B });
  b.linhas('queue_items').push(
    { id: IA, account_id: A.conta, group_id: GA, marketplace: 'shopee', external_id: '1', status: 'pendente', created_at: T0, title: 'A' },
    { id: IB, account_id: B.conta, group_id: GB, marketplace: 'shopee', external_id: '2', status: 'pendente', created_at: T0, title: 'B' },
  );
  b.linhas('dispatches').push(
    { id: 'dd000000-0000-4000-8000-000000000001', account_id: B.conta, group_id: GB, marketplace: 'shopee', external_id: '2', status: 'enviado', created_at: T0 },
  );
  return c;
}
const itemB = (c: ReturnType<typeof mundo>) => c.banco.linhas('queue_items').find((l) => l.id === IB)!;

describe('src/dbFila.ts com a conta A e dados da conta B', () => {
  it('itemDaConta(): não acha o item da B', async () => {
    const c = mundo();
    expect(await fila.itemDaConta(c.banco, A.conta, IB)).toBeNull();
    expect((await fila.itemDaConta(c.banco, A.conta, IA))?.id).toBe(IA);
  });

  it('reivindicarItem(): não marca "enviando" o item da B', async () => {
    const c = mundo();
    expect(await fila.reivindicarItem(c.banco, A.conta, IB, T0)).toBe(false);
    expect(itemB(c).status).toBe('pendente');
  });

  it('atualizarTextoItem() / removerItem(): não mexem no item da B', async () => {
    const c = mundo();
    expect(await fila.atualizarTextoItem(c.banco, A.conta, IB, 'invadido')).toBe(false);
    expect(await fila.removerItem(c.banco, A.conta, IB)).toBe(false);
    expect(itemB(c)).toBeDefined();
    expect(itemB(c).custom_text).toBeUndefined();
  });

  it('finalizarItem(): não finaliza o item da B', async () => {
    const c = mundo();
    await fila.finalizarItem(c.banco, A.conta, IB, { status: 'enviado', erro: null, agoraIso: T0 });
    expect(itemB(c).status).toBe('pendente');
  });

  it('removerItens(): "todos" e "enviados" só apagam da própria conta', async () => {
    const c = mundo();
    itemB(c).status = 'enviado';
    expect(await fila.removerItens(c.banco, A.conta, 'enviados')).toBe(0);
    expect(await fila.removerItens(c.banco, A.conta, 'todos')).toBe(1);
    expect(c.banco.linhas('queue_items').map((l) => l.id)).toEqual([IB]);
  });

  it('haEnvioEmAndamento() / enviadosDesde(): só contam o da própria conta', async () => {
    const c = mundo();
    itemB(c).status = 'enviando';
    expect(await fila.haEnvioEmAndamento(c.banco, A.conta)).toBe(false);
    expect(await fila.haEnvioEmAndamento(c.banco, B.conta)).toBe(true);
    itemB(c).status = 'enviado';
    itemB(c).sent_at = T0;
    expect(await fila.enviadosDesde(c.banco, A.conta, GB, '2026-10-01T00:00:00Z')).toBe(0);
    expect(await fila.enviadosDesde(c.banco, B.conta, GB, '2026-10-01T00:00:00Z')).toBe(1);
  });

  it('anterioresDoGrupo(): a conta A não vê a fila nem os envios da B, mesmo pedindo o grupo da B', async () => {
    const c = mundo();
    expect(await fila.anterioresDoGrupo(c.banco, A.conta, GB, '2026-10-01T00:00:00Z')).toEqual([]);
    expect(await fila.anterioresDoGrupo(c.banco, B.conta, GB, '2026-10-01T00:00:00Z')).toHaveLength(2);
  });

  it('anterioresDoGrupo(): outro grupo da MESMA conta não entra no dedupe', async () => {
    const c = mundo();
    c.banco.linhas('dispatch_groups').push({ id: 'aa000000-0000-4000-8000-0000000000a9', account_id: A.conta, name: 'outro', template: 'x' });
    expect(await fila.anterioresDoGrupo(c.banco, A.conta, 'aa000000-0000-4000-8000-0000000000a9', '2026-10-01T00:00:00Z')).toEqual([]);
    expect(await fila.anterioresDoGrupo(c.banco, A.conta, GA, '2026-10-01T00:00:00Z')).toHaveLength(1);
  });

  it('inserirItens() / registrarDispatch(): gravam na conta pedida, nunca na do corpo', async () => {
    const c = mundo();
    const [novo] = await fila.inserirItens(
      c.banco,
      A.conta,
      GA,
      [{ marketplace: 'shopee', external_id: '9', title: 't', url: 'u', affiliate_url: 'l', image_url: null, price_cents: 1, original_price_cents: null, discount_pct: null, discount_source: null, coupon: null, installments: null, unit_price: null, rating: null, reviews: null, sales: null, account_id: B.conta } as never],
      T0,
    );
    expect(novo).toMatchObject({ account_id: A.conta });
  });

  it('historico(): nunca devolve despacho nem nome de grupo/destino da B para a A', async () => {
    const c = mundo();
    const r = await fila.historico(c.banco, A.conta, {}, 1, 25);
    expect(r.total).toBe(0);
    expect(r.linhas).toEqual([]);
    const rb = await fila.historico(c.banco, B.conta, {}, 1, 25);
    expect(rb.linhas[0]).toMatchObject({ grupo: 'G da B' });
    // A pede o histórico filtrando pelo grupo da B: continua vazio
    expect((await fila.historico(c.banco, A.conta, { groupId: GB }, 1, 25)).total).toBe(0);
  });

  it('recuperarEnviandoPreso(): é global de propósito (roda no boot, sem conta)', async () => {
    const c = mundo();
    itemB(c).status = 'enviando';
    itemB(c).sending_started_at = '2026-10-07T10:00:00.000Z';
    expect(await fila.recuperarEnviandoPreso(c.banco, '2026-10-07T11:00:00.000Z')).toBe(1);
    expect(itemB(c)).toMatchObject({ status: 'falhou', error: 'envio interrompido (reinício do worker)' });
  });
});

describe('src/dbGrupos.ts com a conta A e dados da conta B', () => {
  it('grupoDaConta(): não acha o grupo da B', async () => {
    const c = mundo();
    expect(await grupos.grupoDaConta(c.banco, A.conta, GB)).toBeNull();
    expect((await grupos.grupoDaConta(c.banco, A.conta, GA))?.id).toBe(GA);
  });

  it('destinosDoGrupo(): grupo da B vira lista vazia; ligação com destino de outra conta é ignorada', async () => {
    const c = mundo();
    expect(await grupos.destinosDoGrupo(c.banco, A.conta, GB)).toEqual([]);
    // ligação corrompida: grupo da A apontando para o destino da B
    c.banco.linhas('dispatch_group_destinations').push({ group_id: GA, destination_id: DESTINO_B });
    expect((await grupos.destinosDoGrupo(c.banco, A.conta, GA)).map((d) => d.id)).toEqual([DESTINO_A]);
  });

  it('atualizarGrupo() / trocarAtivoGrupo() / excluirGrupo(): não mexem no grupo da B', async () => {
    const c = mundo();
    const dados = { name: 'invadido', marketplaces: [] } as never;
    expect(await grupos.atualizarGrupo(c.banco, A.conta, GB, dados, [DESTINO_A], T0)).toBeNull();
    expect(await grupos.trocarAtivoGrupo(c.banco, A.conta, GB, false, T0)).toBe(false);
    expect(await grupos.excluirGrupo(c.banco, A.conta, GB)).toBe(false);
    expect(c.banco.linhas('dispatch_groups').find((g) => g.id === GB)).toMatchObject({ name: 'G da B', active: true });
    expect(c.banco.linhas('dispatch_group_destinations').filter((l) => l.group_id === GB)).toHaveLength(1);
  });

  it('destinosAtivosIds(): só os da própria conta', async () => {
    const c = mundo();
    expect([...(await grupos.destinosAtivosIds(c.banco, A.conta))]).toEqual([DESTINO_A]);
  });

  it('marketplacesConectados(): só os da própria conta', async () => {
    const c = mundo();
    c.banco.linhas('marketplace_credentials').push({ account_id: B.conta, marketplace: 'shopee', status: 'conectado' }, { account_id: A.conta, marketplace: 'aliexpress', status: 'conectado' }, { account_id: A.conta, marketplace: 'shopee', status: 'erro' });
    expect(await grupos.marketplacesConectados(c.banco, A.conta)).toEqual(['aliexpress']);
  });
});
