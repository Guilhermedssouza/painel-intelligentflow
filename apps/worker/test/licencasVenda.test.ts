// Item 4c, G — data da venda na licença: gerar, listar e prazo de reembolso na lista. Banco em memória sem RLS.
import { describe, expect, it } from 'vitest';
import { A, B } from './cenario';
import { DIA, montar } from './montarLicencas';

describe('G4 gerar grava a data da venda', () => {
  it('sem data: hoje em Brasília; com data: a informada; o log leva a data', async () => {
    const t = montar();
    const a = (await t.gerar()).corpo;
    expect(a.vendida_em).toBe('2026-11-16');
    const b = (await t.gerar({ vendida_em: '2026-11-12' })).corpo;
    expect(b.vendida_em).toBe('2026-11-12');
    expect(t.licencas().map((l) => l.sold_on)).toEqual(['2026-11-16', '2026-11-12']);
    expect(t.banco.linhas('admin_log').map((l) => (l.detail as { vendida_em: string }).vendida_em)).toEqual(['2026-11-16', '2026-11-12']);
  });

  it('data futura, formato ruim: 400 e nada gravado', async () => {
    const t = montar();
    for (const vendida_em of ['2026-11-17', '16/11/2026', '2026-02-30']) expect((await t.gerar({ vendida_em })).r.status, vendida_em).toBe(400);
    expect(t.licencas()).toHaveLength(0);
  });

  it('usuário comum não consegue gerar com data (403)', async () => {
    const t = montar();
    expect((await t.gerar({ vendida_em: '2026-11-12' }, B as unknown as typeof A)).r.status).toBe(403);
    expect(t.licencas()).toHaveLength(0);
  });
});

describe('G4 a lista mostra a data da venda e até quando vale o reembolso', () => {
  it('limite: venda há 7 dias ainda dentro do prazo (último dia = hoje); há 8 dias o prazo acabou ontem', async () => {
    const t = montar();
    await t.gerar({ rotulo: 'dia7', vendida_em: '2026-11-09' });
    await t.gerar({ rotulo: 'dia8', vendida_em: '2026-11-08' });
    const lista = (await (await t.pedir(A, 'GET', '/admin/licencas')).json()) as { licencas: { rotulo: string; vendida_em: string; reembolso_ate: string; base_reembolso: string }[] };
    const por = Object.fromEntries(lista.licencas.map((l) => [l.rotulo, l]));
    expect(por.dia7).toMatchObject({ vendida_em: '2026-11-09', reembolso_ate: '2026-11-16', base_reembolso: 'venda' });
    expect(por.dia8).toMatchObject({ vendida_em: '2026-11-08', reembolso_ate: '2026-11-15', base_reembolso: 'venda' });
  });

  it('licença antiga sem data de venda: o prazo parte do dia de geração', async () => {
    const t = montar();
    const l = (await t.gerar({ rotulo: 'antiga' })).corpo;
    const linha = t.licencas().find((x) => x.id === l.id)!;
    linha.sold_on = null;
    linha.created_at = new Date(t.agora() - 3 * DIA).toISOString();
    const lista = (await (await t.pedir(A, 'GET', '/admin/licencas')).json()) as { licencas: { vendida_em: string | null; base_reembolso: string; reembolso_ate: string }[] };
    expect(lista.licencas[0]).toMatchObject({ vendida_em: null, base_reembolso: 'geracao', reembolso_ate: '2026-11-20' });
  });
});
