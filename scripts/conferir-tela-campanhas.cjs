// Confere a tela /campanhas no Chromium (390 e 1366 px): critérios T1–T5 do item 3 (docs/03-FASES.md).
// Supabase simulado por interceptação; o worker é o de verdade (rotas), com banco em memória. Não roda no `pnpm test`.
//
// Em três terminais, a partir da raiz:
//   (cd apps/worker && npx tsx test/telaCampanhas.servidor.ts)
//   (cd apps/web && VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_teste \
//      VITE_WORKER_URL=http://127.0.0.1:8799 npx vite --port 5199 --host 127.0.0.1)
//   node scripts/conferir-tela-campanhas.cjs        (precisa do pacote playwright com Chromium)
// O roteiro lança e apaga um gasto: reinicie o worker de teste antes de rodar de novo depois de uma falha.
const { chromium } = require('playwright');
const A = { user: '0a000000-0000-4000-a000-000000000001', conta: 'aaaaaaaa-0000-4000-a000-000000000001' };
const SHOTS = process.env.SHOTS || require('node:os').tmpdir();
const falhas = [];
const ok = (cond, msg) => { console.log((cond ? 'ok   ' : 'FALHA') + ' ' + msg); if (!cond) falhas.push(msg); };

async function abrir(browser, largura) {
  const ctx = await browser.newContext({ viewport: { width: largura, height: 900 }, deviceScaleFactor: 1, timezoneId: 'America/Sao_Paulo' });
  await ctx.addInitScript(([user]) => {
    const agora = Math.floor(Date.now() / 1000);
    localStorage.setItem('sb-fake-auth-token', JSON.stringify({ access_token: 'jwt-da-a', refresh_token: 'r', token_type: 'bearer', expires_in: 36000, expires_at: agora + 36000, user: { id: user, email: 'a@exemplo.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } }));
  }, [A.user]);
  const page = await ctx.newPage();
  // Fixa o relógio do navegador no mesmo "agora" do worker de teste (16/11/2026 15h de Brasília).
  await page.clock.setFixedTime(new Date('2026-11-16T18:00:00Z'));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await page.route('https://fake.supabase.co/**', async (route) => {
    const u = route.request().url();
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    let corpo = [];
    if (u.includes('/rest/v1/account_members')) corpo = { role: 'owner', accounts: { id: A.conta, name: 'Conta de teste', plan_id: 'owner', whatsapp_instance: 'if-aaaaaaaa', created_at: '2026-01-01T00:00:00Z', plans: { name: 'Dono', features: ['transmissao', 'monitoramento', 'links', 'paginas_ponte', 'campanhas'], max_groups: null, max_marketplaces: null } } };
    else if (u.includes('/rest/v1/profiles')) corpo = { display_name: 'Guilherme' };
    else if (u.includes('/auth/v1/user')) corpo = { id: A.user, email: 'a@exemplo.invalid', aud: 'authenticated' };
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  });
  await page.route('http://127.0.0.1:8799/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const r = await route.fetch();
    return route.fulfill({ response: r, headers: { ...r.headers(), ...cors } });
  });
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  return { ctx, page, erros };
}
const semRolagem = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

(async () => {
  const browser = await chromium.launch();
  for (const largura of [390, 1366]) {
    const { ctx, page, erros } = await abrir(browser, largura);
    await page.goto('http://127.0.0.1:5199/campanhas');
    await page.getByText('Black Friday — Instagram').waitFor({ timeout: 15000 });
    const cartao = page.locator('[data-slot="card"]', { hasText: 'Black Friday — Instagram' });
    const txt = (await cartao.innerText()).replace(/\s+/g, ' ');
    ok(await page.getByTestId('aviso-estimativa').first().isVisible(), `[${largura}] T1 aviso de estimativa visível na lista`);
    ok((await page.getByTestId('aviso-estimativa').first().innerText()).includes('estimativa'), `[${largura}] T1 aviso diz "estimativa"`);
    ok(!(await page.locator('body').innerText()).toLowerCase().includes('custo por entrada real'), `[${largura}] T1 não promete "custo por entrada real"`);
    ok(txt.includes('R$ 65,90'), `[${largura}] gasto R$ 65,90 (2590 + 4000) — veio: ${txt.slice(0, 260)}`);
    ok(/Visitas ao link 107/.test(txt) && /Cliques no botão 35/.test(txt), `[${largura}] T3 visitas (107) e botão (35) separados`);
    ok(/Entradas no grupo 25/.test(txt) && txt.includes('R$ 2,64'), `[${largura}] 25 entradas e custo estimado R$ 2,64 (6590 ÷ 25)`);
    ok(txt.includes('divide grupo com outra campanha'), `[${largura}] selo de sobreposição na lista`);
    const aq = (await page.locator('[data-slot="card"]', { hasText: 'Aquecimento' }).innerText()).replace(/\s+/g, ' ');
    ok(aq.includes('sem gasto lançado') && /estimado\) —/.test(aq), `[${largura}] T2 sem gasto: "—" e "sem gasto lançado"`);
    ok(await semRolagem(page), `[${largura}] T5 lista sem rolagem lateral`);
    await page.screenshot({ path: `${SHOTS}/lista-${largura}.png`, fullPage: true });

    await cartao.getByRole('button', { name: 'Detalhes e gasto' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByText('Dia a dia').waitFor();
    let d = (await dlg.innerText()).replace(/\s+/g, ' ');
    ok(await dlg.getByTestId('aviso-estimativa').isVisible(), `[${largura}] T1 aviso de estimativa visível no detalhe`);
    ok(d.includes('A campanha Aquecimento usa o mesmo grupo'), `[${largura}] T4 aviso de sobreposição nomeia a outra campanha`);
    ok(d.includes('ainda não registrou nenhuma entrada ou saída do grupo Achadinhos'), `[${largura}] T4 aviso de monitoramento incompleto`);
    ok(/10\/11 40 12 9 R\$ 25,90 R\$ 2,88/.test(d), `[${largura}] linha do dia 10/11 com custo diário (2590 ÷ 9 = 2,88)`);
    ok(/16\/11/.test(d) && !/17\/11 \d/.test(d), `[${largura}] série para em hoje (16/11), não vai até o fim (20/11)`);
    ok(await semRolagem(page), `[${largura}] T5 detalhe sem rolagem lateral`);
    await page.screenshot({ path: `${SHOTS}/detalhe-${largura}.png` });

    // Lançar gasto sem dia: some o custo por dia, total sobe. Depois valor inválido.
    await dlg.getByLabel('Valor (R$)').fill('1.234,10');
    await dlg.getByRole('button', { name: 'Lançar' }).click();
    await dlg.getByText('Período todo', { exact: true }).waitFor();
    d = (await dlg.innerText()).replace(/\s+/g, ' ');
    ok(d.includes('R$ 1.300,00') && d.includes('R$ 52,00'), `[${largura}] lançou "1.234,10": gasto R$ 1.300,00 e custo R$ 52,00`);
    ok(d.includes('Gasto e custo por dia só aparecem quando todos os lançamentos têm dia'), `[${largura}] lançamento sem dia tira o custo diário e explica`);
    await dlg.getByLabel('Valor (R$)').fill('12,345');
    await dlg.getByRole('button', { name: 'Lançar' }).click();
    ok(await dlg.getByRole('alert').isVisible(), `[${largura}] valor "12,345" recusado na tela`);
    await dlg.getByRole('button', { name: /Apagar lançamento de R\$ 1\.234,10/ }).click();
    await dlg.getByText('Período todo', { exact: true }).waitFor({ state: 'detached' });
    await dlg.getByRole('button', { name: 'Fechar' }).click();
    ok((await cartao.innerText()).includes('R$ 65,90'), `[${largura}] lista volta a R$ 65,90 depois de apagar o lançamento`);

    // Formulário: abre, valida e não rola de lado.
    await page.getByRole('button', { name: 'Nova campanha' }).click();
    const f = page.getByRole('dialog');
    await f.getByRole('button', { name: 'Criar campanha' }).click();
    ok((await f.getByRole('alert').innerText()).includes('nome'), `[${largura}] formulário vazio pede o nome`);
    ok(await semRolagem(page), `[${largura}] T5 formulário sem rolagem lateral`);
    await page.screenshot({ path: `${SHOTS}/form-${largura}.png` });
    ok(erros.length === 0, `[${largura}] sem erro de JavaScript na página ${erros.join(' | ')}`);
    await ctx.close();
  }
  await browser.close();
  console.log(falhas.length ? `\n${falhas.length} FALHA(S)` : '\nTELA OK');
  process.exit(falhas.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
