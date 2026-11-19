// Envio de imagem da Página Ponte (Fase 9B.2): tipo real, limite, isolamento por conta, cota e limpeza de imagem solta.
import { BUCKET_IMAGENS_PONTE, MAX_IMAGEM_BYTES, MAX_IMAGENS_POR_CONTA } from '@intelligentflow/core';
import { describe, expect, it } from 'vitest';
import type { ArmazenamentoImagens, ObjetoImagem } from '../src/links/armazenamento';
import { A, B, cenario } from './cenario';

const SUPA = 'https://projeto.supabase.invalid';
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4];
const WEBP = [0x52, 0x49, 0x46, 0x46, 0x10, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50];
const urlPublica = (caminho: string) => `${SUPA}/storage/v1/object/public/${BUCKET_IMAGENS_PONTE}/${caminho}`;

function armazemFalso() {
  const arquivos = new Map<string, { bytes: Uint8Array; tipo: string; criadoEm: string }>();
  let n = 0;
  const armazenamento: ArmazenamentoImagens = {
    supabaseUrl: SUPA,
    async enviar(caminho, bytes, tipo) {
      arquivos.set(caminho, { bytes, tipo, criadoEm: String(1000 + n++).padStart(6, '0') });
      return urlPublica(caminho);
    },
    async listar(contaId): Promise<ObjetoImagem[]> {
      return [...arquivos.entries()]
        .filter(([c]) => c.startsWith(`${contaId}/`))
        .map(([caminho, v]) => ({ caminho, criadoEm: v.criadoEm }))
        .sort((x, y) => x.criadoEm.localeCompare(y.criadoEm));
    },
    async remover(caminho) {
      arquivos.delete(caminho);
    },
  };
  return { arquivos, armazenamento };
}

function mundo(opcoes: { semArmazem?: boolean } = {}) {
  const armazem = armazemFalso();
  const t = cenario({}, { armazenamentoImagens: opcoes.semArmazem ? undefined : armazem.armazenamento });
  const enviar = (quem: { jwt: string } | null, bytes: number[] | Uint8Array, tipo = 'application/octet-stream') =>
    t.app.request('/imagens-ponte', { method: 'POST', headers: { ...(quem ? { authorization: `Bearer ${quem.jwt}` } : {}), 'content-type': tipo }, body: Uint8Array.from(bytes) });
  const json = async (r: Response) => (await r.json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const pagina = async (quem = A, image_url: string | null = null) =>
    ((await json(await t.pedir(quem, 'POST', '/paginas-ponte', { title: 'Ofertas BR', body: 'x', button_text: 'Entrar', image_url }))).pagina as { id: string });
  return { ...t, ...armazem, enviar, json, pagina };
}

describe('POST /imagens-ponte', () => {
  it('guarda PNG na pasta da PRÓPRIA conta, com o tipo detectado, e devolve a URL pública', async () => {
    const t = mundo();
    const r = await t.enviar(A, PNG, 'image/jpeg'); // o Content-Type mandado não vale: vale o conteúdo
    expect(r.status).toBe(201);
    const { url } = await t.json(r);
    expect(url).toMatch(new RegExp(`^${SUPA}/storage/v1/object/public/${BUCKET_IMAGENS_PONTE}/${A.conta}/[0-9a-f-]{36}\\.png$`));
    const [caminho, arquivo] = [...t.arquivos.entries()][0]!;
    expect(caminho.startsWith(`${A.conta}/`)).toBe(true);
    expect(arquivo.tipo).toBe('image/png');
    expect(arquivo.bytes).toEqual(Uint8Array.from(PNG));
  });

  it('aceita WebP', async () => {
    const t = mundo();
    expect((await t.enviar(A, WEBP)).status).toBe(201);
    expect([...t.arquivos.keys()][0]).toMatch(/\.webp$/);
  });

  it('recusa SVG, HTML e texto, mesmo com Content-Type de imagem; nada é guardado', async () => {
    const t = mundo();
    for (const conteudo of ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', '<html></html>', 'oi']) {
      const r = await t.enviar(A, new TextEncoder().encode(conteudo), 'image/png');
      expect(r.status).toBe(400);
      expect((await t.json(r)).erro).toContain('PNG, JPG ou WebP');
    }
    expect(t.arquivos.size).toBe(0);
  });

  it('recusa vazio e arquivo acima de 1 MB, com mensagem em português', async () => {
    const t = mundo();
    expect((await t.enviar(A, [])).status).toBe(400);
    const grande = new Uint8Array(MAX_IMAGEM_BYTES + 10);
    grande.set(PNG);
    const r = await t.enviar(A, grande);
    expect(r.status).toBe(413);
    expect((await t.json(r)).erro).toContain('1 MB');
    const enorme = new Uint8Array(MAX_IMAGEM_BYTES + 5000);
    enorme.set(PNG);
    expect((await t.enviar(A, enorme)).status).toBe(413); // cortado antes, pelo limite de corpo
    expect(t.arquivos.size).toBe(0);
  });

  it('exige login', async () => {
    const t = mundo();
    expect((await t.enviar(null, PNG)).status).toBe(401);
    expect(t.arquivos.size).toBe(0);
  });

  it('sem armazenamento configurado responde 503 explicando o que fazer', async () => {
    const t = mundo({ semArmazem: true });
    const r = await t.enviar(A, PNG);
    expect(r.status).toBe(503);
    expect((await t.json(r)).erro).toContain('link');
  });

  it('cota: no limite, recolhe a imagem solta mais antiga e deixa enviar; sem solta, recusa com 409', async () => {
    const t = mundo();
    for (let i = 0; i < MAX_IMAGENS_POR_CONTA; i++) expect((await t.enviar(A, PNG)).status).toBe(201);
    expect(t.arquivos.size).toBe(MAX_IMAGENS_POR_CONTA);
    const maisAntiga = [...t.arquivos.keys()][0]!;
    expect((await t.enviar(A, PNG)).status).toBe(201); // todas soltas: apaga a mais antiga
    expect(t.arquivos.size).toBe(MAX_IMAGENS_POR_CONTA);
    expect(t.arquivos.has(maisAntiga)).toBe(false);

    // agora TODAS em uso por páginas: nada a recolher
    const t2 = mundo();
    for (let i = 0; i < MAX_IMAGENS_POR_CONTA; i++) {
      const { url } = await t2.json(await t2.enviar(A, PNG));
      expect((await t2.pagina(A, url)).id).toBeTruthy();
    }
    const r = await t2.enviar(A, PNG);
    expect(r.status).toBe(409);
    expect((await t2.json(r)).erro).toContain('Limite de');
    expect(t2.arquivos.size).toBe(MAX_IMAGENS_POR_CONTA);
  });

  it('a cota é por conta: a lotação de A não atrapalha B', async () => {
    const t = mundo();
    for (let i = 0; i < MAX_IMAGENS_POR_CONTA; i++) await t.enviar(A, PNG);
    const r = await t.enviar(B, PNG);
    expect(r.status).toBe(201);
    expect([...t.arquivos.keys()].filter((c) => c.startsWith(`${B.conta}/`))).toHaveLength(1);
  });
});

describe('limpeza da imagem ao trocar ou excluir a página', () => {
  it('trocar a imagem apaga a antiga do Storage; mantém a nova', async () => {
    const t = mundo();
    const velha = (await t.json(await t.enviar(A, PNG))).url as string;
    const nova = (await t.json(await t.enviar(A, WEBP))).url as string;
    const p = await t.pagina(A, velha);
    const r = await t.pedir(A, 'POST', `/paginas-ponte/${p.id}`, { title: 'Ofertas BR', body: 'x', button_text: 'Entrar', image_url: nova });
    expect(r.status).toBe(200);
    expect([...t.arquivos.keys()].map(urlPublica)).toEqual([nova]);
  });

  it('tirar a imagem (campo vazio) e excluir a página também apagam o arquivo', async () => {
    const t = mundo();
    const u1 = (await t.json(await t.enviar(A, PNG))).url as string;
    const p1 = await t.pagina(A, u1);
    await t.pedir(A, 'POST', `/paginas-ponte/${p1.id}`, { title: 'Ofertas BR', body: 'x', button_text: 'Entrar', image_url: '' });
    expect(t.arquivos.size).toBe(0);

    const u2 = (await t.json(await t.enviar(A, PNG))).url as string;
    const p2 = await t.pagina(A, u2);
    expect((await t.pedir(A, 'DELETE', `/paginas-ponte/${p2.id}`)).status).toBe(200);
    expect(t.arquivos.size).toBe(0);
  });

  it('não apaga a imagem se OUTRA página da mesma conta ainda a usa', async () => {
    const t = mundo();
    const u = (await t.json(await t.enviar(A, PNG))).url as string;
    const p1 = await t.pagina(A, u);
    await t.pagina(A, u);
    await t.pedir(A, 'DELETE', `/paginas-ponte/${p1.id}`);
    expect(t.arquivos.size).toBe(1);
  });

  it('link colado de fora (não é do nosso Storage) nunca vai ao Storage', async () => {
    const t = mundo();
    const guardada = (await t.json(await t.enviar(A, PNG))).url as string;
    const p = await t.pagina(A, 'https://cdn.exemplo.invalid/foto.png');
    await t.pedir(A, 'POST', `/paginas-ponte/${p.id}`, { title: 'Ofertas BR', body: 'x', button_text: 'Entrar', image_url: guardada });
    expect(t.arquivos.size).toBe(1);
  });

  it('A não consegue apagar a imagem de B colando a URL dela e excluindo a própria página', async () => {
    const t = mundo();
    const deB = (await t.json(await t.enviar(B, PNG))).url as string;
    const p = await t.pagina(A, deB);
    expect((await t.pedir(A, 'DELETE', `/paginas-ponte/${p.id}`)).status).toBe(200);
    expect([...t.arquivos.keys()].filter((c) => c.startsWith(`${B.conta}/`))).toHaveLength(1);
  });

  it('falha ao apagar do Storage não derruba a edição', async () => {
    const t = mundo();
    const u = (await t.json(await t.enviar(A, PNG))).url as string;
    const p = await t.pagina(A, u);
    t.armazenamento.remover = async () => {
      throw new Error('Storage fora do ar');
    };
    const r = await t.pedir(A, 'DELETE', `/paginas-ponte/${p.id}`);
    expect(r.status).toBe(200);
    expect(t.banco.linhas('bridge_pages')).toHaveLength(0);
  });
});
