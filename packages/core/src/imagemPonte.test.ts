import { describe, expect, it } from 'vitest';
import { BUCKET_IMAGENS_PONTE, caminhoDaUrlDaConta, caminhoImagemPonte, MAX_IMAGEM_BYTES, tipoDaImagem, validarEnvioImagem } from './imagemPonte';

const bytes = (...v: number[]) => Uint8Array.from(v);
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
const JPG = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10];
const WEBP = [0x52, 0x49, 0x46, 0x46, 0x10, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50];

const CONTA = '11111111-2222-3333-4444-555555555555';
const OUTRA = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const ARQ = '99999999-8888-7777-6666-555555555555';
const SUPA = 'https://projeto.supabase.invalid';
const url = (conta: string, ext = 'png') => `${SUPA}/storage/v1/object/public/${BUCKET_IMAGENS_PONTE}/${conta}/${ARQ}.${ext}`;

describe('tipoDaImagem', () => {
  it('reconhece PNG, JPEG e WebP pelos bytes', () => {
    expect(tipoDaImagem(bytes(...PNG))).toEqual({ tipo: 'image/png', ext: 'png' });
    expect(tipoDaImagem(bytes(...JPG))).toEqual({ tipo: 'image/jpeg', ext: 'jpg' });
    expect(tipoDaImagem(bytes(...WEBP))).toEqual({ tipo: 'image/webp', ext: 'webp' });
  });

  it('recusa SVG, GIF, HTML, RIFF que não é WebP e arquivos curtos', () => {
    const texto = (s: string) => new TextEncoder().encode(s);
    expect(tipoDaImagem(texto('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(tipoDaImagem(texto('GIF89a....'))).toBeNull();
    expect(tipoDaImagem(texto('<html><script>alert(1)</script>'))).toBeNull();
    expect(tipoDaImagem(bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45))).toBeNull(); // RIFF/WAVE
    expect(tipoDaImagem(bytes(0x89, 0x50))).toBeNull();
    expect(tipoDaImagem(new Uint8Array())).toBeNull();
  });
});

describe('validarEnvioImagem', () => {
  it('aceita imagem válida dentro do limite', () => {
    expect(validarEnvioImagem(bytes(...PNG))).toEqual({ ok: true, valor: { tipo: 'image/png', ext: 'png' } });
  });

  it('recusa vazio, grande demais e tipo inválido, com mensagem em português', () => {
    expect(validarEnvioImagem(new Uint8Array())).toEqual({ ok: false, erro: 'O arquivo está vazio.' });
    const grande = new Uint8Array(MAX_IMAGEM_BYTES + 1);
    grande.set(PNG);
    const g = validarEnvioImagem(grande);
    expect(g.ok).toBe(false);
    if (!g.ok) expect(g.erro).toContain('até 1 MB');
    expect(validarEnvioImagem(new TextEncoder().encode('oi, não sou imagem'))).toEqual({ ok: false, erro: 'Envie uma imagem PNG, JPG ou WebP.' });
  });

  it('aceita exatamente o limite', () => {
    const justo = new Uint8Array(MAX_IMAGEM_BYTES);
    justo.set(JPG);
    expect(validarEnvioImagem(justo).ok).toBe(true);
  });
});

describe('caminhoDaUrlDaConta', () => {
  it('monta o caminho e o reconhece na URL pública da própria conta', () => {
    expect(caminhoImagemPonte(CONTA, ARQ, 'webp')).toBe(`${CONTA}/${ARQ}.webp`);
    expect(caminhoDaUrlDaConta(url(CONTA, 'jpg'), SUPA, CONTA)).toBe(`${CONTA}/${ARQ}.jpg`);
  });

  it('não devolve nada para arquivo de OUTRA conta (não apaga o que não é seu)', () => {
    expect(caminhoDaUrlDaConta(url(OUTRA), SUPA, CONTA)).toBeNull();
  });

  it('não devolve nada para link de fora, outro bucket, extensão estranha, query ou traversal', () => {
    expect(caminhoDaUrlDaConta(`https://outro.invalid/storage/v1/object/public/${BUCKET_IMAGENS_PONTE}/${CONTA}/${ARQ}.png`, SUPA, CONTA)).toBeNull();
    expect(caminhoDaUrlDaConta(`${SUPA}/storage/v1/object/public/outro-bucket/${CONTA}/${ARQ}.png`, SUPA, CONTA)).toBeNull();
    expect(caminhoDaUrlDaConta(url(CONTA, 'svg'), SUPA, CONTA)).toBeNull();
    expect(caminhoDaUrlDaConta(`${url(CONTA)}?x=1`, SUPA, CONTA)).toBeNull();
    expect(caminhoDaUrlDaConta(`${SUPA}/storage/v1/object/public/${BUCKET_IMAGENS_PONTE}/${CONTA}/../${OUTRA}/${ARQ}.png`, SUPA, CONTA)).toBeNull();
    expect(caminhoDaUrlDaConta('https://cdn.exemplo.invalid/foto.png', SUPA, CONTA)).toBeNull();
    expect(caminhoDaUrlDaConta(null, SUPA, CONTA)).toBeNull();
    expect(caminhoDaUrlDaConta('lixo', SUPA, CONTA)).toBeNull();
  });
});
