// Item 4c, K — gestão de clientes no /admin: lista com busca/filtros/ordem/alertas, uso por conta sem consulta por linha,
// ficha só do administrador (nunca vai ao cliente nem ao log), histórico pelo admin_log e autorização de todas as rotas.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { A, B } from './cenario';
import { DIA, montar, T0, type Corpo } from './montarLicencas';

const json = async (r: Response) => (await r.json()) as Corpo;
const FICHA = { nome: 'Maria Souza', whatsapp: '+55 (24) 99951-2371', email_contato: 'Maria@Contato.com', origem: 'Indicação do João', notas: 'SENTINELA-NOTAS cliente VIP' };

/** Cria `n` contas de clientes (cada uma com dono, plano e vencimento), para a lista e para o teste de desempenho. */
function criarContas(t: ReturnType<typeof montar>, n: number) {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const id = randomUUID();
    const user = randomUUID();
    t.banco.linhas('accounts').push({ id, name: `Cliente ${i}`, plan_id: i % 2 ? 'premium' : 'basico', plan_expires_on: '2027-03-01', created_at: `2026-10-${String((i % 28) + 1).padStart(2, '0')}T12:00:00Z` });
    t.banco.linhas('account_members').push({ account_id: id, user_id: user, role: 'owner' });
    t.auth.usuarios.push({ id: user, email: `cliente${i}@exemplo.com`, ultimoLogin: null });
    ids.push(id);
  }
  return ids;
}

const lista = async (t: ReturnType<typeof montar>, qs = '') => json(await t.pedir(A, 'GET', `/admin/contas${qs}`));

describe('K7 todas as rotas de administração exigem administrador', () => {
  const ID = '00000000-0000-4000-8000-0000000000aa';
  const rotas: [string, string, unknown?][] = [
    ['GET', '/admin/contas'],
    ['GET', `/admin/contas/${ID}`],
    ['POST', `/admin/contas/${ID}/ficha`, FICHA],
    ['POST', `/admin/contas/${ID}/bonus`, { plano: 'premium', dias: 5 }],
    ['POST', `/admin/contas/${ID}/vencimento`, { vencimento: '2026-12-31' }],
    ['POST', `/admin/contas/${ID}/plano`, { plano: 'premium' }],
    ['POST', `/admin/contas/${ID}/suspensao`, { suspender: true }],
    ['POST', `/admin/contas/${ID}/excluir`, { confirmacao: 'x' }],
    ['POST', '/admin/contas', { email: 'a@b.co', senha: '1234567890', plano: 'basico' }],
    ['GET', '/admin/licencas'],
    ['POST', '/admin/licencas', { plano: 'basico', dias: 30, valida_ate: '2026-12-16', rotulo: 'x' }],
    ['POST', `/admin/licencas/${ID}/revogar`, {}],
    ['POST', `/admin/licencas/${ID}/reembolsar`, { motivo: 'x', valor: 'y' }],
  ];
  it('usuário comum leva 403 e deslogado 401, em TODAS, e nada muda no banco', async () => {
    const t = montar();
    const antes = JSON.stringify(t.banco.tabelas);
    for (const [m, p, b] of rotas) {
      expect((await t.pedir(B, m, p, b)).status, `${m} ${p} (comum)`).toBe(403);
      expect((await t.pedir(null, m, p, b)).status, `${m} ${p} (deslogado)`).toBe(401);
    }
    expect(JSON.stringify(t.banco.tabelas)).toBe(antes);
  });
  it('a tabela cobre todas as rotas /admin que o worker registra (rota nova sem teste de autorização falha aqui)', () => {
    const dir = join(__dirname, '../src/admin');
    const fontes = readdirSync(dir).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
    const declaradas = [...fontes.matchAll(/app\.(get|post|put|delete)\('(\/admin\/[^']*)'/g)].map((m) => `${m[1]!.toUpperCase()} ${m[2]!.replace(/:id/g, ':ID')}`);
    const testadas = rotas.map(([m, p]) => `${m} ${p.replace(ID, ':ID')}`);
    expect(declaradas.length).toBeGreaterThan(10);
    for (const d of declaradas) expect(testadas, d).toContain(d);
  });
});

describe('K6 ficha do cliente', () => {
  it('salva limpa (WhatsApp só em dígitos, e-mail em minúsculas) e o detalhe devolve tudo, com as observações', async () => {
    const t = montar();
    const r = await t.pedir(A, 'POST', `/admin/contas/${B.conta}/ficha`, FICHA);
    expect(r.status).toBe(200);
    expect(t.banco.linhas('customer_profiles')[0]).toMatchObject({ account_id: B.conta, full_name: 'Maria Souza', whatsapp: '5524999512371', contact_email: 'maria@contato.com', sale_origin: 'Indicação do João', notes: 'SENTINELA-NOTAS cliente VIP', updated_by: A.user });
    const d = await json(await t.pedir(A, 'GET', `/admin/contas/${B.conta}`));
    expect(d.ficha).toEqual({ nome: 'Maria Souza', whatsapp: '5524999512371', email_contato: 'maria@contato.com', origem: 'Indicação do João', notas: 'SENTINELA-NOTAS cliente VIP' });
  });
  it('editar de novo atualiza a MESMA linha (uma ficha por conta)', async () => {
    const t = montar();
    await t.pedir(A, 'POST', `/admin/contas/${B.conta}/ficha`, FICHA);
    await t.pedir(A, 'POST', `/admin/contas/${B.conta}/ficha`, { ...FICHA, notas: 'nova' });
    expect(t.banco.linhas('customer_profiles')).toHaveLength(1);
    expect(t.banco.linhas('customer_profiles')[0]!.notes).toBe('nova');
  });
  it('o log guarda SÓ os nomes dos campos alterados, nunca o dado pessoal; sem mudança, sem log', async () => {
    const t = montar();
    await t.pedir(A, 'POST', `/admin/contas/${B.conta}/ficha`, FICHA);
    await t.pedir(A, 'POST', `/admin/contas/${B.conta}/ficha`, { ...FICHA, notas: 'outra' });
    await t.pedir(A, 'POST', `/admin/contas/${B.conta}/ficha`, { ...FICHA, notas: 'outra' }); // igual: nada a registrar
    const logs = t.banco.linhas('admin_log').filter((x) => x.action === 'editar_ficha');
    expect(logs.map((l) => l.detail)).toEqual([{ campos: ['nome', 'whatsapp', 'email_contato', 'origem', 'notas'] }, { campos: ['notas'] }]);
    const todo = JSON.stringify(t.banco.linhas('admin_log'));
    for (const dado of ['Maria Souza', '5524999512371', 'maria@contato.com', 'Indicação do João', 'SENTINELA', 'outra']) expect(todo, dado).not.toContain(dado);
  });
  it('dado inválido: 400 e nada gravado; conta inexistente: 404; id ruim: 400', async () => {
    const t = montar();
    for (const ruim of [{ whatsapp: '123' }, { email_contato: 'x' }, { nome: 'x'.repeat(121) }, { notas: 'x'.repeat(2001) }, { nome: 5 }]) {
      expect((await t.pedir(A, 'POST', `/admin/contas/${B.conta}/ficha`, ruim)).status, JSON.stringify(ruim).slice(0, 40)).toBe(400);
    }
    expect(t.banco.linhas('customer_profiles')).toHaveLength(0);
    expect((await t.pedir(A, 'POST', `/admin/contas/00000000-0000-4000-8000-000000000000/ficha`, FICHA)).status).toBe(404);
    expect((await t.pedir(A, 'POST', `/admin/contas/x/ficha`, FICHA)).status).toBe(400);
  });
  it('a ficha NUNCA chega ao cliente: nenhuma resposta das rotas dele a contém, e só o código do /admin lê a tabela', async () => {
    const t = montar();
    await t.pedir(A, 'POST', `/admin/contas/${B.conta}/ficha`, FICHA);
    for (const rota of ['/assinatura', '/grupos', '/automacoes', '/historico', '/canais/telegram', '/avisos', '/dashboard']) {
      const r = await t.pedir(B, 'GET', rota);
      const corpo = await r.text();
      for (const dado of ['SENTINELA', 'Maria Souza', '5524999512371', 'maria@contato.com', 'Indicação do João']) expect(corpo, `${rota} vaza ${dado}`).not.toContain(dado);
    }
    // a tabela só é citada pelo código de administração
    const raiz = join(__dirname, '../src');
    const achados: string[] = [];
    const varrer = (dir: string) => {
      for (const nome of readdirSync(dir)) {
        const caminho = join(dir, nome);
        if (statSync(caminho).isDirectory()) varrer(caminho);
        else if (nome.endsWith('.ts') && readFileSync(caminho, 'utf8').includes('customer_profiles')) achados.push(caminho.replace(raiz, ''));
      }
    };
    varrer(raiz);
    expect(achados).toEqual(['/admin/clientes.ts']);
  });
});

describe('K6 histórico do cliente a partir do log', () => {
  it('traz licenças usadas, trocas de plano, suspensões, bônus, reembolso e ficha, só desta conta, mais recente primeiro', async () => {
    const t = montar();
    // O banco de verdade põe `created_at = now()` no admin_log; o banco em memória não, então carimbo a cada passo.
    const carimbar = () => t.banco.linhas('admin_log').forEach((x) => (x.created_at ??= new Date(t.agora()).toISOString()));
    const l = (await t.gerar({ plano: 'basico', dias: 30, bonus_plano: 'premium', bonus_dias: 10 })).corpo;
    await t.resgatar(B, l.licenca);
    carimbar();
    t.avancar(1000);
    await t.pedir(A, 'POST', `/admin/contas/${B.conta}/plano`, { plano: 'premium' });
    carimbar();
    t.avancar(1000);
    await t.pedir(A, 'POST', `/admin/contas/${B.conta}/suspensao`, { suspender: true, motivo: 'teste' });
    carimbar();
    t.avancar(1000);
    await t.pedir(A, 'POST', `/admin/contas/${B.conta}/ficha`, FICHA);
    carimbar();
    // log de OUTRA conta não aparece
    t.banco.linhas('admin_log').push({ id: 999, action: 'suspender_conta', target_account_id: A.conta, created_at: new Date(T0).toISOString(), detail: {} });
    const d = await json(await t.pedir(A, 'GET', `/admin/contas/${B.conta}`));
    expect(d.historico.map((h: Corpo) => h.tipo)).toEqual(['ficha', 'suspensao', 'plano', 'licenca']);
    expect(d.historico[3]).toMatchObject({ titulo: 'Licença usada na renovação' });
    expect(d.historico[2].detalhe).toContain('→ Premium');
    expect(JSON.stringify(d.historico)).not.toContain(l.licenca);
  });
  it('é UMA consulta ao log, filtrada pela conta e limitada', async () => {
    const t = montar();
    const antes = t.banco.consultas.length;
    await t.pedir(A, 'GET', `/admin/contas/${B.conta}`);
    const logs = t.banco.consultas.slice(antes).filter((c) => c.tabela === 'admin_log');
    expect(logs).toHaveLength(1);
    expect(logs[0]!.filtros).toEqual([{ col: 'target_account_id', op: 'eq', valor: B.conta }]);
  });
  it('conta que não existe: 404', async () => {
    const t = montar();
    expect((await t.pedir(A, 'GET', '/admin/contas/00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });
});

describe('K2 lista: busca, filtros e ordem', () => {
  it('sem parâmetros: todas as contas (como antes), com ficha e uso', async () => {
    const t = montar();
    await t.pedir(A, 'POST', `/admin/contas/${B.conta}/ficha`, FICHA);
    const corpo = await lista(t);
    expect(corpo.contas).toHaveLength(2);
    expect(corpo.total).toBe(2);
    expect(corpo.truncado).toBe(false);
    const b = corpo.contas.find((c: Corpo) => c.id === B.conta);
    expect(b.ficha).toEqual({ nome: 'Maria Souza', whatsapp: '5524999512371', email_contato: 'maria@contato.com', origem: 'Indicação do João', notas: null });
    expect(b.ficha_tem_notas).toBe(true);
    expect(JSON.stringify(corpo)).not.toContain('SENTINELA-NOTAS'); // observações só no detalhe
    expect(b.uso).toEqual({ grupos: 0, disparos_30d: 0, whatsapp_conectado: false });
  });
  it('busca por nome, e-mail de login e WhatsApp (formatado ou não)', async () => {
    const t = montar();
    await t.pedir(A, 'POST', `/admin/contas/${B.conta}/ficha`, FICHA);
    for (const q of ['Cliente B', 'cliente-b@exemplo', 'souza', '99951', '(24)%2099951-2371', 'maria%40contato']) expect((await lista(t, `?busca=${q}`)).contas.map((c: Corpo) => c.id), q).toEqual([B.conta]);
    expect((await lista(t, '?busca=ninguem')).contas).toEqual([]);
  });
  it('filtros: vencendo em 7 dias (7 dentro, 8 fora), suspensas, em bônus, bloqueadas', async () => {
    const t = montar();
    const [c1, c2, c3, c4] = criarContas(t, 4);
    const conta = (id: string) => t.contaDe(id);
    conta(c1!).plan_expires_on = '2026-11-23'; // hoje + 7
    conta(c2!).plan_expires_on = '2026-11-24'; // hoje + 8
    conta(c3!).suspended_at = '2026-11-10T00:00:00Z';
    Object.assign(conta(c4!), { plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: '2026-12-01', bonus_used_at: '2026-11-01T00:00:00Z' });
    t.contaDe(B.conta).plan_expires_on = '2026-10-01'; // bloqueada (passou a carência)
    const ids = async (f: string) => (await lista(t, `?filtro=${f}`)).contas.map((c: Corpo) => c.id).sort();
    expect(await ids('vencendo_7d')).toEqual([c1!]);
    expect(await ids('suspensas')).toEqual([c3!]);
    expect(await ids('em_bonus')).toEqual([c4!]);
    expect(await ids('bloqueadas')).toEqual([B.conta]);
    expect((await lista(t, '?filtro=bobagem')).contas).toHaveLength(6); // filtro desconhecido é ignorado
  });
  it('filtro por plano e ordenação por vencimento, criação e último acesso', async () => {
    const t = montar();
    const [c1, c2, c3] = criarContas(t, 3);
    t.contaDe(c1!).plan_expires_on = '2026-12-20';
    t.contaDe(c2!).plan_expires_on = '2026-11-20';
    t.contaDe(c3!).plan_expires_on = '2027-01-20';
    expect((await lista(t, '?plano=premium')).contas.every((c: Corpo) => c.plano === 'premium')).toBe(true);
    const por = async (o: string) => (await lista(t, `?ordem=${o}`)).contas.map((c: Corpo) => c.id).filter((id: string) => [c1, c2, c3].includes(id));
    expect(await por('vencimento')).toEqual([c2, c1, c3]);
    t.contaDe(c1!).created_at = '2026-11-01T00:00:00Z';
    t.contaDe(c2!).created_at = '2026-11-15T00:00:00Z';
    t.contaDe(c3!).created_at = '2026-11-10T00:00:00Z';
    expect(await por('criada_em')).toEqual([c2, c3, c1]);
    t.auth.usuarios.find((u) => u.email === 'cliente0@exemplo.com')!.ultimoLogin = '2026-11-14T00:00:00Z';
    t.auth.usuarios.find((u) => u.email === 'cliente2@exemplo.com')!.ultimoLogin = '2026-11-16T00:00:00Z';
    expect(await por('ultimo_acesso')).toEqual([c3, c1, c2]);
  });
});

describe('K5 alertas do topo valem para TODAS as contas, mesmo com filtro', () => {
  it('conta vencendo, bloqueadas e bônus terminando em 3 dias (3 dentro, 4 fora)', async () => {
    const t = montar();
    const [c1, c2, c3, c4] = criarContas(t, 4);
    t.contaDe(c1!).plan_expires_on = '2026-11-20';
    t.contaDe(B.conta).plan_expires_on = '2026-10-01';
    for (const [id, ate] of [[c2, '2026-11-19'], [c3, '2026-11-20']] as const) Object.assign(t.contaDe(id!), { plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: ate, bonus_used_at: '2026-11-01T00:00:00Z' });
    Object.assign(t.contaDe(c4!), { plan_id: 'premium', paid_plan_id: 'basico', bonus_ends_on: '2026-11-10', bonus_used_at: '2026-11-01T00:00:00Z' }); // venceu e o job não voltou
    const esperado = { vencendo_7d: 1, bonus_vencido_sem_voltar: 1, bloqueadas: 1, bonus_terminando_3d: 1 };
    expect((await lista(t)).alertas).toEqual(esperado);
    expect((await lista(t, '?filtro=suspensas&busca=nada')).alertas).toEqual(esperado);
  });
});

describe('K3/K4 desempenho: sem consulta por linha', () => {
  async function consultasDaLista(n: number) {
    const t = montar();
    const ids = criarContas(t, n);
    for (const id of ids) {
      t.banco.linhas('dispatch_groups').push({ id: randomUUID(), account_id: id });
      t.banco.linhas('dispatches').push({ id: randomUUID(), account_id: id, status: 'enviado', created_at: new Date(T0 - DIA).toISOString() });
    }
    let chamadasAuth = 0;
    const usuarios = t.auth.admin.usuarios;
    t.auth.admin.usuarios = async () => (chamadasAuth++, usuarios());
    const antes = t.banco.consultas.length;
    const rpcAntes = t.banco.rpcChamadas.length;
    const corpo = await lista(t, '?busca=cliente&ordem=vencimento');
    const consultas = t.banco.consultas.slice(antes).filter((c) => !['platform_admins'].includes(c.tabela)).map((c) => c.tabela).sort();
    return { corpo, consultas, rpc: t.banco.rpcChamadas.length - rpcAntes, auth: chamadasAuth };
  }
  it('o número de consultas ao banco, à função de uso e ao Auth é o MESMO com 3 e com 60 contas', async () => {
    const pouco = await consultasDaLista(3);
    const muito = await consultasDaLista(60);
    expect(muito.corpo.contas.length).toBe(61); // as 60 criadas + a conta B ("Cliente B" também casa com a busca)
    expect(muito.consultas).toEqual(pouco.consultas);
    expect(muito.rpc).toBe(1);
    expect(pouco.rpc).toBe(1);
    expect(muito.auth).toBe(1);
    expect(muito.consultas.length).toBeLessThan(10);
  });
  it('uso por conta: grupos, posts enviados nos últimos 30 dias (29 dentro, 31 fora; só "enviado") e WhatsApp', async () => {
    const t = montar();
    const [c] = criarContas(t, 1);
    t.banco.linhas('dispatch_groups').push({ id: randomUUID(), account_id: c }, { id: randomUUID(), account_id: c });
    const post = (dias: number, status = 'enviado') => t.banco.linhas('dispatches').push({ id: randomUUID(), account_id: c, status, created_at: new Date(T0 - dias * DIA).toISOString() });
    post(0);
    post(29);
    post(31);
    post(1, 'falhou');
    t.banco.linhas('channel_whatsapp').push({ account_id: c, status: 'conectado' });
    const conta = (await lista(t)).contas.find((x: Corpo) => x.id === c);
    expect(conta.uso).toEqual({ grupos: 2, disparos_30d: 2, whatsapp_conectado: true });
    expect(t.banco.rpcChamadas.at(-1)!.args.p_desde).toBe(new Date(T0 - 30 * DIA).toISOString());
  });
});

describe('K resiliência e limites', () => {
  it('sem a migration 0033 (função e tabela ausentes) a lista continua e avisa', async () => {
    const t = montar();
    delete t.banco.funcoes.admin_uso_por_conta;
    const corpo = await lista(t);
    expect(corpo.contas).toHaveLength(2);
    expect(corpo.aviso).toMatch(/0033/);
    expect(corpo.contas[0].uso).toBeNull();
  });
  it('com 500 contas a lista avisa que cortou (antes cortava em silêncio)', async () => {
    const t = montar();
    criarContas(t, 498); // + A e B = 500
    expect((await lista(t)).truncado).toBe(true);
    const t2 = montar();
    criarContas(t2, 497);
    expect((await lista(t2)).truncado).toBe(false);
  });
  it('as ações que já existiam seguem: suspender, ajustar vencimento, trocar plano e excluir com confirmação', async () => {
    const t = montar();
    expect((await t.pedir(A, 'POST', `/admin/contas/${B.conta}/suspensao`, { suspender: true, motivo: 'x' })).status).toBe(200);
    expect((await t.pedir(A, 'POST', `/admin/contas/${B.conta}/vencimento`, { vencimento: '2026-12-31' })).status).toBe(200);
    expect((await t.pedir(A, 'POST', `/admin/contas/${B.conta}/plano`, { plano: 'premium' })).status).toBe(200);
    expect((await t.pedir(A, 'POST', `/admin/contas/${B.conta}/excluir`, { confirmacao: 'errado' })).status).toBe(400);
    expect((await t.pedir(A, 'POST', `/admin/contas/${B.conta}/excluir`, { confirmacao: 'cliente-b@exemplo.com' })).status).toBe(200);
  });
});
