// SPIKE SÓ DE LEITURA — Meta Ads (passo 1 do plano, doc META-PASSO-A-PASSO-APP-E-TOKEN.md).
//
// Pergunta que ele responde: um app Meta em modo Desenvolvimento, com token de usuário de sistema e só `ads_read`,
// consegue ler o gasto por campanha da SUA conta de anúncio? Se sim, o adaptador pode ser escrito. Se der erro de
// permissão, o caminho muda. NADA aqui é produção e nada aqui escreve em campanha.
//
// Uso (na VPS, em /opt/intelligentflow):
//   META_TOKEN='...' node scripts/meta-insights-spike.mjs act_123456789
//
// O token vem SÓ da variável de ambiente (nunca como argumento, para não ir ao histórico do shell com o valor).
// O script NUNCA imprime o token. Ele imprime o código e a mensagem de erro da Meta, que não têm segredo.
//
// A versão da Graph API NÃO foi confirmada por mim: vem de META_GRAPH_VERSION (padrão abaixo). Se a Meta responder
// que a versão não existe, troque pela mais recente que aparece em developers.facebook.com/docs/graph-api/changelog.

const VERSAO = process.env.META_GRAPH_VERSION ?? 'v23.0';
const token = process.env.META_TOKEN;
const conta = process.argv[2];

if (!token) {
  console.error('Falta a variável META_TOKEN. Rode: META_TOKEN=\'...\' node scripts/meta-insights-spike.mjs act_123456789');
  process.exit(2);
}
if (!conta || !/^act_\d+$/.test(conta)) {
  console.error('Passe o ID da conta de anúncio no formato act_123456789.');
  process.exit(2);
}

async function chamar(caminho, parametros) {
  const url = new URL(`https://graph.facebook.com/${VERSAO}/${caminho}`);
  for (const [k, v] of Object.entries(parametros)) url.searchParams.set(k, v);
  // O token vai no cabeçalho, não na URL: a URL pode aparecer em log de proxy.
  const r = await fetch(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
  let json = null;
  try {
    json = await r.json();
  } catch {
    // resposta sem JSON
  }
  return { status: r.status, json, limite: r.headers.get('x-business-use-case-usage') ?? r.headers.get('x-ad-account-usage') };
}

function mostrarErro(etapa, r) {
  const e = r.json?.error;
  console.log(`  ✗ ${etapa}: HTTP ${r.status}`);
  if (e) console.log(`    código ${e.code}${e.error_subcode ? `/${e.error_subcode}` : ''} · tipo ${e.type} · ${e.message}`);
  else console.log('    resposta sem o formato de erro da Meta.');
}

console.log(`Meta Graph ${VERSAO} · conta ${conta}\n`);

// 1) O token é aceito e de quem é? (não imprime o token, só o nome do app/usuário que a Meta devolve)
const eu = await chamar('me', { fields: 'id,name' });
if (eu.status !== 200) {
  mostrarErro('token', eu);
  process.exit(1);
}
console.log(`  ✓ token aceito (identidade: ${eu.json?.name ?? '?'})`);

// 2) A conta de anúncio é visível para esse token?
const info = await chamar(conta, { fields: 'name,account_status,currency,timezone_name' });
if (info.status !== 200) {
  mostrarErro('conta de anúncio', info);
  process.exit(1);
}
console.log(`  ✓ conta visível: ${info.json?.name ?? '?'} · status ${info.json?.account_status} · ${info.json?.currency} · ${info.json?.timezone_name}`);

// 3) Gasto por campanha nos últimos 7 dias (a leitura que o produto precisa).
const ins = await chamar(`${conta}/insights`, {
  level: 'campaign',
  date_preset: 'last_7d',
  fields: 'campaign_id,campaign_name,spend,impressions,clicks',
  limit: '50',
});
if (ins.status !== 200) {
  mostrarErro('insights', ins);
  process.exit(1);
}
const linhas = Array.isArray(ins.json?.data) ? ins.json.data : [];
console.log(`  ✓ insights lidos: ${linhas.length} campanha(s) com dado nos últimos 7 dias`);
for (const l of linhas.slice(0, 10)) {
  console.log(`    - ${String(l.campaign_name ?? '?').slice(0, 40)} · gasto ${l.spend} · cliques ${l.clicks} · impressões ${l.impressions}`);
}
if (ins.limite) console.log(`  · uso do limite de chamadas (cabeçalho da Meta): ${ins.limite}`);
console.log('\nResultado: a leitura funciona com esse app e esse token. Pode escrever o adaptador (marcado experimental).');
