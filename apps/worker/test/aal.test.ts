// ADMIN_EXIGE_AAL2: o aal é lido do MESMO token que o getUser aceitou. JWT forjado com payload aal2 morre no getUser (401).

import { describe, expect, it, vi } from 'vitest';
import type { AdminAuth } from '../src/admin/auth';
import { lerConfig, lerFlag } from '../src/config';
import { aalDoJwtJaValidado, criarValidarToken } from '../src/sessao';
import { authFalso } from './authFalso';
import { A, B, cenario } from './cenario';

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
/** JWT de mentira: o payload é o que importa para o teste; a "assinatura" é o que o Supabase falso decide aceitar. */
const jwt = (payload: object, assinatura = 'assinatura') => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.${assinatura}`;

/** Supabase Auth falso: só aceita os tokens da tabela (assinatura "boa"); o resto = 401, como o getUser real. */
function supabaseFalso(aceitos: Record<string, string>, falhaServidor = false) {
  const chamadas: string[] = [];
  return {
    chamadas,
    auth: {
      getUser: async (token: string) => {
        chamadas.push(token);
        if (falhaServidor) return { data: { user: null }, error: { status: 503, message: 'indisponível' } };
        const id = aceitos[token];
        return id ? { data: { user: { id } }, error: null } : { data: { user: null }, error: { status: 401, message: 'invalid JWT' } };
      },
    },
  } as never;
}

const TOKEN_AAL1 = jwt({ sub: A.user, aal: 'aal1' }, 'boa-1');
const TOKEN_AAL2 = jwt({ sub: A.user, aal: 'aal2' }, 'boa-2');
const FORJADO_AAL2 = jwt({ sub: A.user, aal: 'aal2' }, 'assinatura-invalida');

/** A conta A é administradora; o validador é o de verdade, com o Supabase falso. */
function montar(opcoes: { exige: boolean; aceitos?: Record<string, string>; falhaServidor?: boolean }) {
  const supabase = supabaseFalso(opcoes.aceitos ?? { [TOKEN_AAL1]: A.user, [TOKEN_AAL2]: A.user }, opcoes.falhaServidor);
  const ref = { auth: null as unknown as ReturnType<typeof authFalso> };
  const proxy: AdminAuth = {
    criarUsuario: (p) => ref.auth.admin.criarUsuario(p),
    usuarios: () => ref.auth.admin.usuarios(),
    excluirUsuario: (id) => ref.auth.admin.excluirUsuario(id),
  };
  const c = cenario({}, { admin: proxy, adminExigeAal2: opcoes.exige, validarToken: criarValidarToken(supabase) });
  ref.auth = authFalso(c.banco);
  c.banco.linhas('platform_admins').push({ user_id: A.user });
  const pedirComToken = (token: string, caminho = '/admin/contas') => c.app.request(caminho, { headers: { authorization: `Bearer ${token}` } });
  return { ...c, supabase: supabase as unknown as { chamadas: string[] }, pedirComToken };
}

describe('aalDoJwtJaValidado', () => {
  it('lê aal1 e aal2 do payload', () => {
    expect(aalDoJwtJaValidado(jwt({ aal: 'aal2' }))).toBe('aal2');
    expect(aalDoJwtJaValidado(jwt({ aal: 'aal1' }))).toBe('aal1');
  });
  it('sem claim, claim estranha ou token malformado → null (nunca aal2)', () => {
    expect(aalDoJwtJaValidado(jwt({ sub: 'x' }))).toBeNull();
    expect(aalDoJwtJaValidado(jwt({ aal: 'AAL2' }))).toBeNull();
    expect(aalDoJwtJaValidado(jwt({ aal: 2 }))).toBeNull();
    expect(aalDoJwtJaValidado('abc')).toBeNull();
    expect(aalDoJwtJaValidado('a.%%%.c')).toBeNull();
    expect(aalDoJwtJaValidado(`a.${Buffer.from('não é json').toString('base64url')}.c`)).toBeNull();
  });
});

describe('criarValidarToken: o aal só é lido depois do getUser aceitar o token', () => {
  it('JWT com payload aal2 e assinatura inválida → null (o getUser recusou; o aal nem é olhado)', async () => {
    const validar = criarValidarToken(supabaseFalso({ [TOKEN_AAL1]: A.user }));
    expect(await validar(FORJADO_AAL2)).toBeNull();
  });
  it('token aceito → userId do getUser (não o sub do payload) e aal do mesmo token', async () => {
    const t = jwt({ sub: B.user, aal: 'aal2' }, 'boa-x'); // payload diz que é a B...
    const validar = criarValidarToken(supabaseFalso({ [t]: A.user })); // ...mas o Supabase diz que é a A
    expect(await validar(t)).toEqual({ userId: A.user, aal: 'aal2' });
  });
  it('Supabase fora do ar → lança (vira 500, não "sessão expirou")', async () => {
    await expect(criarValidarToken(supabaseFalso({}, true))(TOKEN_AAL2)).rejects.toThrow(/indispon/i);
  });
});

describe('/admin com ADMIN_EXIGE_AAL2 ligado', () => {
  it('JWT aal2 com assinatura inválida → 401 antes de qualquer consulta ao banco', async () => {
    const { pedirComToken, banco, supabase } = montar({ exige: true });
    const r = await pedirComToken(FORJADO_AAL2);
    expect(r.status).toBe(401);
    expect(supabase.chamadas).toEqual([FORJADO_AAL2]); // passou pelo getUser (a única porta)
    expect(banco.consultas).toEqual([]); // nem conta nem platform_admins foram consultadas
  });

  it('JWT aal2 forjado também é 401 com a flag desligada', async () => {
    const { pedirComToken, banco } = montar({ exige: false });
    expect((await pedirComToken(FORJADO_AAL2)).status).toBe(401);
    expect(banco.consultas).toEqual([]);
  });

  it('administrador com sessão aal1 → 403 com mfa_necessario', async () => {
    const { pedirComToken } = montar({ exige: true });
    const r = await pedirComToken(TOKEN_AAL1);
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ ok: false, mfa_necessario: true });
  });

  it('administrador com sessão aal2 → 200', async () => {
    const { pedirComToken } = montar({ exige: true });
    const r = await pedirComToken(TOKEN_AAL2);
    expect(r.status).toBe(200);
    expect(((await r.json()) as { ok: boolean }).ok).toBe(true);
  });

  it('token sem a claim aal → tratado como aal1', async () => {
    const t = jwt({ sub: A.user }, 'boa-3');
    const { pedirComToken } = montar({ exige: true, aceitos: { [t]: A.user } });
    expect((await pedirComToken(t)).status).toBe(403);
  });

  it('quem NÃO é administrador continua com o 403 de sempre, sem pista do MFA', async () => {
    const t = jwt({ sub: B.user, aal: 'aal1' }, 'boa-b');
    const { pedirComToken } = montar({ exige: true, aceitos: { [t]: B.user } });
    const r = await pedirComToken(t);
    expect(r.status).toBe(403);
    const corpo = (await r.json()) as { erro: string; mfa_necessario?: boolean };
    expect(corpo.mfa_necessario).toBeUndefined();
    expect(corpo.erro).toMatch(/permissão/i);
  });

  it('vale para todas as rotas /admin (licenças, escrita)', async () => {
    const { app } = montar({ exige: true });
    for (const [metodo, caminho] of [['GET', '/admin/licencas'], ['POST', '/admin/contas'], ['POST', `/admin/contas/${B.conta}/plano`], ['POST', `/admin/contas/${B.conta}/excluir`]] as const) {
      const r = await app.request(caminho, { method: metodo, headers: { authorization: `Bearer ${TOKEN_AAL1}`, 'content-type': 'application/json' }, body: metodo === 'POST' ? '{}' : undefined });
      expect(r.status, `${metodo} ${caminho}`).toBe(403);
    }
  });

  it('as rotas fora do /admin não pedem aal2', async () => {
    const { pedirComToken } = montar({ exige: true });
    expect((await pedirComToken(TOKEN_AAL1, '/assinatura')).status).toBe(200);
  });
});

describe('/admin com a flag desligada (padrão): nada muda', () => {
  it('administrador com sessão aal1 → 200', async () => {
    const { pedirComToken } = montar({ exige: false });
    expect((await pedirComToken(TOKEN_AAL1)).status).toBe(200);
  });
});

describe('ADMIN_EXIGE_AAL2 na configuração', () => {
  const BASE = {
    SUPABASE_URL: 'https://x.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'k',
    CREDENTIALS_KEY: Buffer.alloc(32, 1).toString('base64'),
    PUBLIC_API_URL: 'https://api.exemplo.invalid/',
  };

  it('ausente ou vazia = desligada (é o rollback)', () => {
    expect(lerConfig({ ...BASE }).adminExigeAal2).toBe(false);
    expect(lerConfig({ ...BASE, ADMIN_EXIGE_AAL2: '' }).adminExigeAal2).toBe(false);
    expect(lerConfig({ ...BASE, ADMIN_EXIGE_AAL2: '  ' }).adminExigeAal2).toBe(false);
  });

  it('1 / true ligam; 0 / false desligam', () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const v of ['1', 'true', 'TRUE', 'sim']) expect(lerFlag(v, 'X')).toBe(true);
    for (const v of ['0', 'false', 'não', 'off']) expect(lerFlag(v, 'X')).toBe(false);
    expect(aviso).not.toHaveBeenCalled();
    aviso.mockRestore();
  });

  it('valor não reconhecido liga (lado seguro) e avisa no log, sem repetir o valor', () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(lerFlag('talvez', 'ADMIN_EXIGE_AAL2')).toBe(true);
    expect(aviso).toHaveBeenCalledTimes(1);
    expect(String(aviso.mock.calls[0]![0])).not.toContain('talvez');
    aviso.mockRestore();
  });
});
