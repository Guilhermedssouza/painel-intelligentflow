// Confere no Chromium (390 e 1366 px) as telas do item 4a: cadastro por licença, faixa de carência, "Assinatura vencida" e
// a administração de licenças. Critérios T1–T5 (docs/03-FASES.md). Supabase simulado por interceptação; o worker é o de
// verdade (rotas), com banco em memória. Não roda no `pnpm test`.
//
// Em três terminais, a partir da raiz:
//   (cd apps/worker && npx tsx test/telaLicencas.servidor.ts)
//   (cd apps/web && VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_teste \
//      VITE_WORKER_URL=http://127.0.0.1:8798 npx vite --port 5198 --host 127.0.0.1)
//   node scripts/conferir-telas-licencas.cjs
// Reinicie o worker de teste antes de rodar de novo (as licenças geradas ficam na memória dele).
const { chromium } = require('playwright');
const WORKER = 'http://127.0.0.1:8798';
const WEB = 'http://127.0.0.1:5198';
const USUARIOS = {
  a: { user: '0a000000-0000-4000-a000-000000000001', conta: 'aaaaaaaa-0000-4000-a000-000000000001', jwt: 'jwt-da-a', plano: 'owner', nome: 'Dono' },
  b: { user: '0b000000-0000-4000-a000-000000000002', conta: 'bbbbbbbb-0000-4000-a000-000000000002', jwt: 'jwt-da-b', plano: 'basico', nome: 'Básico' },
};
const SHOTS = process.env.SHOTS || require('node:os').tmpdir();
const falhas = [];
const ok = (cond, msg) => { console.log((cond ? 'ok   ' : 'FALHA') + ' ' + msg); if (!cond) falhas.push(msg); };
const definirVencimento = (venc) => fetch(`${WORKER}/__teste/vencimento`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ venc }) });

let contador = 0;
async function abrir(browser, largura, quem) {
  const ctx = await browser.newContext({ viewport: { width: largura, height: 900 }, deviceScaleFactor: 1, timezoneId: 'America/Sao_Paulo' });
  const u = quem ? USUARIOS[quem] : null;
  if (u) {
    await ctx.addInitScript(([user, jwt, email]) => {
      const agora = Math.floor(Date.now() / 1000);
      localStorage.setItem('sb-fake-auth-token', JSON.stringify({ access_token: jwt, refresh_token: 'r', token_type: 'bearer', expires_in: 36000, expires_at: agora + 36000, user: { id: user, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } }));
    }, [u.user, u.jwt, `${quem}@exemplo.invalid`]);
  }
  const ip = `10.9.${Math.floor(++contador / 250)}.${contador % 250}`;
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date('2026-11-16T18:00:00Z'));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await page.route('https://fake.supabase.co/**', async (route) => {
    const url = route.request().url();
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    let corpo = [];
    const eu = u ?? USUARIOS.b;
    if (url.includes('/rest/v1/account_members')) corpo = { role: 'owner', accounts: { id: eu.conta, name: 'Conta de teste', plan_id: eu.plano, whatsapp_instance: 'if-x', created_at: '2026-01-01T00:00:00Z', plans: { name: eu.nome, features: [], max_groups: null, max_marketplaces: null } } };
    else if (url.includes('/rest/v1/profiles')) corpo = { display_name: 'Teste' };
    else if (url.includes('/rest/v1/platform_admins')) corpo = quem === 'a' ? { user_id: u.user } : null;
    else if (url.includes('/auth/v1/token')) corpo = { access_token: USUARIOS.b.jwt, refresh_token: 'r', token_type: 'bearer', expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000, user: { id: USUARIOS.b.user, email: 'b@exemplo.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } };
    else if (url.includes('/auth/v1/user')) corpo = { id: eu.user, email: `${quem}@exemplo.invalid`, aud: 'authenticated' };
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  });
  await page.route(`${WORKER}/**`, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    // IP próprio por navegador (o limite de tentativas é por IP; sem isso todos dividiriam o mesmo balde).
    const r = await route.fetch({ headers: { ...route.request().headers(), 'x-real-ip': ip } });
    return route.fulfill({ response: r, headers: { ...r.headers(), ...cors } });
  });
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  return { ctx, page, erros };
}
const semRolagem = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/** Gera uma licença pela tela de administração e devolve o texto dela. */
async function gerarPelaTela(page, rotulo, dias = '30') {
  await page.locator('#lic-rotulo').fill(rotulo);
  await page.locator('#lic-dias').fill(dias);
  await page.getByRole('button', { name: 'Gerar licença' }).click();
  const caixa = page.getByText(`Licença de ${rotulo} gerada`);
  await caixa.waitFor({ timeout: 10000 });
  const licenca = (await page.locator('p.font-mono').first().innerText()).trim();
  return licenca;
}

(async () => {
  const browser = await chromium.launch();
  for (const largura of [390, 1366]) {
    // ---------- T4: administração de licenças ----------
    const adm = await abrir(browser, largura, 'a');
    await adm.page.goto(`${WEB}/admin`);
    await adm.page.getByText('Licenças de acesso').waitFor({ timeout: 15000 });
    const l1 = await gerarPelaTela(adm.page, `Maria ${largura}`);
    ok(/^IF(-[A-HJKMNP-Z2-9]{5}){4}$/.test(l1), `[${largura}] T4 licença gerada no formato`);
    ok(await adm.page.getByText('ela não aparece de novo').isVisible(), `[${largura}] T4 aviso de que a licença aparece uma vez`);
    ok(await semRolagem(adm.page), `[${largura}] T5 admin sem rolagem lateral (com a licença na tela)`);
    await adm.page.screenshot({ path: `${SHOTS}/admin-gerada-${largura}.png`, fullPage: true });
    await adm.page.getByRole('button', { name: 'Já copiei, fechar' }).click();
    ok(!(await adm.page.locator('body').innerText()).includes(l1), `[${largura}] T4 depois de fechar, a licença não está mais em lugar nenhum da tela (nem na lista)`);
    const l2 = await gerarPelaTela(adm.page, `Para revogar ${largura}`, '10');
    await adm.page.getByRole('button', { name: 'Já copiei, fechar' }).click();
    const linha = adm.page.locator('tr', { hasText: `Para revogar ${largura}` });
    await linha.getByRole('button', { name: 'Revogar' }).click();
    await adm.page.getByRole('dialog').getByRole('button', { name: 'Revogar' }).click();
    await adm.page.locator('tr', { hasText: `Para revogar ${largura}` }).getByText('Revogada').waitFor({ timeout: 10000 });
    ok(true, `[${largura}] T4 revogar muda a situação para Revogada`);
    ok(await semRolagem(adm.page), `[${largura}] T5 admin sem rolagem lateral (com a lista)`);

    // ---------- T3: cadastro por licença ----------
    const cad = await abrir(browser, largura, null);
    await cad.page.goto(`${WEB}/cadastro`);
    await cad.page.getByLabel('Licença').fill('IF-AAAAA-AAAAA-AAAAA-AAAAA');
    await cad.page.getByLabel('Seu nome').fill('Ana');
    await cad.page.getByLabel('Email').fill(`ana${largura}@exemplo.invalid`);
    await cad.page.getByLabel('Senha (mínimo 10 caracteres)').fill('senha-bem-longa-123');
    await cad.page.getByLabel('Confirmar senha').fill('senha-bem-longa-123');
    await cad.page.getByRole('button', { name: 'Criar conta' }).click();
    ok(/marque que leu e aceita/.test(await cad.page.locator('[role=alert]').innerText()), `[${largura}] T3 sem aceite dos termos nada é enviado`);
    await cad.page.getByLabel(/Li e aceito/).check();
    await cad.page.getByRole('button', { name: 'Criar conta' }).click();
    await cad.page.getByText('Licença inválida ou indisponível').waitFor({ timeout: 10000 });
    ok(true, `[${largura}] T3 licença que não vale: mensagem genérica`);
    ok(await semRolagem(cad.page), `[${largura}] T5 cadastro sem rolagem lateral`);
    await cad.page.screenshot({ path: `${SHOTS}/cadastro-${largura}.png`, fullPage: true });
    await cad.page.getByLabel('Licença').fill(l1.toLowerCase());
    await cad.page.getByRole('button', { name: 'Criar conta' }).click();
    await cad.page.waitForURL(`${WEB}/`, { timeout: 15000 });
    const emails = await (await fetch(`${WORKER}/__teste/usuarios`)).json();
    ok(emails.includes(`ana${largura}@exemplo.invalid`), `[${largura}] T3 o worker criou o usuário e o painel entrou`);

    // a licença usada aparece como Usada, com quem usou, na administração
    await adm.page.reload();
    await adm.page.locator('tr', { hasText: `Maria ${largura}` }).getByText('Usada').waitFor({ timeout: 10000 });
    ok((await adm.page.locator('tr', { hasText: `Maria ${largura}` }).innerText()).includes(`ana${largura}@exemplo.invalid`), `[${largura}] T4 a lista mostra quem usou`);

    // ---------- T1: faixa de carência ----------
    await definirVencimento('2026-11-13'); // venceu há 3 dias → faltam 4
    const car = await abrir(browser, largura, 'b');
    await car.page.goto(`${WEB}/`);
    await car.page.getByText('Sua assinatura venceu em 13/11/2026.').waitFor({ timeout: 15000 });
    ok((await car.page.getByRole('status').first().innerText()).includes('Faltam 4 dias'), `[${largura}] T1 faixa com "Faltam 4 dias"`);
    ok(await semRolagem(car.page), `[${largura}] T5 faixa sem rolagem lateral`);
    await car.page.getByRole('button', { name: 'Colar licença' }).click();
    await car.page.screenshot({ path: `${SHOTS}/faixa-${largura}.png` });
    const l3 = await gerarPelaTela(adm.page, `Renovação ${largura}`, '30');
    await car.page.getByLabel('Licença').fill(l3);
    await car.page.getByRole('button', { name: 'Usar licença' }).click();
    await car.page.getByText(/Licença aplicada\. Seu plano/).waitFor({ timeout: 10000 });
    ok(!(await car.page.getByText('Sua assinatura venceu em').isVisible()), `[${largura}] T1 renovou: a faixa de carência some`);
    console.log('     texto real:', (await car.page.getByText(/Licença aplicada\. Seu plano/).innerText()).trim());
    ok((await car.page.getByText(/Licença aplicada\. Seu plano/).innerText()).includes('vai até 16/12/2026'), `[${largura}] T1 a confirmação continua na tela e diz até quando vai (carência: soma a partir de hoje, 16/11 + 30 dias = 16/12)`);

    // ---------- T2: assinatura vencida ----------
    await definirVencimento('2026-11-01'); // venceu há 15 dias → bloqueada
    const blo = await abrir(browser, largura, 'b');
    await blo.page.goto(`${WEB}/`);
    await blo.page.getByRole('heading', { name: 'Assinatura vencida' }).waitFor({ timeout: 15000 });
    const txt = await blo.page.locator('body').innerText();
    ok(txt.includes('(24) 99951-2371'), `[${largura}] T2 mostra o WhatsApp (24) 99951-2371`);
    ok(txt.includes('Seus dados continuam guardados'), `[${largura}] T2 diz que os dados estão guardados`);
    ok(await blo.page.getByRole('button', { name: 'Sair' }).isVisible(), `[${largura}] T2 tem Sair`);
    ok(await semRolagem(blo.page), `[${largura}] T5 assinatura vencida sem rolagem lateral`);
    await blo.page.screenshot({ path: `${SHOTS}/vencida-${largura}.png` });
    await blo.page.getByLabel('Tem uma licença nova? Cole aqui').fill('IF-AAAAA-AAAAA-AAAAA-AAAAA');
    await blo.page.getByRole('button', { name: 'Usar licença' }).click();
    await blo.page.getByText('Licença inválida ou indisponível').waitFor({ timeout: 10000 });
    ok(true, `[${largura}] T2 licença inválida: mensagem genérica`);
    const l4 = await gerarPelaTela(adm.page, `Desbloqueio ${largura}`, '30');
    await blo.page.getByLabel('Tem uma licença nova? Cole aqui').fill(l4);
    await blo.page.getByRole('button', { name: 'Usar licença' }).click();
    await blo.page.getByRole('heading', { name: 'Assinatura vencida' }).waitFor({ state: 'detached', timeout: 10000 });
    ok(true, `[${largura}] T2 licença válida desbloqueia o painel sem recarregar a página`);
    ok(await blo.page.getByText(/Licença aplicada\. Seu plano/).isVisible(), `[${largura}] T2 depois de desbloquear, a confirmação aparece no painel`);

    const todosErros = [...adm.erros, ...cad.erros, ...car.erros, ...blo.erros];
    ok(todosErros.length === 0, `[${largura}] sem erro de JavaScript na página${todosErros.length ? ': ' + todosErros.join(' | ') : ''}`);
    await definirVencimento('2026-12-01');
    for (const c of [adm.ctx, cad.ctx, car.ctx, blo.ctx]) await c.close();
  }
  await browser.close();
  console.log(falhas.length ? `\n${falhas.length} FALHA(S)` : '\nTELAS OK');
  process.exit(falhas.length ? 1 : 0);
})();
