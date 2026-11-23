// Item 4c, L — o painel e os textos ao cliente não prometem "teste grátis" nem "cancele quando quiser": o cadastro exige
// licença (não existe teste grátis) e não existe botão de cancelar. O plano interno `trial` continua existindo: o banco o usa
// como padrão de conta nova, `PLANOS_ATRIBUIVEIS` o aceita e contas antigas dependem dele. Só o TEXTO ao cliente é vigiado.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLANO_RESTRITO } from '../src';

const RAIZ = join(__dirname, '../../..');
const PROIBIDO = /teste gr[aá]tis|teste gratuito|cancele quando quiser|sem compromisso|per[ií]odo de teste grátis|trial gratuito/gi;

/** A frase NEGA a promessa ("não existe teste grátis"): é o que os textos novos dizem e é permitido. */
const NEGACAO = /n[ãa]o (existe|h[áa]|oferecemos|temos)/i;

function arquivos(dir: string, exts: string[]): string[] {
  const saida: string[] = [];
  for (const nome of readdirSync(dir)) {
    if (nome === 'node_modules' || nome === 'dist') continue;
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) saida.push(...arquivos(caminho, exts));
    else if (exts.some((e) => nome.endsWith(e))) saida.push(caminho);
  }
  return saida;
}

/** Trechos da frase em volta de cada ocorrência (para aceitar só a NEGAÇÃO: "não existe teste grátis"). */
function ocorrencias(texto: string): { achado: string; frase: string }[] {
  return [...texto.matchAll(PROIBIDO)].map((m) => {
    const i = m.index ?? 0;
    const ini = Math.max(texto.lastIndexOf('.', i - 1), texto.lastIndexOf('\n', i - 1)) + 1;
    const fim = texto.indexOf('.', i);
    return { achado: m[0], frase: texto.slice(ini, fim === -1 ? undefined : fim + 1).trim() };
  });
}

describe('L1 Planos', () => {
  const planos = readFileSync(join(RAIZ, 'apps/web/src/pages/Planos.tsx'), 'utf8');
  it('o subtítulo é neutro: a garantia de 7 dias fica em Contato e reembolso e nos Termos (decisão de 23/11/2026)', () => {
    expect(planos).toContain('subtitulo="Escolha o plano da sua conta."');
  });
  it('a frase falsa saiu', () => {
    expect(planos).not.toMatch(/Teste grátis por 7 dias|Cancele quando quiser/);
  });
});

describe('L1 nenhuma promessa de teste grátis ou de cancelar quando quiser ao cliente', () => {
  const telas = arquivos(join(RAIZ, 'apps/web/src'), ['.ts', '.tsx', '.md']);
  it('encontra os arquivos do painel (o teste não pode passar varrendo nada)', () => {
    expect(telas.length).toBeGreaterThan(80);
  });
  it('no painel, nos textos de ajuda e nos documentos legais só a NEGAÇÃO ("não existe teste grátis") é aceita', () => {
    const erros: string[] = [];
    for (const f of telas) {
      for (const o of ocorrencias(readFileSync(f, 'utf8'))) {
        if (!NEGACAO.test(o.frase)) erros.push(`${relative(RAIZ, f)}: "${o.achado}" em "${o.frase.slice(0, 120)}"`);
      }
    }
    expect(erros).toEqual([]);
  });
  it('nos documentos de operação (README, COMO-COMECAR, ADMINISTRACAO, DEPLOY) também não', () => {
    const docs = ['README.md', 'COMO-COMECAR.md', 'docs/ADMINISTRACAO.md', 'docs/DEPLOY-VPS.md', 'docs/DEPLOY-HOSTGATOR.md'];
    const erros: string[] = [];
    for (const d of docs) for (const o of ocorrencias(readFileSync(join(RAIZ, d), 'utf8'))) if (!NEGACAO.test(o.frase)) erros.push(`${d}: ${o.achado}`);
    expect(erros).toEqual([]);
  });
  it('a vigilância funciona: pega a frase falsa e deixa passar a negação', () => {
    expect(ocorrencias('Teste grátis por 7 dias. Cancele quando quiser.').map((o) => o.achado)).toEqual(['Teste grátis', 'Cancele quando quiser']);
    const [o] = ocorrencias('Não existe teste grátis. Reembolso de 7 dias.');
    expect(NEGACAO.test(o!.frase)).toBe(true);
  });
});

describe('L1 o plano interno `trial` e o plano restrito não prometem nada ao cliente', () => {
  it('o nome do plano restrito (que aparece em mensagens de limite) não fala em teste', () => {
    expect(PLANO_RESTRITO.nome).toBe('Restrito');
    expect(PLANO_RESTRITO.nome).not.toMatch(/teste|gr[aá]tis|gratuit/i);
  });
});
