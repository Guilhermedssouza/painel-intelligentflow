// Conta B não gera QR, não lista grupos, não entra em grupo nem envia pela instância da conta A.
// O worker usa a service_role (sem RLS): o isolamento vem só de pegar a conta do JWT e a instância
// da linha channel_whatsapp dessa conta. Nada que vem no corpo escolhe a instância.

import { describe, expect, it } from 'vitest';
import { A, B, GRUPO_WA_A, INSTANCIA_A, INSTANCIA_B, cenario } from './cenario';

const CONVITE = 'AbCdEfGhIjKlMnOpQrStUv';
// Tentativas de escolher a instância/conta pelo corpo: devem ser ignoradas.
const INJECAO = { instanceName: INSTANCIA_A, instance: INSTANCIA_A, account_id: A.conta, accountId: A.conta };

const ROTAS: [string, unknown][] = [
  ['/wa/estado', INJECAO],
  ['/wa/conectar', { modo: 'qr', ...INJECAO }],
  ['/wa/conectar', { modo: 'codigo', numero: '5511987654321', ...INJECAO }],
  ['/wa/grupos/atualizar', INJECAO],
  ['/wa/convite/consultar', { link: CONVITE, ...INJECAO }],
  ['/wa/convite/entrar', { link: CONVITE, ...INJECAO }],
  ['/wa/desconectar', INJECAO],
  ['/wa/recriar', INJECAO],
];

function preparar() {
  const c = cenario({}, {
    gruposWa: true,
    evolution: {
      grupos: [{ id: '120363000000000002@g.us', subject: 'Grupo B', size: 10 }],
      convites: { [CONVITE]: { id: '120363999999999991@g.us', subject: 'Promo', size: 5 } },
    },
  });
  c.evo.criar(INSTANCIA_A, 'open');
  c.evo.criar(INSTANCIA_B, 'open');
  return c;
}

describe('isolamento entre contas nas rotas /wa', () => {
  it.each(ROTAS)('B em %s só mexe na instância da B', async (rota, corpo) => {
    const { pedir, evo } = preparar();
    await pedir(B, 'POST', rota, corpo);
    const nomes = evo.nomesUsados();
    expect(nomes.length).toBeGreaterThan(0);
    expect(nomes.every((n) => n === INSTANCIA_B)).toBe(true);
    expect(evo.instancias.get(INSTANCIA_A)!.estado).toBe('open'); // a sessão da A segue intacta
  });

  it('B não gera QR da A: o QR guardado da A não aparece para a B', async () => {
    const { pedir, evo } = preparar();
    evo.criar(INSTANCIA_A, 'close');
    evo.criar(INSTANCIA_B, 'open');
    await pedir(A, 'POST', '/wa/conectar', {}); // A tem QR guardado agora
    const b = (await (await pedir(B, 'POST', '/wa/estado')).json()) as any;
    expect(b.status).toBe('conectado');
    expect(b.qr).toBeNull();
    expect(b.instancia).toBe(INSTANCIA_B);
  });

  it('B não lista os grupos da A: Atualizar grupos da B não toca nos destinos da A', async () => {
    const { pedir, banco } = preparar();
    await pedir(B, 'POST', '/wa/grupos/atualizar');
    expect(banco.linhas('destinations').find((d) => d.id === GRUPO_WA_A)).toMatchObject({ active: true, name: 'Ofertas WA da A' });
    const daA = banco.linhas('destinations').filter((d) => d.account_id === A.conta && d.channel === 'whatsapp');
    expect(daA).toHaveLength(1);
  });

  it('B não envia teste pelo grupo da A (404, nada sai pela Evolution)', async () => {
    const { pedir, evo } = preparar();
    const r = await pedir(B, 'POST', `/wa/destinos/${GRUPO_WA_A}/teste`);
    expect(r.status).toBe(404);
    expect(evo.chamadas.some((c) => c.caminho.startsWith('/message/'))).toBe(false);
  });

  it('sem login → 401 em todas as rotas /wa, sem chamar a Evolution', async () => {
    const { pedir, evo } = preparar();
    for (const [rota, corpo] of ROTAS) expect((await pedir(null, 'POST', rota, corpo)).status).toBe(401);
    expect((await pedir(null, 'POST', `/wa/destinos/${GRUPO_WA_A}/teste`)).status).toBe(401);
    expect(evo.chamadas).toHaveLength(0);
  });
});
