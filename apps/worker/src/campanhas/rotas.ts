// Rotas autenticadas das Campanhas (sem Meta). A conta vem SEMPRE de contaDaRequisicao(c); o navegador não grava
// direto (campaigns e campaign_spend têm escrita revogada na migration 0024).
//
// GET    /campanhas                       lista com totais + links e grupos de WhatsApp da conta (para o formulário)
// POST   /campanhas                       criar
// GET    /campanhas/:id                   detalhe: totais, série diária, lançamentos e avisos
// POST   /campanhas/:id                   salvar
// DELETE /campanhas/:id                   excluir (os lançamentos vão junto)
// POST   /campanhas/:id/gastos            lançar gasto { amount_cents (inteiro), day? }
// DELETE /campanhas/:id/gastos/:gastoId   apagar um lançamento
//
// O custo por entrada é ESTIMATIVA (gasto ÷ entradas dos grupos no período): ver packages/core/src/campanhas.ts.

import {
  gastoForaDoPeriodo,
  janelaCampanha,
  MAX_CAMPANHAS_POR_CONTA,
  MAX_LANCAMENTOS_POR_CAMPANHA,
  monitoramentoIncompleto,
  resumoCampanha,
  sobreposicoes,
  validarCampanha,
  validarGasto,
  type DadosCampanha,
} from '@intelligentflow/core';
import { Hono } from 'hono';
import { contaDaRequisicao, type ComConta } from '../conta';
import type { Db } from '../db';
import {
  atualizarCampanha,
  campanhaDaConta,
  cliquesNaJanela,
  contarCampanhas,
  contarGastos,
  criarCampanha,
  entradasNaJanela,
  excluirCampanha,
  excluirGasto,
  gastosDaCampanha,
  lancarGasto,
  listarCampanhas,
  primeiroEventoDoGrupo,
  type LinhaCampanha,
} from '../dbCampanhas';
import { linkDaConta, listarLinks } from '../dbLinks';
import { gruposMonitorados, type GrupoMonitorado } from '../monitoramento/servico';
import { ehUuid } from '../uuid';

const MAX_CORPO = 16 * 1024;
const NAO_ACHEI = { ok: false, erro: 'Campanha não encontrada.' };
const brDia = (dia: string): string => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;

export function rotasCampanhas(deps: { db: Db; agora: () => number }): Hono<ComConta> {
  const app = new Hono<ComConta>();

  const lerCorpo = async (req: Request): Promise<unknown> => {
    const texto = await req.text();
    if (texto.length > MAX_CORPO) return null;
    try {
      return JSON.parse(texto);
    } catch {
      return null;
    }
  };

  /** Link e grupos têm de ser DA CONTA, e os grupos, de WhatsApp (o Monitoramento só mede WhatsApp). */
  const conferirVinculos = async (contaId: string, d: DadosCampanha): Promise<string | null> => {
    if (!(await linkDaConta(deps.db, contaId, d.smart_link_id))) return 'Link inteligente não encontrado.';
    const grupos = new Set((await gruposMonitorados(deps.db, contaId)).map((g) => g.id));
    if (!d.destination_ids.every((g) => grupos.has(g))) return 'Grupo de WhatsApp não encontrado.';
    return null;
  };

  /** Números da campanha. `grupos` = grupos de WhatsApp que a conta tem HOJE (os excluídos saem da conta). */
  const medir = async (contaId: string, c: LinhaCampanha, grupos: readonly GrupoMonitorado[], agora: number) => {
    const j = janelaCampanha(c, agora);
    const vivos = c.destination_ids.filter((id) => grupos.some((g) => g.id === id));
    const link = c.smart_link_id && ehUuid(c.smart_link_id) ? await linkDaConta(deps.db, contaId, c.smart_link_id) : null;
    const [gastos, visitas, botao, entradas] = await Promise.all([
      gastosDaCampanha(deps.db, contaId, c.id),
      link ? cliquesNaJanela(deps.db, link.id, 'visita', j.deIso, j.ateIso) : null,
      link ? cliquesNaJanela(deps.db, link.id, 'botao', j.deIso, j.ateIso) : null,
      entradasNaJanela(deps.db, contaId, vivos, j.deIso, j.ateIso),
    ]);
    const resumo = resumoCampanha({
      campanha: c,
      gastos: gastos.map((g) => ({ day: g.day, amount_cents: g.amount_cents })),
      visitasEm: visitas?.instantes ?? null,
      botaoEm: botao?.instantes ?? null,
      entradasEm: entradas.instantes,
      agoraMs: agora,
    });
    return {
      resumo,
      gastos,
      vivos,
      link: link ? { id: link.id, name: link.name, slug: link.slug } : null,
      grupos: vivos.map((id) => ({ id, name: grupos.find((g) => g.id === id)?.name ?? null })),
      grupos_removidos: c.destination_ids.length - vivos.length,
      truncado: !!visitas?.truncado || !!botao?.truncado || entradas.truncado,
    };
  };

  app.get('/campanhas', async (c) => {
    const contaId = contaDaRequisicao(c);
    const agora = deps.agora();
    const [campanhas, grupos, links] = await Promise.all([listarCampanhas(deps.db, contaId), gruposMonitorados(deps.db, contaId), listarLinks(deps.db, contaId)]);
    const itens = await Promise.all(
      campanhas.map(async (camp) => {
        const m = await medir(contaId, camp, grupos, agora);
        const { serie: _serie, ...totais } = m.resumo;
        return { ...camp, resumo: totais, link: m.link, grupos: m.grupos, grupos_removidos: m.grupos_removidos, truncado: m.truncado, sobreposicoes: sobreposicoes(camp, campanhas).length };
      }),
    );
    return c.json({
      ok: true,
      campanhas: itens,
      links: links.map((l) => ({ id: l.id, name: l.name, slug: l.slug })),
      grupos: grupos.map((g) => ({ id: g.id, name: g.name })),
    });
  });

  app.post('/campanhas', async (c) => {
    const contaId = contaDaRequisicao(c);
    const r = validarCampanha(await lerCorpo(c.req.raw));
    if (!r.ok) return c.json({ ok: false, erro: r.erro }, 400);
    const erro = await conferirVinculos(contaId, r.dados);
    if (erro) return c.json({ ok: false, erro }, 400);
    if ((await contarCampanhas(deps.db, contaId)) >= MAX_CAMPANHAS_POR_CONTA) {
      return c.json({ ok: false, erro: `Limite de ${MAX_CAMPANHAS_POR_CONTA} campanhas por conta atingido. Exclua alguma para criar outra.` }, 409);
    }
    const campanha = await criarCampanha(deps.db, contaId, r.dados, new Date(deps.agora()).toISOString());
    return c.json({ ok: true, campanha }, 201);
  });

  app.get('/campanhas/:id', async (c) => {
    const contaId = contaDaRequisicao(c);
    const id = c.req.param('id');
    if (!ehUuid(id)) return c.json(NAO_ACHEI, 404);
    const campanha = await campanhaDaConta(deps.db, contaId, id); // confere o dono ANTES de ler qualquer número
    if (!campanha) return c.json(NAO_ACHEI, 404);
    const agora = deps.agora();
    const [todas, grupos] = await Promise.all([listarCampanhas(deps.db, contaId), gruposMonitorados(deps.db, contaId)]);
    const m = await medir(contaId, campanha, grupos, agora);
    const nome = (gid: string) => grupos.find((g) => g.id === gid)?.name ?? null;
    const primeiros = await Promise.all(m.vivos.map(async (gid) => ({ destination_id: gid, primeiroEventoEm: await primeiroEventoDoGrupo(deps.db, contaId, gid) })));
    return c.json({
      ok: true,
      campanha,
      resumo: m.resumo,
      gastos: m.gastos,
      link: m.link,
      grupos: m.grupos,
      grupos_removidos: m.grupos_removidos,
      truncado: m.truncado,
      sobreposicoes: sobreposicoes(campanha, todas).map((s) => ({ campanha_id: s.campanha_id, nome: s.nome, grupos: s.destination_ids.filter((g) => m.vivos.includes(g)).map(nome) })).filter((s) => s.grupos.length > 0),
      monitoramento_incompleto: monitoramentoIncompleto(campanha, primeiros).map((x) => ({ grupo: nome(x.destination_id), desde: x.desde })),
    });
  });

  app.post('/campanhas/:id', async (c) => {
    const contaId = contaDaRequisicao(c);
    const id = c.req.param('id');
    if (!ehUuid(id)) return c.json(NAO_ACHEI, 404);
    const r = validarCampanha(await lerCorpo(c.req.raw));
    if (!r.ok) return c.json({ ok: false, erro: r.erro }, 400);
    if (!(await campanhaDaConta(deps.db, contaId, id))) return c.json(NAO_ACHEI, 404);
    const erro = await conferirVinculos(contaId, r.dados);
    if (erro) return c.json({ ok: false, erro }, 400);
    const fora = gastoForaDoPeriodo(await gastosDaCampanha(deps.db, contaId, id), r.dados);
    if (fora) return c.json({ ok: false, erro: `Há gasto lançado em ${brDia(fora)}, fora do período novo. Apague esse lançamento ou ajuste as datas.` }, 409);
    const campanha = await atualizarCampanha(deps.db, contaId, id, r.dados);
    if (!campanha) return c.json(NAO_ACHEI, 404);
    return c.json({ ok: true, campanha });
  });

  app.delete('/campanhas/:id', async (c) => {
    const contaId = contaDaRequisicao(c);
    const id = c.req.param('id');
    // Confere o dono antes: excluirCampanha apaga os lançamentos primeiro.
    if (!ehUuid(id) || !(await campanhaDaConta(deps.db, contaId, id)) || !(await excluirCampanha(deps.db, contaId, id))) return c.json(NAO_ACHEI, 404);
    return c.json({ ok: true });
  });

  app.post('/campanhas/:id/gastos', async (c) => {
    const contaId = contaDaRequisicao(c);
    const id = c.req.param('id');
    if (!ehUuid(id)) return c.json(NAO_ACHEI, 404);
    const campanha = await campanhaDaConta(deps.db, contaId, id);
    if (!campanha) return c.json(NAO_ACHEI, 404);
    const r = validarGasto(await lerCorpo(c.req.raw), campanha, deps.agora());
    if (!r.ok) return c.json({ ok: false, erro: r.erro }, 400);
    if ((await contarGastos(deps.db, contaId, id)) >= MAX_LANCAMENTOS_POR_CAMPANHA) {
      return c.json({ ok: false, erro: `Limite de ${MAX_LANCAMENTOS_POR_CAMPANHA} lançamentos por campanha atingido. Apague algum para lançar outro.` }, 409);
    }
    const gasto = await lancarGasto(deps.db, contaId, id, r.dados, new Date(deps.agora()).toISOString());
    return c.json({ ok: true, gasto }, 201);
  });

  app.delete('/campanhas/:id/gastos/:gastoId', async (c) => {
    const contaId = contaDaRequisicao(c);
    const id = c.req.param('id');
    const gastoId = c.req.param('gastoId');
    if (!ehUuid(id) || !ehUuid(gastoId) || !(await excluirGasto(deps.db, contaId, id, gastoId))) return c.json({ ok: false, erro: 'Lançamento não encontrado.' }, 404);
    return c.json({ ok: true });
  });

  return app;
}
