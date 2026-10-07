// Histórico (POST /history): paginação no servidor, filtros, nomes de grupo e destino, isolamento A × B.

import { describe, expect, it } from 'vitest';
import { A, B, DESTINO_A, DESTINO_B, cenario } from './cenario';

type Linha = { id: string; created_at: string; title: string | null; marketplace: string | null; channel: string; status: string; error: string | null; affiliate_url: string | null; grupo: string | null; destino: string | null };
type Corpo = { ok: boolean; erro?: string; pagina: number; por_pagina: number; total: number; paginas: number; linhas: Linha[] };
const corpo = async (r: Response) => (await r.json()) as Corpo;

const GA1 = 'aa000000-0000-4000-8000-0000000000a1';
const GA2 = 'aa000000-0000-4000-8000-0000000000a2';
const GB1 = 'bb000000-0000-4000-8000-0000000000b1';

function mundo() {
  const c = cenario();
  c.banco.linhas('dispatch_groups').push(
    { id: GA1, account_id: A.conta, name: 'Eletrônicos' },
    { id: GA2, account_id: A.conta, name: 'Casa' },
    { id: GB1, account_id: B.conta, name: 'Grupo secreto da B' },
  );
  let n = 0;
  const d = (extra: Record<string, unknown>) => {
    n++;
    c.banco.linhas('dispatches').push({
      id: `d0000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
      account_id: A.conta,
      group_id: GA1,
      destination_id: DESTINO_A,
      channel: 'telegram',
      marketplace: 'shopee',
      title: `Produto ${n}`,
      status: 'enviado',
      error: null,
      affiliate_url: `https://s.shopee.com.br/L${n}`,
      created_at: new Date(Date.UTC(2026, 9, 1, 12, n)).toISOString(),
      ...extra,
    });
  };
  return { ...c, d };
}

describe('POST /history', () => {
  it('estado vazio: total 0 e 1 página', async () => {
    const t = mundo();
    const r = await corpo(await t.pedir(A, 'POST', '/history', {}));
    expect(r).toMatchObject({ ok: true, total: 0, paginas: 1, pagina: 1, linhas: [] });
  });

  it('paginação no SERVIDOR: 30 linhas, 25 por página, mais recentes primeiro', async () => {
    const t = mundo();
    for (let i = 0; i < 30; i++) t.d({});
    const p1 = await corpo(await t.pedir(A, 'POST', '/history', {}));
    expect(p1).toMatchObject({ total: 30, paginas: 2, pagina: 1, por_pagina: 25 });
    expect(p1.linhas).toHaveLength(25);
    expect(p1.linhas[0]!.title).toBe('Produto 30');
    const p2 = await corpo(await t.pedir(A, 'POST', '/history', { pagina: 2 }));
    expect(p2.linhas).toHaveLength(5);
    expect(p2.linhas.at(-1)!.title).toBe('Produto 1');
    // sem repetir linha entre páginas
    expect(new Set([...p1.linhas, ...p2.linhas].map((l) => l.id)).size).toBe(30);
  });

  it('por_pagina é limitado a 100 e pelo menos 1', async () => {
    const t = mundo();
    expect((await corpo(await t.pedir(A, 'POST', '/history', { por_pagina: 5000 }))).por_pagina).toBe(100);
    expect((await corpo(await t.pedir(A, 'POST', '/history', { por_pagina: 0 }))).por_pagina).toBe(25);
    expect((await corpo(await t.pedir(A, 'POST', '/history', { pagina: -3 }))).pagina).toBe(1);
  });

  it('traz nome do grupo, nome do destino, canal, status + motivo e link', async () => {
    const t = mundo();
    t.d({ status: 'falhou', error: 'WhatsApp desconectado', channel: 'whatsapp', destination_id: null, group_id: GA2 });
    t.d({});
    const { linhas } = await corpo(await t.pedir(A, 'POST', '/history', {}));
    expect(linhas[1]).toMatchObject({ grupo: 'Casa', destino: null, channel: 'whatsapp', status: 'falhou', error: 'WhatsApp desconectado' });
    expect(linhas[0]).toMatchObject({ grupo: 'Eletrônicos', destino: 'Grupo da A', channel: 'telegram', status: 'enviado', marketplace: 'shopee' });
    expect(linhas[0]!.affiliate_url).toMatch(/^https:\/\/s\.shopee\.com\.br\//);
  });

  describe('filtros', () => {
    function com() {
      const t = mundo();
      t.d({ marketplace: 'shopee', group_id: GA1, status: 'enviado', created_at: '2026-10-01T10:00:00.000Z' });
      t.d({ marketplace: 'aliexpress', group_id: GA1, status: 'falhou', created_at: '2026-10-02T10:00:00.000Z' });
      t.d({ marketplace: 'shopee', group_id: GA2, status: 'falhou', created_at: '2026-10-03T10:00:00.000Z' });
      t.d({ marketplace: 'aliexpress', group_id: GA2, status: 'enviado', created_at: '2026-10-04T10:00:00.000Z' });
      return t;
    }
    const total = async (t: ReturnType<typeof com>, f: Record<string, unknown>) => (await corpo(await t.pedir(A, 'POST', '/history', f))).total;

    it('por loja', async () => {
      const t = com();
      expect(await total(t, { marketplace: 'shopee' })).toBe(2);
      expect(await total(t, { marketplace: 'aliexpress' })).toBe(2);
    });
    it('por grupo', async () => {
      const t = com();
      expect(await total(t, { group_id: GA2 })).toBe(2);
    });
    it('por status', async () => {
      const t = com();
      expect(await total(t, { status: 'falhou' })).toBe(2);
      expect(await total(t, { status: 'enviado' })).toBe(2);
    });
    it('por período (de inclusive, até exclusive)', async () => {
      const t = com();
      expect(await total(t, { de: '2026-10-02T00:00:00.000Z', ate: '2026-10-04T00:00:00.000Z' })).toBe(2);
      expect(await total(t, { de: '2026-10-04T10:00:00.000Z' })).toBe(1);
      expect(await total(t, { ate: '2026-10-02T10:00:00.000Z' })).toBe(1);
    });
    it('combinados', async () => {
      const t = com();
      expect(await total(t, { marketplace: 'shopee', status: 'falhou', group_id: GA2 })).toBe(1);
      expect(await total(t, { marketplace: 'shopee', status: 'falhou', group_id: GA1 })).toBe(0);
    });
    it('a paginação respeita o filtro (total é do filtro, não da tabela)', async () => {
      const t = com();
      const r = await corpo(await t.pedir(A, 'POST', '/history', { status: 'falhou', por_pagina: 1 }));
      expect(r).toMatchObject({ total: 2, paginas: 2 });
      expect(r.linhas).toHaveLength(1);
    });
    it('filtro inválido → 400', async () => {
      const t = com();
      for (const f of [{ marketplace: 'loja-x' }, { status: 'talvez' }, { group_id: 'nao-uuid' }, { de: 'ontem à noite' }]) {
        expect((await t.pedir(A, 'POST', '/history', f)).status, JSON.stringify(f)).toBe(400);
      }
    });
  });

  describe('isolamento conta A × conta B', () => {
    it('cada conta vê só os próprios disparos', async () => {
      const t = mundo();
      t.d({ title: 'da A' });
      t.d({ title: 'da B', account_id: B.conta, group_id: GB1, destination_id: DESTINO_B });
      expect((await corpo(await t.pedir(A, 'POST', '/history', {}))).linhas.map((l) => l.title)).toEqual(['da A']);
      expect((await corpo(await t.pedir(B, 'POST', '/history', {}))).linhas.map((l) => l.title)).toEqual(['da B']);
    });

    it('B filtrando pelo grupo da A não vê nada; account_id injetado é ignorado', async () => {
      const t = mundo();
      t.d({ title: 'da A' });
      const r = await corpo(await t.pedir(B, 'POST', '/history', { group_id: GA1, account_id: A.conta }));
      expect(r.total).toBe(0);
      expect(r.linhas).toEqual([]);
    });

    it('nome de grupo ou destino da A nunca aparece na linha da B (id cruzado no dado)', async () => {
      const t = mundo();
      // dado corrompido: disparo da B apontando para o grupo e o destino da A
      t.d({ title: 'cruzado', account_id: B.conta, group_id: GA1, destination_id: DESTINO_A });
      const [l] = (await corpo(await t.pedir(B, 'POST', '/history', {}))).linhas;
      expect(l).toMatchObject({ title: 'cruzado', grupo: null, destino: null });
      expect(JSON.stringify(l)).not.toMatch(/Eletrônicos|Grupo da A/);
    });

    it('total e páginas da B não contam as linhas da A', async () => {
      const t = mundo();
      for (let i = 0; i < 30; i++) t.d({});
      t.d({ account_id: B.conta, group_id: GB1, destination_id: DESTINO_B });
      expect(await corpo(await t.pedir(B, 'POST', '/history', {}))).toMatchObject({ total: 1, paginas: 1 });
    });
  });

  it('sem login → 401', async () => {
    expect((await mundo().pedir(null, 'POST', '/history', {})).status).toBe(401);
  });
});
