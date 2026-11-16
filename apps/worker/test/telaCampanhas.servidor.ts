// Worker de verdade (rotas) com banco em memória e dados de exemplo, para conferir a tela /campanhas no Chromium.
// Não é teste do vitest. Uso: ver scripts/conferir-tela-campanhas.cjs.
import { serve } from '@hono/node-server';
import { A, cenario, GRUPO_WA_A } from './cenario';

const brt = (dia: string, hora: string) => new Date(`${dia}T${hora}-03:00`).toISOString();
const t = cenario({}, { gruposWa: true, linksHost: 'go.exemplo.invalid', agora: () => Date.parse(brt('2026-11-16', '15:00:00')) });
const G2 = 'dc000000-0000-4000-a000-000000000009';
t.banco.linhas('destinations').push({ id: G2, account_id: A.conta, channel: 'whatsapp', external_id: '120363000000000009@g.us', name: 'Achadinhos da Casa e Cozinha — grupo 2 (nome comprido de propósito)', active: true });
const pedir = async (m: string, c: string, corpo?: unknown) => (await (await t.pedir(A, m, c, corpo)).json()) as any;
(async () => {
  const link = (await pedir('POST', '/links', { name: 'Black Friday', slug: 'black-friday', targets: [{ type: 'url', url: 'https://chat.whatsapp.com/AbCdEfGhIjKlMnOpQrStUv' }] })).link.id;
  const c1 = (await pedir('POST', '/campanhas', { name: 'Black Friday — Instagram', smart_link_id: link, destination_ids: [GRUPO_WA_A, G2], starts_on: '2026-11-10', ends_on: '2026-11-20' })).campanha.id;
  await pedir('POST', '/campanhas', { name: 'Aquecimento', smart_link_id: link, destination_ids: [GRUPO_WA_A], starts_on: '2026-11-01', ends_on: '2026-11-10' });
  await pedir('POST', `/campanhas/${c1}/gastos`, { amount_cents: 2590, day: '2026-11-10' });
  await pedir('POST', `/campanhas/${c1}/gastos`, { amount_cents: 4000, day: '2026-11-11' });
  let n = 0;
  for (const [dia, v, b, e] of [['2026-11-10', 40, 12, 9], ['2026-11-11', 55, 20, 14], ['2026-11-12', 12, 3, 2]] as const) {
    for (let i = 0; i < v; i++) t.banco.linhas('link_clicks').push({ id: n++, link_id: link, clicked_at: brt(dia, '10:00:00'), kind: 'visita', device: 'mobile' });
    for (let i = 0; i < b; i++) t.banco.linhas('link_clicks').push({ id: n++, link_id: link, clicked_at: brt(dia, '10:05:00'), kind: 'botao', device: 'mobile' });
    for (let i = 0; i < e; i++) t.banco.linhas('group_member_events').push({ id: n++, account_id: A.conta, destination_id: GRUPO_WA_A, action: 'entrou', participant_hash: 'h', at: brt(dia, '11:00:00') });
  }
  t.banco.linhas('group_member_events').push({ id: n++, account_id: A.conta, destination_id: GRUPO_WA_A, action: 'entrou', participant_hash: 'h', at: brt('2026-10-01', '11:00:00') });
  serve({ fetch: t.app.fetch, port: 8799, hostname: '127.0.0.1' }, () => console.log('worker de teste em 8799'));
})();
