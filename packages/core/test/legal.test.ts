import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import migrationAceiteAnterior from '../../../supabase/migrations/0029_termos_versao_2026_11_18.sql?raw';
// A migration MAIS NOVA que recria handle_new_user. Texto novo = migration nova = troque este import (e o de cima).
import migrationAceite from '../../../supabase/migrations/0034_termos_versao_2026_11_19.sql?raw';
import contato from '../../../apps/web/src/legal/contato.md?raw';
import privacidade from '../../../apps/web/src/legal/privacidade.md?raw';
import termos from '../../../apps/web/src/legal/termos.md?raw';
import {
  DIAS_CARENCIA,
  DOCUMENTOS_LEGAIS,
  dataPorExtenso,
  formatarNumeroSuporte,
  lerArtigoAjuda,
  novoVencimento,
  pendenciasDoTexto,
  SUPORTE_WHATSAPP_PADRAO,
  validarCadastro,
  VERSAO_TERMOS,
  type Bloco,
  type Inline,
  type FormularioCadastro,
} from '../src';

const TEXTOS: Record<string, string> = { termos, privacidade, contato };

/** Datas da lista `versoes_conhecidas` de uma migration que recria handle_new_user. */
const versoesDa = (sql: string) => {
  const lista = /versoes_conhecidas constant text\[\] := array\[([^\]]*)\]/.exec(sql)?.[1] ?? '';
  return [...lista.matchAll(/'([^']+)'/g)].map((m) => m[1] ?? '');
};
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
    expect({ versao: VERSAO_TERMOS, impressao }).toEqual({ versao: '2026-11-19', impressao: '315d7ff74ec8e6e3e76ac89207672b9a77ce2e415cfc4a8038164a713430b2fb' });
  });

  it('escreve a data por extenso e recusa data que não existe', () => {
    expect(dataPorExtenso('2026-11-14')).toBe('14 de novembro de 2026');
    expect(dataPorExtenso('2026-03-01')).toBe('1 de março de 2026');
    expect(dataPorExtenso('2026-02-30')).toBeNull();
    expect(dataPorExtenso('2026-13-01')).toBeNull();
    expect(dataPorExtenso('14/11/2026')).toBeNull();
  });
});

// Item 4c, M: o que a versão 2026-11-19 acrescenta, e que não pode sumir nem ser duplicado.
describe('versão 2026-11-19: bônus, reembolso com a ressalva legal e dados da venda e da ficha', () => {
  it('a migration acrescenta a data sem mexer no corpo da função (só a lista muda em relação à 0029)', () => {
    const corpo = (sql: string) => sql.slice(sql.indexOf('create or replace function')).replace(/versoes_conhecidas constant text\[\] := array\[[^\]]*\];/, '');
    expect(corpo(migrationAceite)).toBe(corpo(migrationAceiteAnterior));
    expect(versoesDa(migrationAceite)).toEqual(['2026-11-14', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19']);
  });

  it('Termos: a cláusula do bônus diz tudo que o cliente precisa saber, uma vez só', () => {
    for (const t of ['Bônus promocional', 'temporário', 'vale só até a data informada', 'volta sozinha ao plano pago', 'não prorroga o vencimento', 'um bônus, uma vez só', 'sem gastar a licença']) expect(termos, t).toContain(t);
    expect(termos.match(/Bônus promocional/g)).toHaveLength(1);
    expect(contato).not.toMatch(/Bônus promocional/);
    expect(privacidade).not.toMatch(/Bônus promocional/);
  });

  it('reembolso (Termos e Contato): 7 dias corridos a partir da compra, ressalva legal por defeito ou falha, devolução do valor pago, sem teste grátis', () => {
    for (const [nome, texto] of [['Termos', termos], ['Contato', contato]] as const) {
      expect(texto, nome).toMatch(/7 dias corridos a partir da (\*\*)?compra/);
      expect(texto, nome).toMatch(/Passados os 7 dias, não há reembolso por arrependimento, sem prejuízo dos direitos previstos em lei em caso de defeito ou falha do serviço/);
      expect(texto, nome).toMatch(/arts\. 18 e 20/);
      expect(texto, nome).toMatch(/devolução do valor pago/);
      expect(texto, nome).toMatch(/Não existe teste grátis/);
    }
    expect(termos).toContain('Código de Defesa do Consumidor, arts. 18 e 20');
    for (const texto of [termos, privacidade, contato]) expect(texto).not.toMatch(/a partir do resgate\b.*reembolso|reembolso.*a partir do resgate/i);
  });

  it('a promessa de teste grátis não volta: nenhum documento diz que existe, e a Privacidade não cita "período de teste"', () => {
    for (const texto of [termos, privacidade, contato]) expect(texto).not.toMatch(/(?<!não )existe teste gr[aá]tis|teste gratuito|per[ií]odo de teste|fim do teste/i);
    expect([termos, contato, privacidade].join('\n').match(/Não existe teste grátis/g)).toHaveLength(2);
  });

  it('Privacidade: a data da venda e a ficha do cliente são dados pessoais, com finalidade e exclusão só pelo titular', () => {
    const item = privacidade.split('\n').find((l) => l.includes('Data da venda e ficha do cliente')) ?? '';
    expect(item).not.toBe('');
    for (const t of ['data em que a licença foi vendida', 'nome, WhatsApp, email de contato, origem da venda e observações', 'dados pessoais', 'controle de acesso, suporte e reembolso', 'Só o titular pede a exclusão', formatarNumeroSuporte(SUPORTE_WHATSAPP_PADRAO)]) expect(item, t).toContain(t);
    expect(privacidade.match(/Data da venda e ficha do cliente/g)).toHaveLength(1);
    // o registro da licença que fica depois da exclusão também cita a data da venda
    expect(privacidade).toMatch(/datas, inclusive a da venda/);
  });

  it('o que já existia continua: prazo de reembolso em UM só lugar de cada texto e carência de 7 dias', () => {
    expect(termos.match(/7 dias corridos/g)).toHaveLength(1);
    expect(contato.match(/7 dias corridos/g)).toHaveLength(1);
    expect(privacidade.match(/7 dias corridos/g)).toHaveLength(1);
    expect(termos).toContain(`${DIAS_CARENCIA} dias de carência`);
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

      it('cita os 7 dias de carência, os 7 dias corridos de reembolso a partir da COMPRA e o WhatsApp (itens 4b e 5a)', () => {
        expect(DIAS_CARENCIA).toBe(7);
        expect(texto).toContain(`${DIAS_CARENCIA} dias de carência`);
        expect(texto).toMatch(/7 dias corridos a partir da (\*\*)?compra/);
        expect(texto).not.toMatch(/7 dias corridos a partir do resgate/);
        expect(texto).toContain(formatarNumeroSuporte(SUPORTE_WHATSAPP_PADRAO));
      });

      it('não fala em rebaixar o plano nem em passar para um plano menor (item 5a)', () => {
        expect(texto).not.toMatch(/rebaix\w*\s+(o\s+|a\s+|de\s+)?(plano|conta|assinatura)|plano menor|plano inferior|quando ele for menor|inclusive quando/i);
      });

      it('não cita email de contato: sem endereço, sem mailto, e "email" só na negação ou como identificador da conta', () => {
        expect(texto).not.toMatch(/mailto:/i);
        const permitidos = [/Não há atendimento por email/g, /email de contato/g, /informando o email da conta/g, /pelo email da conta/g, /com o email e o plano/g, /nome, email e senha/g, /Informe um email/g];
        let resto = texto;
        for (const p of permitidos) resto = resto.replace(p, '');
        expect(resto, 'menção a email fora dos usos permitidos').not.toMatch(/e-?mail/i);
      });

      it('não sobrou o texto de antes da licença: "hoje não há cobrança", teste gratuito ao criar a conta, regra a publicar', () => {
        expect(texto).not.toMatch(/Hoje não há cobrança|nenhum plano pago|teste gratuito|será publicada|quando houver cobrança|planos pagos forem abertos/i);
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

  it('Termos: licença pessoal, de uso único e intransferível; sem compartilhar login nem revender; suspensão por abuso (item 4b)', () => {
    for (const t of ['pessoal', 'uso único', 'intransferível', 'compartilhar o seu login', 'revender', 'uso abusivo']) expect(termos, t).toContain(t);
    expect(termos).toMatch(/pode ser suspensa/);
  });

  it('Termos: prazo, vencimento, bloqueio e renovação como o código faz (item 4b)', () => {
    expect(termos).toMatch(/dias do plano contratado, contados a partir do resgate/);
    expect(termos).toMatch(/Sem renovação automática e sem cobrança recorrente/);
    expect(termos).toMatch(/nenhum envio automático ou agendado é feito/);
    expect(termos).toMatch(/só mostra a situação da assinatura e permite colar uma nova licença/);
    expect(termos).toMatch(/só são excluídos a pedido do titular/);
    expect(termos).toMatch(/somados ao vencimento atual/);
    expect(termos).toMatch(/a partir de hoje/);
    // item 5a: mesmo plano soma; outro plano só depois do vencimento, e o sistema recusa antes sem gastar a licença
    expect(termos).toMatch(/do mesmo plano\*\*, os dias dela são somados/);
    expect(termos).toMatch(/de outro plano\*\* só pode ser usada depois que o plano atual vencer/);
    expect(termos).toMatch(/antes disso o sistema a recusa, sem gastar a licença/);
    expect(termos).toMatch(/a conta passa para o plano dela/);
  });

  it('o exemplo do prazo no texto bate com a regra do código (30 dias de 16/11 vão até 16/12)', () => {
    expect(novoVencimento(null, 30, '2026-11-16')).toBe('2026-12-16');
    expect(termos).toContain('30 dias resgatada em 16/11 vale até 16/12, inclusive');
  });

  it('Privacidade: guarda o vencimento e o registro do resgate (sem o código) e diz que o registro fica depois da exclusão', () => {
    expect(privacidade).toContain('data de vencimento do plano');
    expect(privacidade).toMatch(/registro do resgate/);
    expect(privacidade).toMatch(/só uma versão embaralhada do código da licença, nunca o código/);
    expect(privacidade).toMatch(/Fica também o registro da licença/);
    expect(privacidade).toMatch(/pelo WhatsApp/);
  });

  it('o aviso de banimento do WhatsApp e o de preço errado das lojas continuam UMA vez só (não foram duplicados)', () => {
    const tudo = [termos, privacidade, contato].join('\n');
    expect(tudo.match(/não é a API oficial do WhatsApp/g)).toHaveLength(1);
    expect(tudo.match(/informação errada vinda das lojas/g)).toHaveLength(1);
    expect(tudo.match(/não oferece API de afiliados/g)).toHaveLength(1);
  });

  it('Termos e Contato falam do arrependimento em 7 dias (CDC, art. 49)', () => {
    expect(termos).toMatch(/art\. 49/);
    expect(contato).toMatch(/7 dias/);
    expect(contato).toMatch(/art\. 49/);
  });

  it('reembolso (item 5a): 7 dias corridos a partir da COMPRA, não do resgate; passados os 7 dias, não há reembolso; devolução do valor pago', () => {
    for (const [nome, texto] of [['Termos', termos], ['Contato', contato]] as const) {
      expect(texto, nome).toMatch(/7 dias corridos a partir da (\*\*)?compra/);
      expect(texto, nome).toMatch(/a data da compra, não a do resgate/);
      expect(texto, nome).toMatch(/Passados os 7 dias, não há reembolso/);
      expect(texto, nome).toMatch(/devolução do valor pago/i);
    }
    // "a partir do resgate" continua valendo para os DIAS DE ACESSO (item 7 dos Termos), nunca para o reembolso
    const secaoReembolso = termos.slice(termos.indexOf('## 8.'));
    expect(secaoReembolso).not.toMatch(/a partir do resgate/);
    expect(contato).not.toMatch(/a partir do resgate/);
    // a Privacidade só aponta o prazo (sem repetir a regra) e também conta da compra
    expect(privacidade).toMatch(/7 dias corridos a partir da compra/);
    expect(privacidade).not.toMatch(/a partir do resgate/);
  });

  it('o Contato continua com UMA só regra de reembolso (nada duplicado)', () => {
    expect(contato.match(/7 dias corridos/g)).toHaveLength(1);
    expect(termos.match(/7 dias corridos/g)).toHaveLength(1);
    expect(privacidade.match(/7 dias corridos/g)).toHaveLength(1);
  });
});
