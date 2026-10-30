// Middleware de conta + isolamento: o worker usa service_role (sem RLS), então a conta
// precisa vir do JWT em toda rota. Aqui a conta A tenta ler e alterar coisas da conta B.

import { describe, expect, it } from 'vitest';
import { A, B, DESTINO_A, DESTINO_B, TOKEN_A, TOKEN_B, cenario } from './cenario';

describe('middleware exigirConta', () => {
  it('sem Authorization → 401', async () => {
    const { pedir } = cenario();
    const r = await pedir(null, 'POST', '/telegram/desconectar');
    expect(r.status).toBe(401);
  });

  it('JWT inválido → 401', async () => {
    const { pedir } = cenario();
    const r = await pedir({ jwt: 'forjado' }, 'POST', '/telegram/desconectar');
    expect(r.status).toBe(401);
    expect(((await r.json()) as { erro: string }).erro).toMatch(/sessão/i);
  });

  it('esquema diferente de Bearer → 401', async () => {
    const { app } = cenario();
    const r = await app.request('/telegram/desconectar', { method: 'POST', headers: { authorization: `Basic ${A.jwt}` } });
    expect(r.status).toBe(401);
  });

  it('usuário válido sem conta → 403', async () => {
    const { pedir, banco } = cenario();
    banco.tabelas.account_members = banco.linhas('account_members').filter((l) => l.user_id !== A.user);
    const r = await pedir(A, 'POST', '/telegram/desconectar');
    expect(r.status).toBe(403);
  });

  it('/health é público', async () => {
    const { app } = cenario();
    const r = await app.request('/health');
    expect(r.status).toBe(200);
    expect(((await r.json()) as { ok: boolean }).ok).toBe(true);
  });
});

describe('/health e o agendador', () => {
  const health = async (estado: 'iniciando' | 'rodando' | 'falhou') => {
    const r = await cenario({}, { estadoAgendador: () => estado }).app.request('/health');
    return { status: r.status, corpo: (await r.json()) as { ok: boolean; agendador?: string } };
  };

  it('agendador rodando ou iniciando: 200', async () => {
    expect(await health('rodando')).toMatchObject({ status: 200, corpo: { ok: true, agendador: 'rodando' } });
    expect(await health('iniciando')).toMatchObject({ status: 200, corpo: { ok: true, agendador: 'iniciando' } });
  });

  it('agendador que não iniciou: 503 (o container deixa de aparecer healthy), sem expor o motivo', async () => {
    const { status, corpo } = await health('falhou');
    expect(status).toBe(503);
    expect(corpo).toMatchObject({ ok: false, agendador: 'falhou' });
    expect(JSON.stringify(corpo)).not.toMatch(/password|senha|authentication|postgres/i);
  });
});

describe('conta A não lê nem altera nada da conta B', () => {
  it('teste no destino da B → 404 e nada é enviado', async () => {
    const { pedir, tg } = cenario();
    const r = await pedir(A, 'POST', `/telegram/destinos/${DESTINO_B}/teste`);
    expect(r.status).toBe(404);
    expect(tg.chamadas).toHaveLength(0);
  });

  it('account_id no corpo é ignorado: desconectar como A não mexe na B', async () => {
    const { pedir, canal } = cenario();
    const r = await pedir(A, 'POST', '/telegram/desconectar', { account_id: B.conta });
    expect(r.status).toBe(200);
    expect(canal(A.conta).token_ciphertext).toBeNull();
    expect(canal(B.conta).token_ciphertext).not.toBeNull();
    expect(canal(B.conta).status).toBe('conectado');
  });

  it('desconectar como A usa só o token da A no deleteWebhook', async () => {
    const { pedir, tg } = cenario();
    await pedir(A, 'POST', '/telegram/desconectar', { account_id: B.conta });
    expect(tg.chamadas.map((c) => c.token)).toEqual([TOKEN_A]);
  });

  it('conectar como A com account_id da B no corpo grava na A', async () => {
    const { pedir, canal } = cenario({ getMe: { id: 3333333, is_bot: true, username: 'bot_novo', first_name: 'x' } });
    const r = await pedir(A, 'POST', '/telegram/conectar', { token: '3333333:CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC_c', account_id: B.conta });
    expect(r.status).toBe(200);
    expect(canal(A.conta).bot_username).toBe('bot_novo');
    expect(canal(B.conta).bot_username).toBe('bot_da_b');
  });

  it('webhook do setWebhook aponta para a conta do JWT, não para a do corpo', async () => {
    const { pedir, tg } = cenario({ getMe: { id: 3333333, is_bot: true, username: 'bot_novo', first_name: 'x' } });
    await pedir(A, 'POST', '/telegram/conectar', { token: '3333333:CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC_c', account_id: B.conta });
    const set = tg.chamadas.find((c) => c.metodo === 'setWebhook')!;
    expect(set.params.url).toBe(`https://api.exemplo.invalid/tg/${A.conta}`);
  });

  it('adicionar destino como A grava na A, mesmo com account_id da B no corpo', async () => {
    const { pedir, banco } = cenario({
      getChat: { id: -100999, type: 'channel', title: 'Canal novo' },
      getChatMember: { status: 'administrator', user: { id: 1111111, is_bot: true }, can_post_messages: true },
    });
    const r = await pedir(A, 'POST', '/telegram/destinos', { chat: '@canalnovo', account_id: B.conta });
    expect(r.status).toBe(200);
    const novo = banco.linhas('destinations').find((l) => l.external_id === '-100999')!;
    expect(novo.account_id).toBe(A.conta);
  });

  it('adicionar destino com chat_id que a B já tem cria linha separada na A, sem tocar na da B', async () => {
    const { pedir, destino, banco } = cenario({
      getChat: { id: -100222, type: 'supergroup', title: 'Mesmo grupo' },
      getChatMember: { status: 'administrator', user: { id: 1111111, is_bot: true } },
    });
    await pedir(A, 'POST', '/telegram/destinos', { chat: '-100222' });
    expect(destino(DESTINO_B)).toMatchObject({ account_id: B.conta, name: 'Grupo da B' });
    expect(banco.linhas('destinations').filter((l) => l.external_id === '-100222')).toHaveLength(2);
  });

  it('teste no próprio destino usa o token da própria conta', async () => {
    const { pedir, tg } = cenario({ sendMessage: { message_id: 1 } });
    const r = await pedir(B, 'POST', `/telegram/destinos/${DESTINO_B}/teste`);
    expect(r.status).toBe(200);
    expect(tg.chamadas).toHaveLength(1);
    expect(tg.chamadas[0]).toMatchObject({ token: TOKEN_B, metodo: 'sendMessage', params: { chat_id: '-100222' } });
  });

  it('toda consulta do worker nas tabelas da conta filtra por account_id', async () => {
    const { pedir, banco } = cenario({
      sendMessage: { message_id: 1 },
      getMe: { id: 3333333, is_bot: true, username: 'bot_novo', first_name: 'x' },
      getChat: { id: -100999, type: 'channel', title: 'Canal' },
      getChatMember: { status: 'administrator', user: { id: 3333333, is_bot: true } },
    });
    await pedir(A, 'POST', `/telegram/destinos/${DESTINO_A}/teste`);
    await pedir(A, 'POST', '/telegram/conectar', { token: '3333333:CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC_c' });
    await pedir(A, 'POST', '/telegram/destinos', { chat: '@canal_x' });
    await pedir(A, 'POST', '/telegram/desconectar');
    const semFiltro = banco.consultas.filter(
      (q) =>
        q.tabela !== 'account_members' &&
        !(q.op === 'upsert' || q.op === 'insert') && // insert/upsert levam account_id na própria linha
        !q.filtros.some((f) => f.col === 'account_id' && f.op === 'eq' && f.valor === A.conta) &&
        // accounts: a linha da PRÓPRIA conta (suspensão e plano, 30/10/2026); a chave dela é o id
        !(q.tabela === 'accounts' && q.op === 'select' && q.filtros.some((f) => f.col === 'id' && f.op === 'eq' && f.valor === A.conta)) &&
        // plans: catálogo público de planos, sem dado de conta
        !(q.tabela === 'plans' && q.op === 'select') &&
        // única consulta entre contas permitida: "esse bot já está em outra conta?"
        !(q.tabela === 'channel_telegram' && q.filtros.some((f) => f.col === 'account_id' && f.op === 'neq')),
    );
    expect(semFiltro).toEqual([]);
    const gravacoes = banco.consultas.filter((q) => q.op === 'upsert' || q.op === 'insert');
    expect(gravacoes.length).toBeGreaterThan(0);
    for (const l of [...banco.linhas('destinations'), ...banco.linhas('channel_telegram')]) {
      expect([A.conta, B.conta]).toContain(l.account_id);
    }
  });
});

describe('CORS', () => {
  it('libera o painel do Netlify', async () => {
    const { app } = cenario();
    const r = await app.request('/telegram/conectar', {
      method: 'OPTIONS',
      headers: { origin: 'https://painel-intelligentflow.netlify.app', 'access-control-request-method': 'POST' },
    });
    expect(r.headers.get('access-control-allow-origin')).toBe('https://painel-intelligentflow.netlify.app');
  });

  it('libera o painel na Hostgator (painel.intelligentflow.app.br)', async () => {
    const { app } = cenario();
    const r = await app.request('/telegram/conectar', {
      method: 'OPTIONS',
      headers: { origin: 'https://painel.intelligentflow.app.br', 'access-control-request-method': 'POST' },
    });
    expect(r.headers.get('access-control-allow-origin')).toBe('https://painel.intelligentflow.app.br');
  });

  it('libera o painel no endereço atual da Hostgator (intelligentflow.apponline.app.br)', async () => {
    const { app } = cenario();
    const r = await app.request('/telegram/conectar', {
      method: 'OPTIONS',
      headers: { origin: 'https://intelligentflow.apponline.app.br', 'access-control-request-method': 'POST' },
    });
    expect(r.headers.get('access-control-allow-origin')).toBe('https://intelligentflow.apponline.app.br');
  });

  it('não libera um site parecido com o do painel', async () => {
    const { app } = cenario();
    for (const origin of ['https://painel.intelligentflow.app.br.falso.com', 'https://falso-painel.intelligentflow.app.br', 'http://painel.intelligentflow.app.br', 'https://intelligentflow.apponline.app.br.falso.com', 'https://falso.apponline.app.br', 'http://intelligentflow.apponline.app.br']) {
      const r = await app.request('/telegram/conectar', {
        method: 'OPTIONS',
        headers: { origin, 'access-control-request-method': 'POST' },
      });
      expect(r.headers.get('access-control-allow-origin')).not.toBe(origin);
    }
  });

  it('libera o localhost:5173', async () => {
    const { app } = cenario();
    const r = await app.request('/telegram/conectar', {
      method: 'OPTIONS',
      headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'POST' },
    });
    expect(r.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
  });

  it('não libera outra origem', async () => {
    const { app } = cenario();
    const r = await app.request('/telegram/conectar', {
      method: 'OPTIONS',
      headers: { origin: 'https://site-malicioso.example', 'access-control-request-method': 'POST' },
    });
    expect(r.headers.get('access-control-allow-origin')).toBeNull();
  });
});
