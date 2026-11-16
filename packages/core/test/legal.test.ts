import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import migrationAceiteAnterior from '../../../supabase/migrations/0020_aceite_termos.sql?raw';
// A migration MAIS NOVA que recria handle_new_user. Texto novo = migration nova = troque este import.
import migrationAceite from '../../../supabase/migrations/0023_termos_versao_2026_11_16.sql?raw';
import contato from '../../../apps/web/src/legal/contato.md?raw';
import privacidade from '../../../apps/web/src/legal/privacidade.md?raw';
import termos from '../../../apps/web/src/legal/termos.md?raw';
import {
  DOCUMENTOS_LEGAIS,
  dataPorExtenso,
  formatarNumeroSuporte,
  lerArtigoAjuda,
  pendenciasDoTexto,
  SUPORTE_WHATSAPP_PADRAO,
  validarCadastro,
  VERSAO_TERMOS,
  type Bloco,
  type Inline,
  type FormularioCadastro,
} from '../src';

const TEXTOS: Record<string, string> = { termos, privacidade, contato };
const ok: FormularioCadastro = { nome: ' Ana ', email: ' ana@exemplo.com ', senha: '12345678', confirmar: '12345678', aceitouTermos: true };

describe('cadastro: aceite dos termos', () => {
  it('sem marcar a caixa o cadastro não é enviado', () => {
    const r = validarCadastro({ ...ok, aceitouTermos: false });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toMatch(/Termos de uso/);
  });

  it('só `true` vale como aceite (valor vindo de fora do TypeScript não passa)', () => {
    for (const v of [undefined, null, 'true', 1, 'on']) {
      expect(validarCadastro({ ...ok, aceitouTermos: v as unknown as boolean }).ok).toBe(false);
    }
  });

  it('com a caixa marcada manda o nome e a versão dos termos nos metadados', () => {
    const r = validarCadastro(ok);
    expect(r).toEqual({ ok: true, valor: { email: 'ana@exemplo.com', senha: '12345678', metadados: { name: 'Ana', terms_version: VERSAO_TERMOS } } });
  });

  it('a data do aceite nunca sai do navegador (quem grava é o banco)', () => {
    const r = validarCadastro(ok);
    if (!r.ok) throw new Error('deveria passar');
    expect(Object.keys(r.valor.metadados).sort()).toEqual(['name', 'terms_version']);
  });

  it('mantém as regras antigas do formulário, antes do aceite', () => {
    const erro = (f: Partial<FormularioCadastro>) => {
      const r = validarCadastro({ ...ok, ...f });
      return r.ok ? null : r.erro;
    };
    expect(erro({ nome: '  ' })).toBe('Informe seu nome.');
    expect(erro({ email: 'ana@' })).toBe('Informe um email válido.');
    expect(erro({ senha: '1234567', confirmar: '1234567' })).toBe('A senha precisa ter pelo menos 8 caracteres.');
    expect(erro({ confirmar: 'outra-senha' })).toBe('As senhas não conferem.');
  });
});

describe('versão dos documentos', () => {
  it('é uma data real no formato que o banco aceita (check da migration 0020)', () => {
    expect(VERSAO_TERMOS).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(dataPorExtenso(VERSAO_TERMOS)).not.toBeNull();
  });

  // O banco só grava o aceite de versão que está na lista do gatilho. Se a data mudar aqui sem migration nova,
  // os cadastros ficam sem aceite, em silêncio. Migration nova com a lista? Aponte o import deste arquivo para ela.
  const versoesDa = (sql: string) => {
    const lista = /versoes_conhecidas constant text\[\] := array\[([^\]]*)\]/.exec(sql)?.[1] ?? '';
    return [...lista.matchAll(/'([^']+)'/g)].map((m) => m[1] ?? '');
  };

  it('está na lista de versões que o gatilho do banco conhece', () => {
    const versoes = versoesDa(migrationAceite);
    expect(versoes.length).toBeGreaterThan(0);
    expect(versoes).toContain(VERSAO_TERMOS);
    for (const v of versoes) expect(dataPorExtenso(v), v).not.toBeNull();
  });

  it('a migration nova ACRESCENTA a data: nenhuma versão já publicada sai da lista, e a atual é a mais recente', () => {
    const antes = versoesDa(migrationAceiteAnterior);
    const agora = versoesDa(migrationAceite);
    expect(antes.length).toBeGreaterThan(0);
    for (const v of antes) expect(agora, `versão ${v} sumiu da lista`).toContain(v);
    expect(agora.length).toBeGreaterThan(antes.length);
    expect([...agora].sort().at(-1)).toBe(VERSAO_TERMOS);
  });

  // Trava "texto mudou = nova data": a impressão digital dos três textos fica presa à versão. Mudou uma vírgula em
  // qualquer um deles? Este teste falha até você (1) trocar VERSAO_TERMOS, (2) criar a migration com a data na lista
  // e (3) atualizar a versão e a impressão aqui embaixo (a mensagem do erro traz a impressão nova).
  it('os textos publicados são exatamente os desta versão (mudou o texto → nova data + nova migration)', () => {
    // Fim de linha normalizado: o checkout no Windows (CRLF) não muda a impressão.
    const impressao = createHash('sha256').update([termos, privacidade, contato].join('\n---\n').replace(/\r\n/g, '\n')).digest('hex');
    expect({ versao: VERSAO_TERMOS, impressao }).toEqual({ versao: '2026-11-16', impressao: 'bd355763ce2098c3c0bc7bb733363cfa09e9e5dbce05246cef8bd429acd55dde' });
  });

  it('escreve a data por extenso e recusa data que não existe', () => {
    expect(dataPorExtenso('2026-11-14')).toBe('14 de novembro de 2026');
    expect(dataPorExtenso('2026-03-01')).toBe('1 de março de 2026');
    expect(dataPorExtenso('2026-02-30')).toBeNull();
    expect(dataPorExtenso('2026-13-01')).toBeNull();
    expect(dataPorExtenso('14/11/2026')).toBeNull();
  });
});

describe('pendências do texto', () => {
  it('lista os campos a preencher, sem repetir', () => {
    expect(pendenciasDoTexto('a [PREENCHER: nome completo] b [PREENCHER: cidade/UF] c [PREENCHER: nome completo]')).toEqual(['nome completo', 'cidade/UF']);
    expect(pendenciasDoTexto('[PREENCHER]')).toEqual(['sem descrição']);
    expect(pendenciasDoTexto('texto pronto')).toEqual([]);
  });
});

describe('privacidade: o que acontece na exclusão da conta (item 2b, 16/11/2026)', () => {
  const secao8 = /## 8\. Por quanto tempo\n([\s\S]*?)\n## 9\./.exec(privacidade)?.[1] ?? '';
  it('a conexão do WhatsApp é removida automaticamente, e a falha tem destino dito', () => {
    expect(secao8).toContain('automaticamente');
    expect(secao8).toMatch(/Se a remoção automática falhar/);
    expect(secao8).not.toMatch(/manualmente, em seguida/);
  });
  it('diz que o clique no botão da página ponte também é registrado, sem IP', () => {
    expect(privacidade).toMatch(/botão da página ponte/);
    expect(privacidade).toContain('Não guardamos o endereço IP');
  });
});

describe('textos legais do painel', () => {
  const rotasInternas = new Set(DOCUMENTOS_LEGAIS.map((d) => d.rota));
  const inlinesDe = (b: Bloco): Inline[] => (b.tipo === 'ul' || b.tipo === 'ol' ? b.itens.flat() : b.tipo === 'p' || b.tipo === 'aviso' ? b.itens : []);
  const linksDe = (blocos: Bloco[]) => blocos.flatMap(inlinesDe).flatMap((i) => (i.tipo === 'link' ? [i.href] : []));

  it('há um texto para cada documento da lista, e nenhum a mais', () => {
    expect(DOCUMENTOS_LEGAIS.map((d) => d.slug).sort()).toEqual(Object.keys(TEXTOS).sort());
  });

  for (const doc of DOCUMENTOS_LEGAIS) {
    describe(doc.rotulo, () => {
      const texto = TEXTOS[doc.slug] ?? '';
      const artigo = lerArtigoAjuda(`${doc.slug}.md`, texto);

      it('é lido pelo leitor de Markdown, com título, resumo e seções', () => {
        expect(artigo?.titulo.length).toBeGreaterThan(3);
        expect(artigo?.resumo.length).toBeGreaterThan(20);
        expect(artigo?.blocos.filter((b) => b.tipo === 'h2').length).toBeGreaterThanOrEqual(4);
      });

      it('não sobra marcação crua na tela (link quebrado ou negrito aberto)', () => {
        const visivel = JSON.stringify(artigo?.blocos ?? []);
        expect(visivel).not.toMatch(/\]\(|\*\*/);
      });

      it('links internos apontam para rotas que existem; externos são https', () => {
        for (const href of linksDe(artigo?.blocos ?? [])) {
          if (href.startsWith('/')) expect(rotasInternas.has(href), href).toBe(true);
          else expect(href).toMatch(/^https:\/\//);
        }
      });

      it('o único contato é o WhatsApp da empresa: nenhum endereço de email e nenhum outro telefone', () => {
        expect(texto).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
        const telefones = texto.match(/\(\d{2}\)\s?\d{4,5}-\d{4}/g) ?? [];
        expect(telefones.length).toBeGreaterThan(0);
        for (const t of telefones) expect(t).toBe(formatarNumeroSuporte(SUPORTE_WHATSAPP_PADRAO));
      });

      it('não sobra nenhum [PREENCHER]: texto publicado não pode ter campo em branco', () => {
        expect(pendenciasDoTexto(texto)).toEqual([]);
        expect(texto).not.toMatch(/PREENCHER/i);
      });

      it('identifica o responsável pelo nome completo e pela cidade/UF', () => {
        expect(texto).toContain('Guilherme de Souza Oliveira Soares');
        expect(texto).toContain('Engenheiro Paulo de Frontin/RJ');
      });

      it('não promete o que foi tirado do produto (IA) nem cita cobrança que não existe', () => {
        expect(texto).not.toMatch(/intelig[êe]ncia artificial|\bIA\b/);
        expect(texto).not.toMatch(/Mercado Pago|Stripe|cart[ãa]o de cr[ée]dito|\bPix\b/i);
      });
    });
  }

  it('a Privacidade cita o que o código realmente grava (e o que não grava)', () => {
    for (const trecho of ['AES-256-GCM', 'Não guardamos o endereço IP', 'Não guardamos o número nem o nome', 'Não guardamos as mensagens', 'São Paulo', 'art. 18']) {
      expect(privacidade, trecho).toContain(trecho);
    }
  });

  it('Termos e Contato falam do arrependimento em 7 dias (CDC, art. 49)', () => {
    expect(termos).toMatch(/art\. 49/);
    expect(contato).toMatch(/7 dias/);
    expect(contato).toMatch(/art\. 49/);
  });
});
