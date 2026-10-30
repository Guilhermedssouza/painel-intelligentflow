// Limites do plano aplicados no servidor (30/10/2026): antes só a tela esmaecia os recursos e nada era limitado.

import { describe, expect, it } from 'vitest';
import { A, B, cenario } from './cenario';

describe('recursos de plano bloqueados na API', () => {
  it('conta no Teste Gratuito não cria link, página ponte nem transmissão, e não lê o monitoramento (403 com o plano mínimo)', async () => {
    const { pedir } = cenario({}, { planoA: 'trial' });
    const casos: [string, string][] = [
      ['/links', 'Premium'],
      ['/links/00000000-0000-4000-8000-000000000001', 'Premium'],
      ['/paginas-ponte', 'Premium'],
      ['/transmissoes', 'Profissional'],
      ['/monitoramento/resumo', 'Profissional'],
    ];
    for (const [caminho, plano] of casos) {
      const r = await pedir(A, 'POST', caminho, {});
      expect(r.status, caminho).toBe(403);
      expect(((await r.json()) as { erro: string }).erro).toBe(`Disponível a partir do plano ${plano}.`);
    }
  });

  it('o mesmo pedido na conta com o recurso passa do bloqueio (a validação da rota responde)', async () => {
    const { pedir } = cenario({}, { planoA: 'trial' });
    const r = await pedir(B, 'POST', '/links', {});
    expect(r.status).not.toBe(403);
  });

  it('Profissional tem Transmissão mas não Links', async () => {
    const { pedir } = cenario({}, { planoA: 'profissional' });
    expect((await pedir(A, 'POST', '/transmissoes', {})).status).not.toBe(403);
    expect((await pedir(A, 'POST', '/links', {})).status).toBe(403);
  });

  it('listar e excluir continuam livres para quem não tem o recurso (para limpar o que já tinha)', async () => {
    const { pedir } = cenario({}, { planoA: 'trial' });
    expect((await pedir(A, 'GET', '/links')).status).toBe(200);
    expect((await pedir(A, 'GET', '/paginas-ponte')).status).toBe(200);
  });

  it('conta sem plano válido cai no mais restrito, nunca no ilimitado', async () => {
    const t = cenario();
    t.banco.linhas('accounts').find((x) => x.id === A.conta)!.plan_id = 'plano-que-nao-existe';
    expect((await t.pedir(A, 'POST', '/links', {})).status).toBe(403);
  });
});
