// Grupos: validação no servidor (nome, loja conectada, destino ativo da própria conta, template) e isolamento A × B.

import { beforeEach, describe, expect, it } from 'vitest';
import { A, B, DESTINO_A, DESTINO_B, cenario } from './cenario';
import { adaptadorFalso, conectarLoja, corpoGrupo } from './ajudas';

type Corpo = { ok: boolean; erro?: string; erros?: string[]; grupo?: Record<string, unknown>; active?: boolean };
const corpo = async (r: Response) => (await r.json()) as Corpo;

function preparar() {
  const c = cenario({}, { adaptadores: { shopee: adaptadorFalso('shopee', []), aliexpress: adaptadorFalso('aliexpress', []) } });
  const grupos = (conta?: string) => c.banco.linhas('dispatch_groups').filter((g) => !conta || g.account_id === conta);
  const ligacoes = (grupoId: unknown) => c.banco.linhas('dispatch_group_destinations').filter((l) => l.group_id === grupoId);
  return { ...c, grupos, ligacoes };
}

let c: ReturnType<typeof preparar>;
beforeEach(async () => {
  c = preparar();
  await conectarLoja(c.pedir, A, 'shopee');
  await conectarLoja(c.pedir, B, 'shopee');
});

describe('POST /groups', () => {
  it('sem login → 401', async () => {
    expect((await c.pedir(null, 'POST', '/groups', corpoGrupo('A'))).status).toBe(401);
    expect(c.grupos()).toHaveLength(0);
  });

  it('cria o grupo da conta do JWT, com os destinos ligados', async () => {
    const r = await c.pedir(A, 'POST', '/groups', corpoGrupo('A'));
    expect(r.status).toBe(201);
    const { grupo } = await corpo(r);
    expect(grupo).toMatchObject({ name: 'Grupo da A', account_id: A.conta, marketplaces: ['shopee'], min_sales: 20 });
    expect(c.ligacoes(grupo!.id).map((l) => l.destination_id)).toEqual([DESTINO_A]);
  });

  it('account_id, id e created_at no corpo são ignorados', async () => {
    const r = await c.pedir(A, 'POST', '/groups', { ...corpoGrupo('A'), account_id: B.conta, id: '11111111-1111-4111-8111-111111111111' });
    expect(r.status).toBe(201);
    expect(c.grupos()[0]).toMatchObject({ account_id: A.conta });
    expect(c.grupos()[0]!.id).not.toBe('11111111-1111-4111-8111-111111111111');
    expect(c.grupos(B.conta)).toHaveLength(0);
  });

  describe('validação no servidor (não só no formulário)', () => {
    const casos: [string, Record<string, unknown>, RegExp][] = [
      ['sem nome', { name: '  ' }, /nome/i],
      ['sem loja', { marketplaces: [] }, /marketplace conectado/],
      ['loja não conectada (AliExpress não foi conectada)', { marketplaces: ['shopee', 'aliexpress'] }, /não conectado: aliexpress/],
      ['loja que ainda não tem adaptador', { marketplaces: ['amazon'] }, /não conectado: amazon/],
      ['sem destino', { destination_ids: [] }, /pelo menos um destino/],
      ['template vazio', { template: '  ' }, /template/],
      ['card (Fase 5)', { image_mode: 'card' }, /Fase 5/],
      ['IA (Fase 8)', { ai_copy: true }, /Fase 8/],
      ['desconto fora do limite', { min_discount_pct: 500 }, /Desconto mínimo/],
    ];
    for (const [nome, extra, esperado] of casos) {
      it(`recusa: ${nome}`, async () => {
        const r = await c.pedir(A, 'POST', '/groups', corpoGrupo('A', extra));
        expect(r.status).toBe(400);
        expect((await corpo(r)).erro).toMatch(esperado);
        expect(c.grupos()).toHaveLength(0);
      });
    }

    it('destino de OUTRA conta não pode entrar no grupo (e nada é gravado)', async () => {
      const r = await c.pedir(A, 'POST', '/groups', corpoGrupo('A', { destination_ids: [DESTINO_A, DESTINO_B] }));
      expect(r.status).toBe(400);
      expect((await corpo(r)).erro).toMatch(/não existe ou está inativo/);
      expect(c.grupos()).toHaveLength(0);
      expect(c.banco.linhas('dispatch_group_destinations')).toHaveLength(0);
    });

    it('destino inativo da própria conta também é recusado', async () => {
      c.destino(DESTINO_A).active = false;
      const r = await c.pedir(A, 'POST', '/groups', corpoGrupo('A'));
      expect(r.status).toBe(400);
    });

    it('a loja conectada na conta B não vale para a A', async () => {
      // B conectou só a Shopee; A conecta nada de AliExpress. Conecta AliExpress só na B:
      await conectarLoja(c.pedir, B, 'aliexpress');
      const r = await c.pedir(A, 'POST', '/groups', corpoGrupo('A', { marketplaces: ['aliexpress'] }));
      expect(r.status).toBe(400);
      expect((await c.pedir(B, 'POST', '/groups', corpoGrupo('B', { marketplaces: ['aliexpress'], min_sales: 20 }))).status).toBe(201);
    });

    it('vendas mínimas sem Shopee/AliExpress são zeradas (campo trancado na tela)', async () => {
      // Amazon "conectada" só no banco, para este caso.
      c.banco.linhas('marketplace_credentials').push({ account_id: A.conta, marketplace: 'amazon', status: 'conectado' });
      const r = await c.pedir(A, 'POST', '/groups', corpoGrupo('A', { marketplaces: ['amazon'], min_sales: 99 }));
      expect(r.status).toBe(201);
      expect((await corpo(r)).grupo!.min_sales).toBeNull();
    });
  });
});

describe('POST /groups/:id (salvar)', () => {
  async function criar(quem: typeof A | typeof B = A) {
    const r = await c.pedir(quem, 'POST', '/groups', corpoGrupo(quem === A ? 'A' : 'B'));
    return (await corpo(r)).grupo!.id as string;
  }

  it('atualiza e troca os destinos', async () => {
    const id = await criar();
    const r = await c.pedir(A, 'POST', `/groups/${id}`, corpoGrupo('A', { name: 'Novo nome', max_offers_day: 25 }));
    expect(r.status).toBe(200);
    expect(c.grupos(A.conta)[0]).toMatchObject({ name: 'Novo nome', max_offers_day: 25 });
  });

  it('valida de novo ao salvar', async () => {
    const id = await criar();
    expect((await c.pedir(A, 'POST', `/groups/${id}`, corpoGrupo('A', { destination_ids: [] }))).status).toBe(400);
    expect(c.ligacoes(id)).toHaveLength(1);
  });

  it('B não altera o grupo da A (404) e não deixa rastro', async () => {
    const id = await criar(A);
    const antes = JSON.stringify(c.grupos(A.conta)[0]);
    const r = await c.pedir(B, 'POST', `/groups/${id}`, corpoGrupo('B', { name: 'invadido' }));
    expect(r.status).toBe(404);
    expect(JSON.stringify(c.grupos(A.conta)[0])).toBe(antes);
    expect(c.ligacoes(id).map((l) => l.destination_id)).toEqual([DESTINO_A]);
  });

  it('A não prende o destino da B no próprio grupo ao editar', async () => {
    const id = await criar();
    const r = await c.pedir(A, 'POST', `/groups/${id}`, corpoGrupo('A', { destination_ids: [DESTINO_B] }));
    expect(r.status).toBe(400);
    expect(c.ligacoes(id).map((l) => l.destination_id)).toEqual([DESTINO_A]);
  });

  it('id que não é uuid → 404 (sem erro de banco vazando)', async () => {
    expect((await c.pedir(A, 'POST', '/groups/nao-e-uuid', corpoGrupo('A'))).status).toBe(404);
  });
});

describe('ativar, duplicar e excluir', () => {
  async function criar(quem: typeof A | typeof B = A) {
    return (await corpo(await c.pedir(quem, 'POST', '/groups', corpoGrupo(quem === A ? 'A' : 'B')))).grupo!.id as string;
  }

  it('pausar e ativar', async () => {
    const id = await criar();
    expect((await c.pedir(A, 'POST', `/groups/${id}/active`, { active: false })).status).toBe(200);
    expect(c.grupos(A.conta)[0]!.active).toBe(false);
    expect((await c.pedir(A, 'POST', `/groups/${id}/active`, { active: 'sim' })).status).toBe(400);
  });

  it('duplicar: cópia pausada com os mesmos destinos e outro id', async () => {
    const id = await criar();
    const r = await c.pedir(A, 'POST', `/groups/${id}/duplicate`);
    expect(r.status).toBe(201);
    const copia = (await corpo(r)).grupo!;
    expect(copia).toMatchObject({ name: 'Grupo da A (cópia)', active: false, account_id: A.conta });
    expect(copia.id).not.toBe(id);
    expect(c.ligacoes(copia.id).map((l) => l.destination_id)).toEqual([DESTINO_A]);
    expect(c.grupos(A.conta)).toHaveLength(2);
  });

  it('excluir remove o grupo e as ligações', async () => {
    const id = await criar();
    expect((await c.pedir(A, 'DELETE', `/groups/${id}`)).status).toBe(200);
    expect(c.grupos()).toHaveLength(0);
    expect(c.ligacoes(id)).toHaveLength(0);
    expect((await c.pedir(A, 'DELETE', `/groups/${id}`)).status).toBe(404);
  });

  it('B não pausa, não duplica e não exclui o grupo da A', async () => {
    const id = await criar(A);
    expect((await c.pedir(B, 'POST', `/groups/${id}/active`, { active: false })).status).toBe(404);
    expect((await c.pedir(B, 'POST', `/groups/${id}/duplicate`)).status).toBe(404);
    expect((await c.pedir(B, 'DELETE', `/groups/${id}?account_id=${A.conta}`)).status).toBe(404);
    expect(c.grupos(A.conta)).toHaveLength(1);
    expect(c.grupos(A.conta)[0]!.active).toBe(true);
    expect(c.grupos(B.conta)).toHaveLength(0);
    expect(c.ligacoes(id)).toHaveLength(1);
  });
});

describe('Mercado Livre automático por padrão (item 5a, D)', () => {
  const semCampo = (extra: Record<string, unknown> = {}) => {
    const { ml_require_approval: _tirado, ...resto } = corpoGrupo('A', extra) as Record<string, unknown>;
    return resto;
  };
  const gravado = (id: unknown) => c.grupos().find((g) => g.id === id)!;

  it('grupo NOVO sem o campo nasce automático (false)', async () => {
    const r = await c.pedir(A, 'POST', '/groups', semCampo());
    expect(r.status).toBe(201);
    expect(gravado((await corpo(r)).grupo!.id).ml_require_approval).toBe(false);
  });

  it('grupo novo com true explícito continua exigindo aprovação', async () => {
    const r = await c.pedir(A, 'POST', '/groups', corpoGrupo('A', { ml_require_approval: true }));
    expect(gravado((await corpo(r)).grupo!.id).ml_require_approval).toBe(true);
  });

  it('EDIÇÃO sem o campo mantém true: grupo existente NÃO vira automático', async () => {
    const criado = await corpo(await c.pedir(A, 'POST', '/groups', corpoGrupo('A', { ml_require_approval: true })));
    const id = criado.grupo!.id as string;
    const r = await c.pedir(A, 'POST', `/groups/${id}`, semCampo({ name: 'Renomeado' }));
    expect(r.status).toBe(200);
    expect(gravado(id).name).toBe('Renomeado');
    expect(gravado(id).ml_require_approval).toBe(true);
  });

  it('EDIÇÃO sem o campo mantém false', async () => {
    const id = (await corpo(await c.pedir(A, 'POST', '/groups', corpoGrupo('A', { ml_require_approval: false })))).grupo!.id as string;
    await c.pedir(A, 'POST', `/groups/${id}`, semCampo({ name: 'Outro' }));
    expect(gravado(id).ml_require_approval).toBe(false);
  });

  it('EDIÇÃO sem o campo num grupo com valor nulo (coluna ausente) vira true: falha segura', async () => {
    const id = (await corpo(await c.pedir(A, 'POST', '/groups', corpoGrupo('A', { ml_require_approval: false })))).grupo!.id as string;
    gravado(id).ml_require_approval = null;
    await c.pedir(A, 'POST', `/groups/${id}`, semCampo({ name: 'Nulo' }));
    expect(gravado(id).ml_require_approval).toBe(true);
  });

  it('EDIÇÃO com o campo explícito vale (o dono ainda pode ligar e desligar o freio)', async () => {
    const id = (await corpo(await c.pedir(A, 'POST', '/groups', corpoGrupo('A', { ml_require_approval: true })))).grupo!.id as string;
    await c.pedir(A, 'POST', `/groups/${id}`, corpoGrupo('A', { ml_require_approval: false }));
    expect(gravado(id).ml_require_approval).toBe(false);
    await c.pedir(A, 'POST', `/groups/${id}`, corpoGrupo('A', { ml_require_approval: true }));
    expect(gravado(id).ml_require_approval).toBe(true);
  });

  it('duplicar copia o valor do original (não usa o padrão novo)', async () => {
    const id = (await corpo(await c.pedir(A, 'POST', '/groups', corpoGrupo('A', { ml_require_approval: true })))).grupo!.id as string;
    const r = await c.pedir(A, 'POST', `/groups/${id}/duplicate`, {});
    expect(gravado((await corpo(r)).grupo!.id).ml_require_approval).toBe(true);
  });
});
