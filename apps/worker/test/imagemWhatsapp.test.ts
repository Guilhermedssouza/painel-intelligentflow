import { describe, expect, it } from 'vitest';
import { urlDeImagemParaWhatsapp } from '../src/whatsapp/evolution';

describe('urlDeImagemParaWhatsapp', () => {
  it('troca .webp do Mercado Livre por .jpg', () => {
    expect(urlDeImagemParaWhatsapp('https://http2.mlstatic.com/D_NQ_NP_709113-MLA99494499900_112025-F.webp')).toBe(
      'https://http2.mlstatic.com/D_NQ_NP_709113-MLA99494499900_112025-F.jpg',
    );
  });
  it('não mexe em imagem de outra loja, mesmo sendo webp', () => {
    const u = 'https://cdn.exemplo.com.br/foto.webp';
    expect(urlDeImagemParaWhatsapp(u)).toBe(u);
  });
  it('não mexe em jpg, png nem em endereço sem extensão', () => {
    for (const u of ['https://http2.mlstatic.com/a-F.jpg', 'https://http2.mlstatic.com/a-F.png', 'https://cf.shopee.com.br/file/br-11134207-820l6']) {
      expect(urlDeImagemParaWhatsapp(u)).toBe(u);
    }
  });
  it('não troca domínio que só termina parecido com mlstatic.com', () => {
    const u = 'https://falsomlstatic.com/a-F.webp';
    expect(urlDeImagemParaWhatsapp(u)).toBe(u);
  });
  it('devolve como veio quando a URL é inválida', () => {
    expect(urlDeImagemParaWhatsapp('não é url')).toBe('não é url');
  });
});
