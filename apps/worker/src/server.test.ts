import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarServidor } from './server';

const servidor = criarServidor('teste');
let base = '';

beforeAll(async () => {
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((ok) => servidor.close(() => ok())));

describe('GET /health', () => {
  it('responde 200 com ok=true', async () => {
    const r = await fetch(`${base}/health`);
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as { ok: boolean; versao: string };
    expect(corpo.ok).toBe(true);
    expect(corpo.versao).toBe('teste');
  });

  it('rota desconhecida dá 404', async () => {
    const r = await fetch(`${base}/nada`);
    expect(r.status).toBe(404);
  });
});
