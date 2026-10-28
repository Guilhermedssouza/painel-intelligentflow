import { describe, expect, it } from 'vitest';
import { carregarArtigosAjuda, hrefSeguro, lerArtigoAjuda, lerInline } from './ajudaMarkdown';
import { formatarNumeroSuporte, montarSuporte, normalizarNumeroSuporte, SUPORTE_WHATSAPP_PADRAO } from './suporte';

describe('suporte via WhatsApp', () => {
  it('normaliza formatos comuns para 55 + DDD + número', () => {
    expect(normalizarNumeroSuporte('24 99951-2371')).toBe('5524999512371');
    expect(normalizarNumeroSuporte('(24) 99951-2371')).toBe('5524999512371');
    expect(normalizarNumeroSuporte('+55 24 99951-2371')).toBe('5524999512371');
    expect(normalizarNumeroSuporte('5524999512371')).toBe('5524999512371');
    expect(normalizarNumeroSuporte('2433334444')).toBe('552433334444');
  });

  it('rejeita o que não parece telefone brasileiro', () => {
    expect(normalizarNumeroSuporte('')).toBeNull();
    expect(normalizarNumeroSuporte(undefined)).toBeNull();
    expect(normalizarNumeroSuporte('abc')).toBeNull();
    expect(normalizarNumeroSuporte('12345')).toBeNull();
    expect(normalizarNumeroSuporte('1'.repeat(14))).toBeNull();
  });

  it('formata para mostrar na tela', () => {
    expect(formatarNumeroSuporte('5524999512371')).toBe('(24) 99951-2371');
    expect(formatarNumeroSuporte('552433334444')).toBe('(24) 3333-4444');
  });

  it('monta o link wa.me com a mensagem codificada', () => {
    const s = montarSuporte('24 99951-2371');
    expect(s.link).toBe(
      `https://wa.me/5524999512371?text=${encodeURIComponent('Olá, preciso de suporte com o IntelligentFlow.')}`,
    );
    expect(s.numeroFormatado).toBe('(24) 99951-2371');
  });

  it('configuração vazia ou inválida cai no número padrão (o card nunca quebra)', () => {
    expect(montarSuporte(undefined).numero).toBe(SUPORTE_WHATSAPP_PADRAO);
    expect(montarSuporte('lixo').numero).toBe(SUPORTE_WHATSAPP_PADRAO);
  });

  it('o texto da mensagem não escapa do parâmetro text', () => {
    const s = montarSuporte(null, 'oi&x=1#y');
    expect(s.link).toContain('text=oi%26x%3D1%23y');
  });
});

describe('links da ajuda', () => {
  it('aceita https, rota interna e âncora', () => {
    expect(hrefSeguro('https://t.me/BotFather')).toBe('https://t.me/BotFather');
    expect(hrefSeguro('/ajuda/conectar-shopee')).toBe('/ajuda/conectar-shopee');
    expect(hrefSeguro('#passo-2')).toBe('#passo-2');
  });

  it('recusa javascript:, data:, http: e endereço sem protocolo (//site)', () => {
    expect(hrefSeguro('javascript:alert(1)')).toBeNull();
    expect(hrefSeguro('JaVaScRiPt:alert(1)')).toBeNull();
    expect(hrefSeguro('data:text/html,<script>1</script>')).toBeNull();
    expect(hrefSeguro('http://exemplo.com')).toBeNull();
    expect(hrefSeguro('//exemplo.com')).toBeNull();
    expect(hrefSeguro('https://a b.com')).toBeNull();
  });

  it('link inseguro vira só o texto, sem o endereço', () => {
    const itens = lerInline('[clique](javascript:alert(1))');
    expect(itens.some((i) => i.tipo === 'link')).toBe(false);
    expect(JSON.stringify(itens)).not.toContain('javascript');
    expect(itens[0]).toEqual({ tipo: 'texto', texto: 'clique' });
  });
});

describe('leitor de Markdown da ajuda', () => {
  const md = [
    '# Conectar a Shopee',
    '',
    'Resumo da página.',
    '',
    '## Passo a passo',
    '',
    '1. Abra o **painel** da Shopee.',
    '2. Copie o `AppID`.',
    '',
    '- item solto',
    '- outro',
    '',
    '> Atenção: o Secret antigo para de funcionar.',
    '',
    'Veja também [Telegram](/ajuda/conectar-telegram).',
  ].join('\n');

  it('lê título, resumo, listas, aviso e links', () => {
    const a = lerArtigoAjuda('02-conectar-shopee.md', md)!;
    expect(a.slug).toBe('conectar-shopee');
    expect(a.ordem).toBe(2);
    expect(a.titulo).toBe('Conectar a Shopee');
    expect(a.resumo).toBe('Resumo da página.');
    const tipos = a.blocos.map((b) => b.tipo);
    expect(tipos).toEqual(['p', 'h2', 'ol', 'ul', 'aviso', 'p']);
    const ol = a.blocos.find((b) => b.tipo === 'ol');
    expect(ol && ol.tipo === 'ol' ? ol.itens.length : 0).toBe(2);
  });

  it('HTML no texto continua texto (nunca vira tag)', () => {
    const a = lerArtigoAjuda('01-x.md', '# T\n\n<script>alert(1)</script> e <img src=x onerror=alert(1)>')!;
    const p = a.blocos[0];
    expect(p && p.tipo === 'p' ? p.itens : []).toEqual([
      { tipo: 'texto', texto: '<script>alert(1)</script> e <img src=x onerror=alert(1)>' },
    ]);
  });

  it('sem título ou com nome de arquivo inválido, ignora o artigo', () => {
    expect(lerArtigoAjuda('01-x.md', 'só texto')).toBeNull();
    expect(lerArtigoAjuda('01-Nome Ruim.md', '# T')).toBeNull();
    // Só o nome final do arquivo conta: "../" no caminho não vira parte do endereço.
    expect(lerArtigoAjuda('01-../../x.md', '# T')?.slug).toBe('x');
  });

  it('carrega vários arquivos na ordem do prefixo e ignora slug repetido', () => {
    const lista = carregarArtigosAjuda({
      './ajuda/10-b.md': '# B\n\ntexto',
      './ajuda/02-a.md': '# A\n\ntexto',
      './ajuda/03-a.md': '# A de novo\n\ntexto',
      './ajuda/01-quebrado.md': 'sem titulo',
    });
    expect(lista.map((a) => a.slug)).toEqual(['a', 'b']);
    expect(lista[0]?.titulo).toBe('A');
  });
});
