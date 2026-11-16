// Confere no Chromium (390 e 1366 px) as telas do item 4c: faixa e aviso do bônus no painel do cliente, e no /admin os
// alertas, a busca, a ficha com histórico e o botão Reembolsar. Supabase simulado por interceptação; o worker é o de verdade
// (rotas), com banco em memória. Não roda no `pnpm test`.
//
// Em três terminais, a partir da raiz:
//   (cd apps/worker && npx tsx test/telaItem4c.servidor.ts)
//   (cd apps/web && VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_teste \
//      VITE_WORKER_URL=http://127.0.0.1:8799 npx vite --port 5199 --host 127.0.0.1)
//   SHOTS=/pasta/das/imagens node scripts/conferir-telas-4c.cjs
// Reinicie o worker de teste antes de rodar de novo (as licenças geradas ficam na memória dele).
const { chromium } = require('playwright');
const WORKER = 'http://127.0.0.1:8799';
const WEB = 'http://127.0.0.1:5199';
const USUARIOS = {
  a: { user: '0a000000-0000-4000-a000-000000000001', conta: 'aaaaaaaa-0000-4000-a000-000000000001', jwt: 'jwt-da-a', plano: 'owner', nome: 'Dono', features: [] },
  b: { user: '0b000000-0000-4000-a000-000000000002', conta: 'bbbbbbbb-0000-4000-a000-000000000002', jwt: 'jwt-da-b', plano: 'premium', nome: 'Premium', features: ['transmissao', 'monitoramento', 'links', 'paginas_ponte', 'campanhas'] },
};
const SHOTS = process.env.SHOTS || require('node:os').tmpdir();
const falhas = [];
const ok = (cond, msg) => { console.log((cond ? 'ok   ' : 'FALHA') + ' ' + msg); if (!cond) falhas.push(msg); };
const definirBonus = (ate) => fetch(`${WORKER}/__teste/bonus`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ate }) });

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
  const ip = `10.8.${Math.floor(++contador / 250)}.${contador % 250}`;
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date('2026-11-16T18:00:00Z'));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await page.route('https://fake.supabase.co/**', async (route) => {
    const url = route.request().url();
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    let corpo = [];
    const eu = u ?? USUARIOS.b;
    if (url.includes('/rest/v1/account_members')) corpo = { role: 'owner', accounts: { id: eu.conta, name: 'Conta de teste', plan_id: eu.plano, whatsapp_instance: 'if-x', created_at: '2026-01-01T00:00:00Z', plans: { name: eu.nome, features: eu.features, max_groups: null, max_marketplaces: null } } };
    else if (url.includes('/rest/v1/plans')) corpo = { name: 'Básico', features: [], max_groups: 3, max_marketplaces: 3 };
    else if (url.includes('/rest/v1/profiles')) corpo = { display_name: 'Teste' };
    else if (url.includes('/rest/v1/platform_admins')) corpo = quem === 'a' ? { user_id: u.user } : null;
    else if (url.includes('/auth/v1/token')) corpo = { access_token: USUARIOS.b.jwt, refresh_token: 'r', token_type: 'bearer', expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000, user: { id: USUARIOS.b.user, email: 'b@exemplo.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } };
    else if (url.includes('/auth/v1/user')) corpo = { id: eu.user, email: `${quem}@exemplo.invalid`, aud: 'authenticated' };
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  });
  await page.route(`${WORKER}/**`, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const r = await route.fetch({ headers: { ...route.request().headers(), 'x-real-ip': ip } });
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
    // ---------- I: faixa e aviso reforçado no painel do cliente ----------
    await definirBonus('2026-11-21'); // faltam 5 dias
    const cli = await abrir(browser, largura, 'b');
    await cli.page.goto(`${WEB}/`);
    await cli.page.getByText('Premium promocional até 21/11. Depois volta para o Básico.').waitFor({ timeout: 15000 });
    ok(true, `[${largura}] I2 faixa fixa com a data e o plano para onde volta`);
    ok(await cli.page.getByText('Faltam 5 dias para o Premium promocional acabar.').isVisible(), `[${largura}] I3 aviso reforçado nos últimos 7 dias`);
    ok(await cli.page.getByText('Links inteligentes (recurso do plano Premium)').isVisible(), `[${largura}] I3 lista do que perde (calculada dos planos)`);
    ok(await cli.page.getByText('Grupos de disparo: de ilimitado para 3 grupos').isVisible(), `[${largura}] I3 a lista traz também os limites`);
    ok(await semRolagem(cli.page), `[${largura}] I sem rolagem lateral com a faixa e o aviso`);
    await cli.page.screenshot({ path: `${SHOTS}/4c-${largura}-cliente-bonus-fim.png` });
    await definirBonus('2026-12-16'); // faltam 30 dias: só a faixa
    await cli.page.reload();
    await cli.page.getByText('Premium promocional até 16/12. Depois volta para o Básico.').waitFor({ timeout: 15000 });
    ok(!(await cli.page.getByText('promocional acabar').count()), `[${largura}] I3 com 30 dias para o fim o aviso reforçado NÃO aparece`);
    await cli.page.screenshot({ path: `${SHOTS}/4c-${largura}-cliente-bonus-faixa.png` });
    ok(cli.erros.length === 0, `[${largura}] sem erro de JavaScript (cliente)${cli.erros.length ? ': ' + cli.erros[0] : ''}`);
    await cli.ctx.close();
    await definirBonus('2026-11-21');

    // ---------- K e J: administração ----------
    const adm = await abrir(browser, largura, 'a');
    await adm.page.goto(`${WEB}/admin`);
    await adm.page.getByText('Alertas').first().waitFor({ timeout: 15000 }).catch(() => undefined);
    await adm.page.getByText(/Contas \(/).waitFor({ timeout: 15000 });
    const alertas = adm.page.getByLabel('Alertas');
    ok((await alertas.innerText()).includes('Vencendo em 7 dias'), `[${largura}] K5 alertas no topo`);
    ok((await alertas.innerText()).includes('Bônus vencido que não voltou'), `[${largura}] K5 alerta de bônus vencido que não voltou`);
    ok(await adm.page.getByText('Bônus Premium até 21/11/2026').count() > 0 || (await adm.page.getByText(/Bônus Premium até 21\/11/).count()) > 0, `[${largura}] H a lista mostra o bônus da conta B e o plano pago`);
    ok(await adm.page.getByText('3 posts').count() === 0 && (await adm.page.getByText(/1 posts em 30 dias/).count()) > 0, `[${largura}] K4 uso por conta (grupos, posts, WhatsApp)`);
    ok(await semRolagem(adm.page), `[${largura}] K sem rolagem lateral no /admin`);
    await adm.page.screenshot({ path: `${SHOTS}/4c-${largura}-admin-lista.png`, fullPage: true });

    // busca por WhatsApp formatado
    await adm.page.getByLabel('Buscar cliente').fill('(24) 99951-2371');
    await adm.page.getByText(/Contas \(1 de/).waitFor({ timeout: 10000 });
    ok(await adm.page.getByText('Loja da Maria').count() > 0, `[${largura}] K2 busca por WhatsApp acha a Maria`);
    // filtro
    await adm.page.getByLabel('Buscar cliente').fill('');
    await adm.page.getByLabel('Filtrar por situação').selectOption('bloqueadas');
    await adm.page.getByText('Carlos Bloqueado').waitFor({ timeout: 10000 });
    await adm.page.getByText(/Contas \(1 de/).waitFor({ timeout: 10000 });
    ok((await adm.page.getByText('Loja da Maria').count()) === 0 && (await adm.page.getByText('Carlos Bloqueado').count()) > 0, `[${largura}] K2 filtro "bloqueadas" mostra só a bloqueada`);
    await adm.page.getByRole('button', { name: 'Limpar' }).click();
    await adm.page.getByText(/Contas \(\d+\)/).waitFor({ timeout: 10000 });

    // ficha + histórico
    await adm.page.getByRole('row', { name: /Loja da Maria/ }).getByRole('button', { name: 'Ficha' }).click();
    await adm.page.locator('#ficha-nome').waitFor();
    await adm.page.waitForFunction(() => document.querySelector('#ficha-nome')?.value === 'Maria Souza');
    ok(await adm.page.getByText('Licença usada no cadastro').count() > 0, `[${largura}] K6 histórico da conta (licença usada)`);
    await adm.page.locator('#ficha-origem').fill('Anúncio no Instagram');
    await adm.page.getByRole('button', { name: 'Salvar ficha' }).click();
    await adm.page.getByText('Ficha salva.').waitFor({ timeout: 10000 });
    await adm.page.screenshot({ path: `${SHOTS}/4c-${largura}-admin-ficha.png` });
    ok(await semRolagem(adm.page), `[${largura}] K sem rolagem lateral com a ficha aberta`);
    await adm.page.getByRole('button', { name: 'Fechar' }).first().click();

    // J: gerar licença com bônus e venda antiga, usar no cadastro, reembolsar
    await adm.page.locator('#lic-rotulo').fill(`Promo ${largura}`);
    await adm.page.locator('#lic-dias').fill('90');
    await adm.page.locator('#lic-bonus-plano').selectOption('premium');
    await adm.page.locator('#lic-bonus-dias').fill('30');
    await adm.page.locator('#lic-venda').fill('2026-11-06'); // 10 dias atrás: fora do prazo de 7
    await adm.page.getByRole('button', { name: 'Gerar licença' }).click();
    await adm.page.getByText(`Licença de Promo ${largura} gerada`).waitFor({ timeout: 10000 });
    ok(await adm.page.getByText(/com Premium grátis nos primeiros 30 dias/).count() > 0, `[${largura}] H a tela mostra o bônus da licença gerada`);
    const licenca = (await adm.page.locator('p.font-mono').first().innerText()).trim();
    // I1: o cliente cola a chave com bônus no /cadastro e lê, com a data, que o Premium é temporário
    const cad = await abrir(browser, largura, null);
    await cad.page.goto(`${WEB}/cadastro`);
    await cad.page.getByLabel('Licença').fill(licenca);
    await cad.page.getByLabel('Seu nome').fill('Ana');
    await cad.page.getByLabel('Email').fill(`promo${largura}@exemplo.invalid`);
    await cad.page.getByLabel('Senha (mínimo 10 caracteres)').fill('senha-bem-longa-123');
    await cad.page.getByLabel('Confirmar senha').fill('senha-bem-longa-123');
    await cad.page.getByLabel(/Li e aceito/).check();
    await cad.page.getByRole('button', { name: 'Criar conta' }).click();
    const confirmacao = cad.page.getByText(/Plano Básico ativado, com Premium grátis até 16\/12\. Depois dessa data a conta volta para o Básico\./);
    await confirmacao.waitFor({ timeout: 15000 });
    ok(true, `[${largura}] I1 cadastro com chave de bônus: confirmação com a data real (16/11 + 30 dias = 16/12)`);
    ok(await semRolagem(cad.page), `[${largura}] I1 sem rolagem lateral com a confirmação`);
    await cad.page.screenshot({ path: `${SHOTS}/4c-${largura}-cadastro-bonus.png` });
    ok(cad.erros.length === 0, `[${largura}] sem erro de JavaScript (cadastro)${cad.erros.length ? ': ' + cad.erros[0] : ''}`);
    await cad.ctx.close();

    const linha = adm.page.getByRole('row', { name: new RegExp(`Promo ${largura}`) });
    ok((await linha.innerText()).includes('Reembolso até 13/11/2026'), `[${largura}] G a lista mostra a venda e até quando vale o reembolso (06/11 + 7 = 13/11)`);
    await linha.getByRole('button', { name: 'Reembolsar' }).click();
    const aviso = adm.page.getByRole('alert').filter({ hasText: 'digite REEMBOLSAR' });
    await aviso.waitFor({ timeout: 5000 });
    ok(true, `[${largura}] J4 fora do prazo: aviso com a palavra a digitar`);
    await adm.page.locator('#reemb-motivo').fill('Cliente pediu');
    await adm.page.locator('#reemb-valor').fill('R$ 49,90');
    const botao = adm.page.getByRole('button', { name: 'Reembolsar', exact: true }).last();
    ok(await botao.isDisabled(), `[${largura}] J4 sem digitar a palavra o botão fica desligado`);
    await adm.page.screenshot({ path: `${SHOTS}/4c-${largura}-admin-reembolso.png` });
    await adm.page.locator('#reemb-palavra').fill('reembolsar');
    ok(await botao.isEnabled(), `[${largura}] J4 com a palavra o botão liga`);
    await botao.click();
    await adm.page.getByText('Reembolso registrado e a conta foi bloqueada (motivo: reembolso).').waitFor({ timeout: 10000 }); // a licença já tinha sido usada no cadastro
    ok(await linha.getByText('Reembolsada').count() > 0, `[${largura}] J a licença aparece como Reembolsada`);
    ok(adm.erros.length === 0, `[${largura}] sem erro de JavaScript (admin)${adm.erros.length ? ': ' + adm.erros[0] : ''}`);
    await adm.ctx.close();
  }
  await browser.close();
  console.log(falhas.length ? `\n${falhas.length} FALHA(S)` : '\nTELAS OK');
  process.exit(falhas.length ? 1 : 0);
})();
