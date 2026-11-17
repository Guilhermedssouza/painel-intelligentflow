// Item 4a — licenças. Os nomes citam o critério de aceite (docs/03-FASES.md).
import { describe, expect, it } from 'vitest';
import {
  ALFABETO_LICENCA,
  CARACTERES_LICENCA,
  extrairLicenca,
  gerarLicenca,
  LICENCA_BITS,
  normalizarLicenca,
  REGEX_LICENCA_NO_TEXTO,
} from '../src';

const fonte = (bytes: number[]) => {
  let i = 0;
  return (n: number) => Uint8Array.from({ length: n }, () => bytes[i++ % bytes.length] ?? 0);
};

describe('L1 alfabeto e entropia', () => {
  it('tem 31 símbolos, sem 0 O 1 I L, sem repetidos', () => {
    expect(ALFABETO_LICENCA).toHaveLength(31);
    expect(new Set(ALFABETO_LICENCA).size).toBe(31);
    for (const ruim of '01OIL') expect(ALFABETO_LICENCA).not.toContain(ruim);
  });
  it('tem pelo menos 80 bits (conta feita aqui, não confiada na constante)', () => {
    expect(CARACTERES_LICENCA * Math.log2(31)).toBeGreaterThanOrEqual(80);
    expect(LICENCA_BITS).toBeGreaterThanOrEqual(80);
    expect(LICENCA_BITS).toBeCloseTo(99.1, 1);
  });
});

describe('L2 geração', () => {
  it('formato IF-XXXXX-XXXXX-XXXXX-XXXXX só com símbolos do alfabeto', () => {
    const l = gerarLicenca(fonte([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));
    expect(l).toMatch(/^IF(-[A-HJKMNP-Z2-9]{5}){4}$/);
    expect(l).toHaveLength(2 + 4 * 6);
  });
  it('byte ≥ 248 é descartado (sem viés de módulo)', () => {
    // 248..255 todos ignorados; só os 20 valores 0 contam
    const l = gerarLicenca(fonte([248, 249, 250, 251, 252, 253, 254, 255, 0]));
    expect(l).toBe('IF-AAAAA-AAAAA-AAAAA-AAAAA');
  });
  it('0..247 mapeiam cada símbolo exatamente 8 vezes', () => {
    const contagem = new Map<string, number>();
    for (let b = 0; b < 248; b++) {
      const l = gerarLicenca(fonte([b]));
      const ch = l.slice(3, 4);
      contagem.set(ch, (contagem.get(ch) ?? 0) + 1);
    }
    expect(contagem.size).toBe(31);
    expect([...contagem.values()].every((n) => n === 8)).toBe(true);
  });
  it('fonte travada em 255 não gera licença (e não trava)', () => {
    expect(() => gerarLicenca(fonte([255]))).toThrow();
  });
  it('licenças diferentes com bytes diferentes', () => {
    const a = gerarLicenca(fonte([1, 2, 3, 4, 5]));
    const b = gerarLicenca(fonte([9, 8, 7, 6, 5]));
    expect(a).not.toBe(b);
  });
});

describe('L3 normalização', () => {
  const canonica = 'IF-ABCDE-FGHJK-MNPQR-STUVW';
  it('aceita a forma canônica, minúsculas, espaços, traços de outros tipos e sem hífen', () => {
    for (const entrada of [canonica, canonica.toLowerCase(), ` ${canonica} `, 'IF ABCDE FGHJK MNPQR STUVW', 'IFABCDEFGHJKMNPQRSTUVW', 'IF–ABCDE—FGHJK−MNPQR‐STUVW', 'if_abcde_fghjk_mnpqr_stuvw']) {
      expect(normalizarLicenca(entrada)).toBe(canonica);
    }
  });
  it('recusa tamanho errado, símbolo fora do alfabeto, vazio e não-string', () => {
    for (const ruim of ['', 'IF-ABCDE-FGHJK-MNPQR-STUV', 'IF-ABCDE-FGHJK-MNPQR-STUVWX', 'IF-ABCDE-FGHJK-MNPQR-STUV0', 'IF-ABCDE-FGHJK-MNPQR-STUVO', 'IF-ABCDE-FGHJK-MNPQR-STUV!', 'AB-ABCDE-FGHJK-MNPQR-STUVW', 'ABCDEFGHJKMNPQRSTUVW', 'x'.repeat(500)]) {
      expect(normalizarLicenca(ruim)).toBeNull();
    }
    for (const naoTexto of [null, undefined, 42, {}, ['IF-ABCDE-FGHJK-MNPQR-STUVW']]) expect(normalizarLicenca(naoTexto)).toBeNull();
  });
  it('a licença gerada sempre normaliza para si mesma', () => {
    const l = gerarLicenca(fonte([7, 77, 177, 17, 3]));
    expect(normalizarLicenca(l)).toBe(l);
  });
});

describe('segunda barreira do log', () => {
  it('REGEX_LICENCA_NO_TEXTO acha a licença no meio de um texto', () => {
    const l = gerarLicenca(fonte([3, 33, 133]));
    const achou = `falhou com ${l} e ${l.toLowerCase()}`.match(REGEX_LICENCA_NO_TEXTO);
    expect(achou).toHaveLength(2);
    expect('nada aqui IF-12'.match(REGEX_LICENCA_NO_TEXTO)).toBeNull();
  });
});

describe('L-colar: o cliente cola a mensagem inteira, não só o código', () => {
  const codigo = 'IF-UEHWK-3M7QX-ABCDE-FGH23';
  it('acha o código no meio do texto', () => {
    expect(extrairLicenca(`SUA LICENÇA INTELLIGENTFLOW: ${codigo}\nVale até 16/12.`)).toBe(codigo);
  });
  it('aceita minúsculas e devolve a forma canônica', () => {
    expect(extrairLicenca(`sua licença: ${codigo.toLowerCase()}`)).toBe(codigo);
  });
  it('só o código também serve', () => {
    expect(extrairLicenca(codigo)).toBe(codigo);
  });
  it('texto sem licença, vazio, não-texto ou gigante: null', () => {
    expect(extrairLicenca('olá, tudo bem?')).toBeNull();
    expect(extrairLicenca('')).toBeNull();
    expect(extrairLicenca(123)).toBeNull();
    expect(extrairLicenca(`${codigo} ${'x'.repeat(3000)}`)).toBeNull();
  });
  it('símbolo fora do alfabeto (0, O, 1, I, L) não conta como licença', () => {
    expect(extrairLicenca('IF-UEHWK-3M7QX-ABCDE-FGH20')).toBeNull();
  });
  it('chamar duas vezes seguidas dá o mesmo resultado (sem estado escondido na regex)', () => {
    expect(extrairLicenca(codigo)).toBe(codigo);
    expect(extrairLicenca(codigo)).toBe(codigo);
  });
  it('com duas licenças no texto, pega a primeira', () => {
    expect(extrairLicenca(`${codigo} e IF-AAAAA-BBBBB-CCCCC-DDDDD`)).toBe(codigo);
  });
});
