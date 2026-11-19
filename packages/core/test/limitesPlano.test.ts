import { describe, expect, it } from 'vitest';
import {
  PLANO_RESTRITO,
  disparosRestantesHoje,
  mensagemLimiteDiario,
  podeConectarLoja,
  podeCriarGrupo,
  podeUsarIntervalo,
  podeUsarRecurso,
  recursoDaRota,
  type LimitesPlano,
} from '../src';

const basico: LimitesPlano = { nome: 'Básico', max_groups: 3, max_marketplaces: 3, max_dispatches_day: 50, min_interval_min: 60, features: [] };
const premium: LimitesPlano = { nome: 'Premium', max_groups: null, max_marketplaces: null, max_dispatches_day: null, min_interval_min: 15, features: ['transmissao', 'links'] };

describe('grupos', () => {
  it('cria até o limite; no limite recusa com a mensagem do plano', () => {
    expect(podeCriarGrupo(basico, 2)).toEqual({ ok: true });
    expect(podeCriarGrupo(basico, 3)).toEqual({ ok: false, erro: 'Seu plano Básico permite 3 grupos de disparo. Exclua um grupo ou mude de plano.' });
    expect(podeCriarGrupo(PLANO_RESTRITO, 1)).toMatchObject({ ok: false, erro: expect.stringContaining('1 grupo de disparo.') });
  });
  it('ilimitado sempre pode', () => expect(podeCriarGrupo(premium, 999)).toEqual({ ok: true }));
});

describe('lojas', () => {
  it('loja nova até o limite; reconectar a que já tem sempre pode', () => {
    expect(podeConectarLoja(basico, ['shopee', 'aliexpress'], 'mercadolivre')).toEqual({ ok: true });
    expect(podeConectarLoja(basico, ['shopee', 'aliexpress', 'mercadolivre'], 'amazon')).toMatchObject({ ok: false });
    expect(podeConectarLoja(basico, ['shopee', 'aliexpress', 'mercadolivre'], 'shopee')).toEqual({ ok: true });
    expect(podeConectarLoja(PLANO_RESTRITO, ['shopee'], 'aliexpress')).toMatchObject({ ok: false, erro: expect.stringContaining('1 marketplace.') });
  });
  it('ilimitado sempre pode', () => expect(podeConectarLoja(premium, ['a', 'b', 'c', 'd', 'e'], 'f')).toEqual({ ok: true }));
});

describe('intervalo', () => {
  it('abaixo do mínimo recusa, em horas quando redondo', () => {
    expect(podeUsarIntervalo(basico, 60)).toEqual({ ok: true });
    expect(podeUsarIntervalo(basico, 30)).toEqual({ ok: false, erro: 'Seu plano Básico permite rodadas a cada 1 h no mínimo.' });
    expect(podeUsarIntervalo({ ...basico, min_interval_min: 45 }, 30)).toMatchObject({ erro: expect.stringContaining('45 min') });
    expect(podeUsarIntervalo(premium, 15)).toEqual({ ok: true });
  });
});

describe('disparos por dia', () => {
  it('restante nunca negativo; ilimitado é Infinity', () => {
    expect(disparosRestantesHoje(basico, 0)).toBe(50);
    expect(disparosRestantesHoje(basico, 49)).toBe(1);
    expect(disparosRestantesHoje(basico, 50)).toBe(0);
    expect(disparosRestantesHoje(basico, 80)).toBe(0);
    expect(disparosRestantesHoje(premium, 10_000)).toBe(Infinity);
  });
  it('mensagem', () => expect(mensagemLimiteDiario(basico)).toBe('Limite de 50 disparos por dia do plano Básico atingido; o resto sai amanhã.'));
});

describe('recursos', () => {
  it('com o recurso pode; sem, diz o plano mínimo', () => {
    expect(podeUsarRecurso(premium, 'links')).toEqual({ ok: true });
    expect(podeUsarRecurso(basico, 'links')).toEqual({ ok: false, erro: 'Disponível a partir do plano Profissional.' });
    expect(podeUsarRecurso(basico, 'transmissao')).toEqual({ ok: false, erro: 'Disponível a partir do plano Profissional.' });
  });

  it('recursoDaRota: só criar/editar/usar; listar, ver, cancelar e excluir ficam livres', () => {
    expect(recursoDaRota('POST', '/transmissoes')).toBe('transmissao');
    expect(recursoDaRota('POST', '/transmissoes/abc/cancelar')).toBeNull();
    expect(recursoDaRota('DELETE', '/transmissoes/abc')).toBeNull();
    expect(recursoDaRota('POST', '/monitoramento/resumo')).toBe('monitoramento');
    expect(recursoDaRota('POST', '/links')).toBe('links');
    expect(recursoDaRota('post', '/links/abc')).toBe('links');
    expect(recursoDaRota('GET', '/links')).toBeNull();
    expect(recursoDaRota('GET', '/links/abc/stats')).toBeNull();
    expect(recursoDaRota('DELETE', '/links/abc')).toBeNull();
    expect(recursoDaRota('POST', '/paginas-ponte')).toBe('paginas_ponte');
    expect(recursoDaRota('POST', '/paginas-ponte/abc')).toBe('paginas_ponte');
    expect(recursoDaRota('POST', '/imagens-ponte')).toBe('paginas_ponte');
    expect(recursoDaRota('POST', '/groups')).toBeNull();
  });
});

import { LOJAS_DISPONIVEIS as LOJAS, marketplaceAtivo as ativo, MARKETPLACES as TODAS } from '../src';

describe('lojas disponíveis (tela de planos e aba Marketplaces)', () => {
  it('LOJAS_DISPONIVEIS é exatamente o que marketplaceAtivo libera: nunca duas listas diferentes', () => {
    expect([...LOJAS].sort()).toEqual(TODAS.filter(ativo).map((m) => m.id).sort());
    expect([...LOJAS].sort()).toEqual(['aliexpress', 'mercadolivre', 'shopee']);
  });
});
