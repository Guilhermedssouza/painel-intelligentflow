// Item 5a: o que saiu do produto não pode reaparecer em plano, menu nem tela. Texto e migration lidos como arquivo.
import { describe, expect, it } from 'vitest';
import migracaoPlanos from '../../../supabase/migrations/0027_planos_sem_ia_meta_business.sql?raw';
import explicacoes from '../../../apps/web/src/lib/explicacoes.ts?raw';
import menu from '../../../apps/web/src/lib/menu.ts?raw';
import claude from '../../../CLAUDE.md?raw';
import fases from '../../../docs/03-FASES.md?raw';
import app from '../../../apps/web/src/App.tsx?raw';
import planos from '../../../apps/web/src/pages/Planos.tsx?raw';
import secaoTemplate from '../../../apps/web/src/pages/grupos/SecaoTemplate.tsx?raw';
import { PLANO_MINIMO, recursoDaRota } from '../src';

const PROMESSAS = [/\bIA\b/, /Meta Ads/i, /Visão Business/i, /\bBusiness\b/, /copies/i];

describe('recursos fora do produto', () => {
  it('PLANO_MINIMO não tem ia, meta_ads nem business', () => {
    expect(Object.keys(PLANO_MINIMO).sort()).toEqual(['campanhas', 'links', 'monitoramento', 'paginas_ponte', 'transmissao']);
  });

  it('nenhuma rota do painel exige os recursos removidos', () => {
    for (const caminho of ['/meta-ads', '/visao-business', '/ia', '/business']) expect(recursoDaRota('POST', caminho)).toBeNull();
  });

  it('a migration 0027 tira exatamente os três e só de plans.features', () => {
    const sql = migracaoPlanos.replace(/--.*$/gm, '');
    for (const f of ['ia', 'meta_ads', 'business']) expect(sql).toContain(`'${f}'`);
    expect(sql).toMatch(/update public\.plans\s+set features = array_remove\(array_remove\(array_remove\(features, 'ia'\), 'meta_ads'\), 'business'\)/);
    expect(sql).not.toMatch(/\bdelete\b|\bdrop\b|\btruncate\b/i);
    expect(sql).not.toMatch(/meta_ad_/); // as tabelas meta_ad_* ficam
    expect(sql).not.toMatch(/ai_offers_month/);
  });

  for (const [nome, texto] of [['Planos.tsx', planos], ['explicacoes.ts', explicacoes], ['menu.ts', menu], ['SecaoTemplate.tsx', secaoTemplate]] as const) {
    it(`${nome} não promete IA, Meta Ads nem Visão Business`, () => {
      const semComentario = texto.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const re of PROMESSAS) expect(semComentario, String(re)).not.toMatch(re);
    });
  }

  it('o menu não aponta para as telas removidas', () => {
    expect(menu).not.toMatch(/\/meta-ads|\/visao-business/);
  });

  it('as rotas antigas redirecionam para /campanhas (e não abrem página própria)', () => {
    expect(app).toMatch(/path: '\/meta-ads', element: <Navigate to="\/campanhas" replace \/>/);
    expect(app).toMatch(/path: '\/visao-business', element: <Navigate to="\/campanhas" replace \/>/);
    expect(app).not.toMatch(/MetaAds|VisaoBusiness/);
  });
});

describe('card de imagem (fora do escopo)', () => {
  it('o formulário do grupo só oferece foto do produto e sem imagem', () => {
    expect(secaoTemplate).not.toMatch(/Card IntelligentFlow|Fase 5|'card'|Lock/);
    expect(secaoTemplate).toMatch(/\['foto', 'Foto do produto'\]/);
    expect(secaoTemplate).toMatch(/\['nenhuma', 'Sem imagem'\]/);
  });

  it('CLAUDE.md não lista mais o render de card na stack, e a fase marca como fora do escopo', () => {
    expect(claude).not.toMatch(/Render de card de imagem/);
    expect(fases).toMatch(/Card de imagem: fora do escopo, talvez no futuro \(versão leve, sem Chromium\)/);
  });
});
