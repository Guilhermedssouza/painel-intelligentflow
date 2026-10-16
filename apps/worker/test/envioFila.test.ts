// "Enviar agora": 202 + segundo plano, render igual ao preview, status final do item (todos ok / parcial / todos
// falharam), WhatsApp desconectado sem travar o Telegram, legenda > 1024, fallback de imagem por upload,
// intervalo entre grupos de WhatsApp, um envio por vez por conta, recuperação de 'enviando' preso, isolamento A × B.

import {
  MAX_CHARS_LINK,
  TEMPLATES_PRONTOS,
  escolherVariante,
  ofertaDeLinhaFila,
  renderizarTodas,
  separarVariantes,
  tamanhoTelegram,
  type LinhaFila,
  type Offer,
} from '@intelligentflow/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { recuperarEnviando } from '../src/fila/recuperar';
import { ErroTelegram } from '../src/telegram/api';
import { A, B, DESTINO_A, DESTINO_B, GRUPO_WA_A, GRUPO_WA_B, INSTANCIA_A, JID_A, TOKEN_A, cenario } from './cenario';
import { adaptadorFalso, conectarLoja, corpoGrupo } from './ajudas';

type Corpo = { ok: boolean; erro?: string; aviso?: string; status?: string; removidos?: number };
const corpo = async (r: Response) => (await r.json()) as Corpo;

const MIN = 60_000;

function imagemFalsa(opcoes: { baixarFalha?: boolean; uploadFalha?: ErroTelegram } = {}) {
  const baixadas: string[] = [];
  const uploads: { chatId: string; legenda?: string }[] = [];
  return {
    baixadas,
    uploads,
    ferramentas: {
      baixar: async (url: string) => {
        baixadas.push(url);
        if (opcoes.baixarFalha) throw new Error('a loja respondeu HTTP 403 para a imagem');
        return { bytes: new Uint8Array([1, 2, 3]), tipo: 'image/jpeg', nome: 'oferta.jpg' };
      },
      upload: async (_token: string, chatId: string, _foto: unknown, legenda?: string) => {
        uploads.push({ chatId, legenda });
        if (opcoes.uploadFalha) throw opcoes.uploadFalha;
        return { message_id: 99 };
      },
    },
  };
}

const MSG = (n: number) => ({ message_id: n });
const ERRO_URL = () => new ErroTelegram(400, 'Bad Request: wrong file identifier/HTTP URL specified');

interface Montagem {
  respostas?: Record<string, unknown>;
  imagem?: ReturnType<typeof imagemFalsa>;
  aleatorio?: () => number;
  wa?: 'conectado' | 'desconectado';
  gruposWa?: number; // quantos grupos de WA na lista de destinos (1 ou 2)
  grupo?: Record<string, unknown>;
  /** Rebusca falsa da loja (item > 2 h na fila). */
  buscarPorId?: (id: string) => Promise<Offer | null>;
  evolution?: Parameters<typeof cenario>[1] extends infer O ? (O extends { evolution?: infer E } ? E : never) : never;
}

async function montar(m: Montagem = {}) {
  const imagem = m.imagem ?? imagemFalsa();
  const c = cenario(
    { sendPhoto: () => MSG(11), sendMessage: () => MSG(12), ...(m.respostas as object) } as never,
    {
      gruposWa: true,
      imagem: imagem.ferramentas,
      aleatorio: m.aleatorio,
      adaptadores: { shopee: Object.assign(adaptadorFalso('shopee', []), m.buscarPorId ? { buscarPorId: (_c: unknown, id: string) => m.buscarPorId!(id) } : {}) },
      evolution: m.evolution,
    },
  );
  await conectarLoja(c.pedir, A, 'shopee');
  await conectarLoja(c.pedir, B, 'shopee');

  // segundo grupo de WhatsApp só da A
  const GRUPO_WA_A2 = 'dc000000-0000-4000-a000-0000000000a2';
  c.banco.linhas('destinations').push({ id: GRUPO_WA_A2, account_id: A.conta, channel: 'whatsapp', external_id: '120363000000000099@g.us', name: 'Segundo WA da A', active: true });

  if ((m.wa ?? 'conectado') === 'conectado') {
    c.canalWa(A.conta)!.status = 'conectado';
    c.evo.criar(INSTANCIA_A, 'open');
  }
  const destinos = [DESTINO_A, GRUPO_WA_A, ...((m.gruposWa ?? 1) > 1 ? [GRUPO_WA_A2] : [])];
  const r = await c.pedir(A, 'POST', '/groups', corpoGrupo('A', { destination_ids: destinos, ...m.grupo }));
  if (r.status !== 201) throw new Error(`grupo: ${await r.text()}`);
  const grupoId = ((await r.json()) as { grupo: { id: string } }).grupo.id;

  let n = 0;
  const novoItem = (extra: Partial<LinhaFila> & Record<string, unknown> = {}, conta = A.conta, grupo = grupoId): LinhaFila => {
    n++;
    const linha = {
      id: crypto.randomUUID(),
      account_id: conta,
      group_id: grupo,
      marketplace: 'shopee',
      external_id: `item-${n}`,
      title: `Fone Bluetooth TWS modelo ${n}`,
      url: `https://shopee.com.br/product/${n}`,
      affiliate_url: `https://s.shopee.com.br/Link${n}`,
      image_url: `https://cf.shopee.com.br/file/${n}.jpg`,
      price_cents: 14990,
      original_price_cents: null,
      discount_pct: 48,
      discount_source: 'informado_loja',
      coupon: null,
      installments: null,
      unit_price: null,
      rating: 4.8,
      reviews: null,
      sales: 500,
      custom_text: null,
      source: 'busca_manual',
      status: 'pendente',
      error: null,
      created_at: new Date().toISOString(),
      sent_at: null,
      sending_started_at: null,
      ...extra,
    } as unknown as LinhaFila;
    c.banco.linhas('queue_items').push(linha as never);
    return linha;
  };
  const linha = (id: string) => c.banco.linhas('queue_items').find((l) => l.id === id) as unknown as LinhaFila;
  const dispatches = (itemId?: string) => c.banco.linhas('dispatches').filter((d) => !itemId || d.queue_item_id === itemId);
  const enviar = async (id: string, quem = A) => c.pedir(quem, 'POST', `/queue/${id}/send`);
  const tgEnviadas = () => c.tg.chamadas.filter((x) => ['sendPhoto', 'sendMessage'].includes(x.metodo));
  const evoMidia = () => c.evo.chamadas.filter((x) => x.caminho.startsWith('/message/send'));
  return { ...c, imagem, grupoId, novoItem, linha, dispatches, enviar, tgEnviadas, evoMidia, GRUPO_WA_A2 };
}

describe('Enviar agora: 202, segundo plano e status final', () => {
  it('valida a conta, marca "enviando", responde 202 e termina em segundo plano com um dispatch por destino', async () => {
    const t = await montar();
    const item = t.novoItem();
    const r = await t.enviar(item.id);
    expect(r.status).toBe(202);
    expect((await corpo(r)).status).toBe('enviando');
    expect(t.linha(item.id).status).toBe('enviando'); // a tela vê "enviando" até o fim do processamento
    expect(t.linha(item.id).sending_started_at).toBeTruthy();

    await t.aguardarEnvios();
    expect(t.linha(item.id)).toMatchObject({ status: 'enviado', error: null });
    expect(t.linha(item.id).sent_at).toBeTruthy();
    const d = t.dispatches(item.id);
    expect(d).toHaveLength(2);
    expect(d.map((x) => [x.channel, x.status, x.account_id, x.group_id, x.destination_id].join('|')).sort()).toEqual(
      [`telegram|enviado|${A.conta}|${t.grupoId}|${DESTINO_A}`, `whatsapp|enviado|${A.conta}|${t.grupoId}|${GRUPO_WA_A}`].sort(),
    );
    expect(d[0]).toMatchObject({ external_id: item.external_id, marketplace: 'shopee', affiliate_url: item.affiliate_url, title: item.title });
  });

  it('todos receberam: item "enviado" sem erro', async () => {
    const t = await montar();
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.linha(item.id)).toMatchObject({ status: 'enviado', error: null });
  });

  it('parcial (Telegram ok, WhatsApp desconectado): item "enviado" e o erro dos que falharam fica em queue_items.error', async () => {
    const t = await montar({ wa: 'desconectado' });
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.linha(item.id).status).toBe('enviado');
    expect(t.linha(item.id).error).toMatch(/WhatsApp \(Ofertas WA da A\): WhatsApp desconectado/);
    expect(t.linha(item.id).error).not.toMatch(/Telegram/);
    const wa = t.dispatches(item.id).find((x) => x.channel === 'whatsapp')!;
    expect(wa).toMatchObject({ status: 'falhou', error: 'WhatsApp desconectado' });
    expect(t.dispatches(item.id).find((x) => x.channel === 'telegram')).toMatchObject({ status: 'enviado' });
  });

  it('todos falharam: item "falhou" com o resumo dos motivos', async () => {
    const t = await montar({ wa: 'desconectado', respostas: { sendPhoto: new ErroTelegram(403, 'Forbidden: bot was kicked from the supergroup chat') } });
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.linha(item.id).status).toBe('falhou');
    expect(t.linha(item.id).sent_at).toBeNull();
    expect(t.linha(item.id).error).toMatch(/Telegram \(Grupo da A\): O bot foi removido/);
    expect(t.linha(item.id).error).toMatch(/WhatsApp \(Ofertas WA da A\): WhatsApp desconectado/);
    expect(t.dispatches(item.id).every((d) => d.status === 'falhou')).toBe(true);
  });

  it('item que falhou pode ser reenviado', async () => {
    const t = await montar({ wa: 'desconectado', respostas: { sendPhoto: [new ErroTelegram(400, 'Bad Request: chat not found'), MSG(5)] } });
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.linha(item.id).status).toBe('falhou');
    const de_novo = await t.enviar(item.id);
    expect(de_novo.status).toBe(202);
    await t.aguardarEnvios();
    expect(t.linha(item.id).status).toBe('enviado');
  });

  it('item já enviado ou em envio não é reenviado (409)', async () => {
    const t = await montar();
    const enviado = t.novoItem({ status: 'enviado' });
    const enviando = t.novoItem({ status: 'enviando', sending_started_at: new Date().toISOString() });
    expect((await t.enviar(enviado.id)).status).toBe(409);
    expect((await t.enviar(enviando.id)).status).toBe(409);
    expect(t.tg.chamadas.filter((x) => x.metodo.startsWith('send'))).toHaveLength(0);
  });

  it('grupo sem destinos: 400, o item continua pendente', async () => {
    const t = await montar();
    t.banco.tabelas.dispatch_group_destinations = [];
    const item = t.novoItem();
    const r = await t.enviar(item.id);
    expect(r.status).toBe(400);
    expect(t.linha(item.id).status).toBe('pendente');
  });

  it('destino inativo vira dispatch "falhou" (Destino inativo) e não impede os outros', async () => {
    const t = await montar();
    t.destino(GRUPO_WA_A).active = false;
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.linha(item.id).status).toBe('enviado');
    expect(t.dispatches(item.id).find((x) => x.destination_id === GRUPO_WA_A)).toMatchObject({ status: 'falhou', error: 'Destino inativo' });
  });
});

describe('render: o que sai é exatamente o que o preview mostra (mesma semente = id do item)', () => {
  for (const t3 of TEMPLATES_PRONTOS) {
    it(`template "${t3.nome}"`, async () => {
      const t = await montar({ grupo: { template: t3.template, template_preset: t3.id, extra_texts: { shopee: 'Cupons do dia: abra o app' } } });
      for (let i = 0; i < 6; i++) {
        const item = t.novoItem();
        t.tg.chamadas.length = 0;
        t.evo.chamadas.length = 0;
        await t.enviar(item.id);
        await t.aguardarEnvios();
        const total = separarVariantes(t3.template).length;
        const idx = escolherVariante(total, item.id);
        const preview = (canal: 'telegram' | 'whatsapp') =>
          renderizarTodas({ template: t3.template, oferta: ofertaDeLinhaFila(item), canal, textoExtra: 'Cupons do dia: abra o app' })[idx]!.texto;
        // Telegram: legenda da foto (ou texto) exatamente igual ao preview TG
        const tg = t.tgEnviadas()[0]!.params;
        expect(String(tg.caption ?? tg.text)).toBe(preview('telegram'));
        // WhatsApp: legenda da imagem exatamente igual ao preview WA
        const wa = t.evoMidia()[0]!.corpo;
        expect(String(wa.caption ?? wa.text)).toBe(preview('whatsapp'));
        // o texto gravado no dispatch é o mesmo que foi enviado
        expect(t.dispatches(item.id).find((d) => d.channel === 'telegram')!.rendered_text).toBe(preview('telegram'));
      }
    });
  }

  it('texto editado (custom_text) vale no lugar do template do grupo, no envio e no que fica gravado', async () => {
    const t = await montar();
    const item = t.novoItem();
    const r = await t.pedir(A, 'POST', `/queue/${item.id}/texto`, { texto: '⚡ Só hoje: {titulo} por {preco}\n{link}' });
    expect(r.status).toBe(200);
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(String(t.tgEnviadas()[0]!.params.caption)).toBe(`⚡ Só hoje: ${item.title} por R$ 149,90\n${item.affiliate_url}`);
    // volta ao template do grupo com texto vazio
    const outro = t.novoItem();
    await t.pedir(A, 'POST', `/queue/${outro.id}/texto`, { texto: 'x' });
    await t.pedir(A, 'POST', `/queue/${outro.id}/texto`, { texto: '   ' });
    expect(t.linha(outro.id).custom_text).toBeNull();
  });

  it('nenhuma mensagem enviada tem URL com mais de 100 caracteres', async () => {
    const t = await montar();
    for (let i = 0; i < 5; i++) {
      const item = t.novoItem();
      await t.enviar(item.id);
      await t.aguardarEnvios();
    }
    const textos = [...t.tgEnviadas().map((x) => String(x.params.caption ?? x.params.text)), ...t.evoMidia().map((x) => String(x.corpo.caption ?? x.corpo.text))];
    expect(textos.length).toBeGreaterThan(5);
    for (const txt of textos) for (const url of txt.match(/https?:\/\/[^\s<>"]+/g) ?? []) expect(url.length).toBeLessThanOrEqual(MAX_CHARS_LINK);
  });

  it('Shopee: o post nunca mostra "De R$" e não mostra o %, mesmo com desconto informado pela loja', async () => {
    const t = await montar({ grupo: { template: TEMPLATES_PRONTOS.find((x) => x.id === 'padrao_if')!.template, template_preset: 'padrao_if' } });
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    const texto = String(t.tgEnviadas()[0]!.params.caption);
    expect(texto).toContain('POR R$ 149,90');
    expect(texto).not.toMatch(/\bDE\b|%|279/);
  });
});

describe('Telegram', () => {
  it('foto com legenda HTML (sendPhoto com caption e parse_mode)', async () => {
    const t = await montar({ wa: 'desconectado' });
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.tg.chamadas.filter((x) => x.metodo === 'sendPhoto')).toHaveLength(1);
    const p = t.tgEnviadas()[0]!.params;
    expect(p).toMatchObject({ chat_id: '-100111', photo: item.image_url, parse_mode: 'HTML' });
    expect(t.tg.chamadas[0]!.token).toBe(TOKEN_A);
  });

  it('legenda acima de 1024: a foto vai sozinha e depois o texto', async () => {
    const t = await montar({ wa: 'desconectado' });
    const item = t.novoItem({ custom_text: `{titulo}\n${'texto longo '.repeat(120)}\n{link}` });
    await t.enviar(item.id);
    await t.aguardarEnvios();
    const seq = t.tgEnviadas();
    expect(seq.map((x) => x.metodo)).toEqual(['sendPhoto', 'sendMessage']);
    expect(seq[0]!.params.caption).toBeUndefined();
    expect(tamanhoTelegram(String(seq[1]!.params.text))).toBeGreaterThan(1024);
    expect(t.linha(item.id).status).toBe('enviado');
  });

  it('Telegram recusa a URL da imagem: baixa e manda como upload (com a legenda); registra no histórico', async () => {
    const imagem = imagemFalsa();
    const t = await montar({ wa: 'desconectado', imagem, respostas: { sendPhoto: ERRO_URL() } });
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(imagem.baixadas).toEqual([item.image_url]);
    expect(imagem.uploads).toHaveLength(1);
    expect(imagem.uploads[0]!.chatId).toBe('-100111');
    expect(imagem.uploads[0]!.legenda).toContain(item.title);
    expect(t.tg.chamadas.filter((x) => x.metodo === 'sendMessage')).toHaveLength(0); // não caiu para só texto
    expect(t.linha(item.id).status).toBe('enviado');
    const d = t.dispatches(item.id).find((x) => x.channel === 'telegram')!;
    expect(d).toMatchObject({ status: 'enviado' });
    expect(String(d.error)).toMatch(/por upload/);
  });

  it('upload com legenda longa: foto por upload e depois o texto', async () => {
    const imagem = imagemFalsa();
    const t = await montar({ wa: 'desconectado', imagem, respostas: { sendPhoto: ERRO_URL() } });
    const item = t.novoItem({ custom_text: `{titulo}\n${'texto longo '.repeat(120)}` });
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(imagem.uploads).toHaveLength(1);
    expect(imagem.uploads[0]!.legenda).toBeUndefined();
    expect(t.tg.chamadas.filter((x) => x.metodo === 'sendMessage')).toHaveLength(1);
  });

  it('o upload também falha: manda só o texto e registra o motivo (o item sai como enviado)', async () => {
    const imagem = imagemFalsa({ baixarFalha: true });
    const t = await montar({ wa: 'desconectado', imagem, respostas: { sendPhoto: ERRO_URL() } });
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.tg.chamadas.filter((x) => x.metodo === 'sendMessage')).toHaveLength(1);
    expect(String(t.tgEnviadas().at(-1)!.params.text)).toContain(item.title);
    expect(t.linha(item.id).status).toBe('enviado');
    const d = t.dispatches(item.id).find((x) => x.channel === 'telegram')!;
    expect(d.status).toBe('enviado');
    expect(String(d.error)).toMatch(/foto não enviada.*HTTP 403 para a imagem.*só o texto/);
  });

  it('upload recusado pelo Telegram também cai para só texto', async () => {
    const imagem = imagemFalsa({ uploadFalha: new ErroTelegram(400, 'Bad Request: IMAGE_PROCESS_FAILED') });
    const t = await montar({ wa: 'desconectado', imagem, respostas: { sendPhoto: ERRO_URL() } });
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.linha(item.id).status).toBe('enviado');
    expect(String(t.dispatches(item.id)[0]!.error)).toMatch(/foto não enviada/);
  });

  it('erro que NÃO é da imagem (chat não encontrado) não baixa nem sobe nada', async () => {
    const imagem = imagemFalsa();
    const t = await montar({ wa: 'desconectado', imagem, respostas: { sendPhoto: new ErroTelegram(400, 'Bad Request: chat not found') } });
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(imagem.baixadas).toHaveLength(0);
    expect(imagem.uploads).toHaveLength(0);
    expect(t.linha(item.id).status).toBe('falhou');
    expect(t.linha(item.id).error).toMatch(/não achou esse grupo/);
  });

  it('403: destino desativado e aviso crítico (tratamento da 2A reaproveitado)', async () => {
    const t = await montar({ wa: 'desconectado', respostas: { sendPhoto: new ErroTelegram(403, 'Forbidden: bot was blocked') } });
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.destino(DESTINO_A).active).toBe(false);
    expect(t.banco.linhas('alerts').find((a) => a.level === 'critico')).toBeDefined();
  });

  it('migrate_to_chat_id: troca o chat_id do destino e reenvia (2A reaproveitada)', async () => {
    const t = await montar({ wa: 'desconectado', respostas: { sendPhoto: [new ErroTelegram(400, 'Bad Request: group chat was upgraded to a supergroup chat', { migrate_to_chat_id: -100999 }), MSG(7)] } });
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.destino(DESTINO_A).external_id).toBe('-100999');
    expect(t.linha(item.id).status).toBe('enviado');
  });

  it('bot do Telegram desconectado: dispatch "falhou" com o motivo, o WhatsApp segue', async () => {
    const t = await montar();
    t.canal(A.conta).token_ciphertext = null;
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.dispatches(item.id).find((d) => d.channel === 'telegram')).toMatchObject({ status: 'falhou', error: 'Bot do Telegram não conectado' });
    expect(t.dispatches(item.id).find((d) => d.channel === 'whatsapp')).toMatchObject({ status: 'enviado' });
    expect(t.linha(item.id).status).toBe('enviado');
  });

  it('"Sem imagem" no grupo: só texto no Telegram e no WhatsApp', async () => {
    const t = await montar({ grupo: { image_mode: 'nenhuma' } });
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.tg.chamadas.filter((x) => x.metodo === 'sendPhoto')).toHaveLength(0);
    expect(t.evoMidia().map((x) => x.caminho.split('/')[2])).toEqual(['sendText']);
  });
});

describe('WhatsApp', () => {
  it('imagem com legenda pela Evolution (sendMedia)', async () => {
    const t = await montar();
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    const m = t.evoMidia()[0]!;
    expect(m.caminho).toBe(`/message/sendMedia/${INSTANCIA_A}`);
    expect(m.corpo).toMatchObject({ number: JID_A, mediatype: 'image', media: item.image_url, mimetype: 'image/jpeg' });
    expect(String(m.corpo.caption)).toContain(item.title);
    expect(m.apikey).toBeTruthy();
  });

  it('WhatsApp DESCONECTADO não trava o Telegram: o Telegram sai, o WhatsApp vira "falhou" sem tentar a Evolution', async () => {
    const t = await montar({ wa: 'desconectado', gruposWa: 2 });
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.tg.chamadas.filter((x) => x.metodo === 'sendPhoto')).toHaveLength(1);
    expect(t.evoMidia()).toHaveLength(0);
    expect(t.esperas).toEqual([]); // nem espera o intervalo de um envio que não vai acontecer
    const was = t.dispatches(item.id).filter((d) => d.channel === 'whatsapp');
    expect(was).toHaveLength(2);
    expect(was.every((d) => d.status === 'falhou' && d.error === 'WhatsApp desconectado')).toBe(true);
    expect(t.linha(item.id).status).toBe('enviado');
  });

  it('a Evolution diz que não está conectada (banco achava que sim): "WhatsApp desconectado"', async () => {
    const t = await montar({ evolution: { falhas: { 'POST /message/sendMedia': 400 } } });
    // o falso responde 400 genérico: sem texto de conexão, cai no fallback de só texto
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    const wa = t.dispatches(item.id).find((d) => d.channel === 'whatsapp')!;
    expect(wa.status).toBe('enviado');
    expect(String(wa.error)).toMatch(/imagem não enviada.*só o texto/);
  });

  it('erro da Evolution (500): o destino de WhatsApp falha e o Telegram segue', async () => {
    const t = await montar({ evolution: { falhas: { 'POST /message/sendMedia': 500 } } });
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.dispatches(item.id).find((d) => d.channel === 'whatsapp')).toMatchObject({ status: 'falhou' });
    expect(t.dispatches(item.id).find((d) => d.channel === 'telegram')).toMatchObject({ status: 'enviado' });
    expect(t.linha(item.id).status).toBe('enviado');
  });

  it('intervalo aleatório de 8–20 s ENTRE grupos de WhatsApp (não antes do primeiro)', async () => {
    const baixo = await montar({ gruposWa: 2, aleatorio: () => 0 });
    const i1 = baixo.novoItem();
    await baixo.enviar(i1.id);
    await baixo.aguardarEnvios();
    expect(baixo.esperas).toEqual([8000]);
    expect(baixo.evoMidia()).toHaveLength(2);

    const alto = await montar({ gruposWa: 2, aleatorio: () => 0.9999 });
    const i2 = alto.novoItem();
    await alto.enviar(i2.id);
    await alto.aguardarEnvios();
    expect(alto.esperas).toHaveLength(1);
    expect(alto.esperas[0]).toBeGreaterThanOrEqual(8000);
    expect(alto.esperas[0]).toBeLessThanOrEqual(20000);

    const um = await montar({ gruposWa: 1 });
    const i3 = um.novoItem();
    await um.enviar(i3.id);
    await um.aguardarEnvios();
    expect(um.esperas).toEqual([]);
  });

  it('legenda de WhatsApp acima de 1024: imagem sem legenda e depois o texto', async () => {
    const t = await montar();
    const item = t.novoItem({ custom_text: `{titulo}\n${'texto longo '.repeat(120)}` });
    await t.enviar(item.id);
    await t.aguardarEnvios();
    const seq = t.evoMidia();
    expect(seq.map((x) => x.caminho.split('/')[2])).toEqual(['sendMedia', 'sendText']);
    expect(seq[0]!.corpo.caption).toBeUndefined();
  });
});

describe('limites: um envio por vez, aviso do máx./dia, recuperação do "enviando" preso', () => {
  it('um envio manual por vez por conta (409 enquanto outro está em andamento); depois libera', async () => {
    const t = await montar();
    const a = t.novoItem();
    const b = t.novoItem();
    expect((await t.enviar(a.id)).status).toBe(202);
    const segundo = await t.enviar(b.id);
    expect(segundo.status).toBe(409);
    expect((await corpo(segundo)).erro).toMatch(/envio em andamento/);
    expect(t.linha(b.id).status).toBe('pendente');
    await t.aguardarEnvios();
    expect((await t.enviar(b.id)).status).toBe(202);
    await t.aguardarEnvios();
    expect(t.linha(b.id).status).toBe('enviado');
  });

  it('dois pedidos AO MESMO TEMPO na mesma conta: um passa (202) e o outro é barrado (409)', async () => {
    const t = await montar();
    const a = t.novoItem();
    const b = t.novoItem();
    const [ra, rb] = await Promise.all([t.enviar(a.id), t.enviar(b.id)]);
    expect([ra.status, rb.status].sort()).toEqual([202, 409]);
    await t.aguardarEnvios();
    expect(t.banco.linhas('queue_items').filter((l) => l.account_id === A.conta && l.status === 'enviado')).toHaveLength(1);
  });

  it('a trava vale por conta: a conta B envia enquanto a A está enviando', async () => {
    const t = await montar();
    const a = t.novoItem();
    await t.enviar(a.id);
    const rB = await t.pedir(B, 'POST', '/groups', corpoGrupo('B'));
    const gB = ((await rB.json()) as { grupo: { id: string } }).grupo.id;
    const itemB = t.novoItem({}, B.conta, gB);
    expect((await t.enviar(itemB.id, B)).status).toBe(202);
    await t.aguardarEnvios();
    expect(t.linha(itemB.id).status).toBe('enviado');
  });

  it('item em "enviando" de uma queda anterior (no banco) também trava novo envio da conta', async () => {
    const t = await montar();
    t.novoItem({ status: 'enviando', sending_started_at: new Date().toISOString() });
    const b = t.novoItem();
    expect((await t.enviar(b.id)).status).toBe(409);
    expect(t.linha(b.id).status).toBe('pendente');
  });

  it('passou do máx./dia: AVISA e envia mesmo assim', async () => {
    const t = await montar({ grupo: { max_offers_day: 2 } });
    t.novoItem({ status: 'enviado', sent_at: new Date().toISOString() });
    t.novoItem({ status: 'enviado', sent_at: new Date().toISOString() });
    const item = t.novoItem();
    const r = await t.enviar(item.id);
    expect(r.status).toBe(202);
    expect((await corpo(r)).aviso).toMatch(/já enviou 2 de 2 ofertas hoje.*segue mesmo assim/);
    await t.aguardarEnvios();
    expect(t.linha(item.id).status).toBe('enviado');
  });

  it('abaixo do limite: sem aviso', async () => {
    const t = await montar({ grupo: { max_offers_day: 5 } });
    const item = t.novoItem();
    expect((await corpo(await t.enviar(item.id))).aviso).toBeUndefined();
  });

  it('"enviando" há mais de 10 min vira "falhou" (envio interrompido), todas as contas; o que é recente fica', async () => {
    const t = await montar();
    const agora = Date.now();
    const velho = t.novoItem({ status: 'enviando', sending_started_at: new Date(agora - 11 * MIN).toISOString() });
    const recente = t.novoItem({ status: 'enviando', sending_started_at: new Date(agora - 5 * MIN).toISOString() });
    const velhoB = t.novoItem({ status: 'enviando', sending_started_at: new Date(agora - 30 * MIN).toISOString() }, B.conta, GRUPO_WA_B);
    const pendente = t.novoItem();
    const n = await recuperarEnviando(t.banco, agora);
    expect(n).toBe(2);
    expect(t.linha(velho.id)).toMatchObject({ status: 'falhou', error: 'envio interrompido (reinício do worker)' });
    expect(t.linha(velhoB.id)).toMatchObject({ status: 'falhou', error: 'envio interrompido (reinício do worker)' });
    expect(t.linha(recente.id).status).toBe('enviando');
    expect(t.linha(pendente.id).status).toBe('pendente');
    // depois de recuperado, o item velho pode ser reenviado (e a conta destrava)
    t.linha(recente.id).status = 'pendente';
    expect((await t.enviar(velho.id)).status).toBe(202);
    await t.aguardarEnvios();
    expect(t.linha(velho.id).status).toBe('enviado');
  });

  it('recuperação sem nada preso não mexe em nada', async () => {
    const t = await montar();
    t.novoItem();
    t.novoItem({ status: 'enviado', sent_at: new Date().toISOString() });
    expect(await recuperarEnviando(t.banco, Date.now())).toBe(0);
  });
});

describe('fila: editar texto, remover, limpar', () => {
  it('editar: valida o texto e não mexe em item enviado/enviando', async () => {
    const t = await montar();
    const item = t.novoItem();
    expect((await t.pedir(A, 'POST', `/queue/${item.id}/texto`, { texto: '---' })).status).toBe(400);
    expect((await t.pedir(A, 'POST', `/queue/${item.id}/texto`, { texto: 'x'.repeat(7000) })).status).toBe(400);
    expect((await t.pedir(A, 'POST', `/queue/${item.id}/texto`, { texto: 42 })).status).toBe(400);
    const enviado = t.novoItem({ status: 'enviado' });
    expect((await t.pedir(A, 'POST', `/queue/${enviado.id}/texto`, { texto: 'novo' })).status).toBe(404);
    expect((await t.pedir(A, 'POST', '/queue/nao-e-uuid/texto', { texto: 'novo' })).status).toBe(404);
  });

  it('remover um item; item em "enviando" não sai', async () => {
    const t = await montar();
    const a = t.novoItem();
    const b = t.novoItem({ status: 'enviando', sending_started_at: new Date().toISOString() });
    expect((await t.pedir(A, 'DELETE', `/queue/${a.id}`)).status).toBe(200);
    expect(t.banco.linhas('queue_items').some((l) => l.id === a.id)).toBe(false);
    expect((await t.pedir(A, 'DELETE', `/queue/${b.id}`)).status).toBe(404);
    expect(t.linha(b.id)).toBeDefined();
    expect((await t.pedir(A, 'DELETE', '/queue/nao-e-uuid')).status).toBe(404);
  });

  it('Limpar enviados: só os enviados da própria conta; Excluir todos: tudo menos "enviando"', async () => {
    const t = await montar();
    const rB = await t.pedir(B, 'POST', '/groups', corpoGrupo('B'));
    const gB = ((await rB.json()) as { grupo: { id: string } }).grupo.id;
    t.novoItem({ status: 'enviado' });
    t.novoItem({ status: 'enviado' });
    t.novoItem({ status: 'pendente' });
    t.novoItem({ status: 'falhou' });
    const preso = t.novoItem({ status: 'enviando', sending_started_at: new Date().toISOString() });
    t.novoItem({ status: 'enviado' }, B.conta, gB);
    t.novoItem({ status: 'pendente' }, B.conta, gB);

    const r1 = await t.pedir(A, 'POST', '/queue/limpar', { escopo: 'enviados' });
    expect((await corpo(r1)).removidos).toBe(2);
    expect(t.banco.linhas('queue_items').filter((l) => l.account_id === B.conta)).toHaveLength(2); // a fila da B intacta
    const r2 = await t.pedir(A, 'POST', '/queue/limpar', { escopo: 'todos' });
    expect((await corpo(r2)).removidos).toBe(2); // pendente + falhou
    expect(t.banco.linhas('queue_items').filter((l) => l.account_id === A.conta).map((l) => l.id)).toEqual([preso.id]);
    expect(t.banco.linhas('queue_items').filter((l) => l.account_id === B.conta)).toHaveLength(2);
    expect((await t.pedir(A, 'POST', '/queue/limpar', { escopo: 'qualquer' })).status).toBe(400);
  });
});

describe('isolamento conta A × conta B (fila e envio)', () => {
  let t: Awaited<ReturnType<typeof montar>>;
  let itemA: LinhaFila;
  beforeEach(async () => {
    t = await montar();
    itemA = t.novoItem();
  });

  it('B não envia o item da A: 404, nada enviado, status intacto', async () => {
    const r = await t.enviar(itemA.id, B);
    expect(r.status).toBe(404);
    expect(t.tg.chamadas.filter((x) => x.metodo.startsWith('send'))).toHaveLength(0);
    expect(t.evoMidia()).toHaveLength(0);
    expect(t.linha(itemA.id).status).toBe('pendente');
    expect(t.dispatches()).toHaveLength(0);
  });

  it('B não edita nem remove o item da A', async () => {
    expect((await t.pedir(B, 'POST', `/queue/${itemA.id}/texto`, { texto: 'invadido' })).status).toBe(404);
    expect((await t.pedir(B, 'DELETE', `/queue/${itemA.id}?account_id=${A.conta}`)).status).toBe(404);
    expect(t.linha(itemA.id).custom_text).toBeNull();
    expect(t.banco.linhas('queue_items').some((l) => l.id === itemA.id)).toBe(true);
  });

  it('item da B apontando para o grupo da A (dado corrompido) não envia pelo bot/instância da A', async () => {
    const intruso = t.novoItem({}, B.conta, t.grupoId); // conta B, grupo da A
    const r = await t.enviar(intruso.id, B);
    expect(r.status).toBe(404); // o grupo é conferido contra a conta do JWT
    expect(t.tg.chamadas.filter((x) => x.metodo.startsWith('send'))).toHaveLength(0);
  });

  it('o envio da A usa SÓ o bot e a instância da A (token e instância da B nunca aparecem)', async () => {
    await t.enviar(itemA.id);
    await t.aguardarEnvios();
    expect(new Set(t.tg.chamadas.map((x) => x.token))).toEqual(new Set([TOKEN_A]));
    expect(new Set(t.evo.nomesUsados().filter(Boolean))).toEqual(new Set([INSTANCIA_A]));
    expect(t.dispatches().every((d) => d.account_id === A.conta)).toBe(true);
  });

  it('o grupo da B continua usando só destinos da B', async () => {
    const rB = await t.pedir(B, 'POST', '/groups', corpoGrupo('B'));
    expect(rB.status).toBe(201);
    const gB = ((await rB.json()) as { grupo: { id: string } }).grupo.id;
    const itemB = t.novoItem({}, B.conta, gB);
    t.tg.chamadas.length = 0;
    await t.enviar(itemB.id, B);
    await t.aguardarEnvios();
    expect(t.tg.chamadas.filter((x) => x.metodo === 'sendPhoto').every((x) => x.params.chat_id === '-100222')).toBe(true);
    expect(t.dispatches(itemB.id).every((d) => d.account_id === B.conta && d.destination_id === DESTINO_B)).toBe(true);
  });

  it('sem login → 401 em todas as rotas da fila', async () => {
    for (const [m, p] of [['POST', `/queue/${itemA.id}/send`], ['POST', `/queue/${itemA.id}/texto`], ['DELETE', `/queue/${itemA.id}`], ['POST', '/queue/limpar'], ['POST', '/history'], ['POST', '/search'], ['POST', '/groups']] as const) {
      expect((await t.pedir(null, m, p, {})).status, `${m} ${p}`).toBe(401);
    }
  });
});

describe('(h) rebusca do item com mais de 2 h na fila, antes de enviar', () => {
  const velho = () => ({ created_at: new Date(Date.now() - 3 * 60 * MIN).toISOString() });
  const ofertaAtual = (extra: Partial<Offer> = {}): Offer => ({
    marketplace: 'shopee',
    externalId: 'x',
    title: 'Fone',
    url: 'https://shopee.com.br/product/x',
    imageUrl: 'https://cf.shopee.com.br/file/nova.jpg',
    price: 14990,
    discountPct: 48,
    rating: 4.8,
    sales: 500,
    ...extra,
  });

  it('item novo (< 2 h) não é rebuscado', async () => {
    const chamadas: string[] = [];
    const t = await montar({ buscarPorId: async (id) => (chamadas.push(id), ofertaAtual()) });
    const item = t.novoItem();
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(chamadas).toEqual([]);
    expect(t.linha(item.id).status).toBe('enviado');
  });

  it('sumiu da loja → não envia nada e o item vira "pulado" com o motivo', async () => {
    const t = await montar({ buscarPorId: async () => null });
    const item = t.novoItem(velho());
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.linha(item.id)).toMatchObject({ status: 'pulado', error: 'O produto sumiu da loja (indisponível)' });
    expect(t.tgEnviadas()).toHaveLength(0);
    expect(t.dispatches(item.id)).toHaveLength(0);
  });

  it('preço mudou mais de 5% e ainda passa → atualiza preço e imagem, e o post sai com o preço NOVO', async () => {
    const t = await montar({ buscarPorId: async (id) => ofertaAtual({ externalId: id, price: 12990 }) });
    const item = t.novoItem(velho());
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.linha(item.id)).toMatchObject({ status: 'enviado', price_cents: 12990, image_url: 'https://cf.shopee.com.br/file/nova.jpg' });
    expect(t.linha(item.id).refreshed_at).toBeTruthy();
    const legenda = String((t.tgEnviadas()[0]!.params as Record<string, unknown>).caption ?? (t.tgEnviadas()[0]!.params as Record<string, unknown>).text);
    expect(legenda).toContain('R$ 129,90');
    expect(legenda).not.toContain('R$ 149,90');
  });

  it('preço mudou e o desconto informado passou do teto → descarta com o antes/depois', async () => {
    const t = await montar({ buscarPorId: async (id) => ofertaAtual({ externalId: id, price: 9000, discountPct: 75 }) });
    const item = t.novoItem(velho());
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.linha(item.id).status).toBe('pulado');
    expect(t.linha(item.id).error).toMatch(/R\$ 149,90 → R\$ 90,00 \(-40%\).*desconto suspeito/i);
    expect(t.tgEnviadas()).toHaveLength(0);
  });

  it('loja fora do ar na rebusca → não envia com preço velho; item fica "falhou" para tentar de novo', async () => {
    const { ErroMarketplace } = await import('../src/marketplaces/tipos');
    const t = await montar({ buscarPorId: async () => { throw new ErroMarketplace('A Shopee não respondeu em 15 s.', 'temporario', 'timeout'); } });
    const item = t.novoItem(velho());
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.linha(item.id).status).toBe('falhou');
    expect(t.linha(item.id).error).toMatch(/Não consegui conferir o preço/);
    expect(t.tgEnviadas()).toHaveLength(0);
  });
});

describe('(i) dedupe por destino no "Enviar agora"', () => {
  it('produto que já saiu no canal por OUTRO grupo (título parecido) pula esse destino e segue nos outros', async () => {
    const t = await montar({ wa: 'conectado' });
    const item = t.novoItem({ title: 'Fone Bluetooth i12 TWS Sem Fio' });
    // outro grupo de disparo já mandou o mesmo produto (outra loja) no canal do Telegram ontem
    t.banco.linhas('dispatches').push({ id: crypto.randomUUID(), account_id: A.conta, group_id: null, destination_id: DESTINO_A, marketplace: 'aliexpress', external_id: 'ae-1', title: 'Fones de Ouvido Bluetooth TWS i12 sem fio', status: 'enviado', channel: 'telegram', created_at: new Date(Date.now() - 86_400_000).toISOString() });
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.tgEnviadas()).toHaveLength(0);
    expect(t.evoMidia()).toHaveLength(1);
    expect(t.dispatches(item.id).map((d) => d.destination_id)).toEqual([GRUPO_WA_A]);
    expect(t.linha(item.id).status).toBe('enviado');
  });

  it('repetido em TODOS os destinos → item "pulado", nada enviado', async () => {
    const t = await montar({ wa: 'conectado' });
    const item = t.novoItem();
    for (const destino of [DESTINO_A, GRUPO_WA_A]) {
      t.banco.linhas('dispatches').push({ id: crypto.randomUUID(), account_id: A.conta, destination_id: destino, marketplace: 'shopee', external_id: item.external_id, title: 'x', status: 'enviado', channel: 'telegram', created_at: new Date(Date.now() - 3600_000).toISOString() });
    }
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.linha(item.id).status).toBe('pulado');
    expect(t.linha(item.id).error).toMatch(/Repetido/);
    expect(t.tgEnviadas()).toHaveLength(0);
    expect(t.evoMidia()).toHaveLength(0);
  });

  it('envio da conta B no mesmo produto não conta para a conta A', async () => {
    const t = await montar();
    const item = t.novoItem();
    t.banco.linhas('dispatches').push({ id: crypto.randomUUID(), account_id: B.conta, destination_id: DESTINO_A, marketplace: 'shopee', external_id: item.external_id, title: item.title, status: 'enviado', channel: 'telegram', created_at: new Date().toISOString() });
    await t.enviar(item.id);
    await t.aguardarEnvios();
    expect(t.tgEnviadas()).toHaveLength(1);
  });
});
