// Monta o HTML do card E o corpo da requisicao do browserless.
//
// Por que o body sai daqui: o campo "Using Fields Below" do n8n converte
// tudo em texto (o browserless devolve 400 dizendo que options/viewport
// "must be object"), e o "Using JSON" quebra o validador do n8n quando a
// gente escreve JSON a mao dentro da expressao. Montando aqui com
// JSON.stringify, o campo do HTTP vira uma expressao simples e o valor
// resolvido e JSON garantidamente valido.
//
// ── CORRECAO DE 2026-09-11 — card simplificado (Guilherme decidiu, apos ver
// exemplos reais de concorrentes e os bugs do rembg de hoje: fragmento
// flutuante, produto nao saindo direito em foto com mais de um item, texto
// fantasma de marca dagua vazando) ─────────────────────────────────────────
// Tirado do pipeline: rembg (recorte) e o fundo gerado por categoria. A
// imagem do card agora e a FOTO ORIGINAL DO ANUNCIO, inteira, sem recorte
// (object-fit: cover) — bate com o que o PADRAO-MARCA.md ja travava desde o
// inicio (Secao 5), que tinha ficado divergente da Decisao 5 (recorte +
// fundo gerado). Fica so: foto + selo de desconto + bloco de preco + nosso
// watermark. Todo o resto que tinha na imagem (cabecalho marca/modelo/tipo,
// pastilhas de specs, faixa "Oferta Imperdivel", cupom, barra de confianca,
// nota/avaliacoes) continua existindo SO na legenda de texto (que ja mostra
// tudo isso) — nao sumiu do post, so saiu da imagem.
//
// ── CORRECAO DE 2026-09-11 — bug do item trocado (imagem de um produto
// colada com o texto de outro) ──────────────────────────────────────────
// Achado real, nao suposicao: este node pareava os dados de texto (buscados
// por nome do node, "origem") com o item de imagem que chega ("$input")
// pela POSICAO na lista (origem[i] com $input.all()[i]). Se qualquer coisa
// no caminho de imagem (download, rembg — agora removido, resize) atrasar,
// falhar ou reordenar um item, os indices desalinham e a imagem de um
// produto cola com o texto de outro — foi exatamente o que apareceu no post
// do relogio Huawei/Amazon com legenda de monitor Mercado Livre.
// Fix: parear pelos "id_produto" dos dois lados, que e o identificador real
// do produto, nao a posicao. Se por algum motivo o item que chega aqui nao
// tiver id_produto reconhecivel (nao devia acontecer — nenhum node depois de
// "Montar Mensagem" deveria descartar campos de json), cai pro pareamento
// antigo por posicao, mas AVISA no log — nao finge que esta tudo bem.

const TEMPLATE = "<!DOCTYPE html>\n<html lang=\"pt-BR\">\n<head>\n<meta charset=\"utf-8\">\n<style>\n  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800;900&display=swap');\n\n  * { margin: 0; padding: 0; box-sizing: border-box; }\n  html, body { width: 1080px; height: 1350px; overflow: hidden; }\n\n  body {\n    font-family: 'Inter', -apple-system, 'Segoe UI', Roboto, sans-serif;\n    position: relative;\n    background: #05070C;\n  }\n\n  body[data-cat=\"tech\"]        { --neon:#2BB3FF; --preco:#FFD028; }\n  body[data-cat=\"esporte\"]     { --neon:#12E895; --preco:#FFE14D; }\n  body[data-cat=\"cozinha\"]     { --neon:#FF9A3D; --preco:#FFD84D; }\n  body[data-cat=\"casa\"]        { --neon:#F0B44F; --preco:#FFE08A; }\n  body[data-cat=\"beleza\"]      { --neon:#FF6BB5; --preco:#FFE3F3; }\n  body[data-cat=\"ferramentas\"] { --neon:#FFBF1A; --preco:#FFE45C; }\n  body[data-cat=\"infantil\"]    { --neon:#54E877; --preco:#FFE873; }\n  body[data-cat=\"moda\"]        { --neon:#B79BFF; --preco:#FFE6A8; }\n  body[data-cat=\"padrao\"]      { --neon:#FF6A55; --preco:#FFD65C; }\n\n  /* FOTO — caixa fixa de 950px (nao o quadro inteiro), pra nao forcar\n     fotos largas (TV, eletronico) a cortar demais num canvas alto e fino */\n  .foto-fundo {\n    position: absolute; top: 0; left: 0;\n    width: 1080px; height: 950px;\n    object-fit: cover;\n    object-position: center;\n  }\n\n  /* Transicao suave entre a foto e a faixa de baixo */\n  .transicao {\n    position: absolute; top: 800px; left: 0;\n    width: 1080px; height: 150px;\n    background: linear-gradient(180deg, transparent 0%, #05070C 100%);\n  }\n\n  /* Faixa inferior solida — garante legibilidade do preco/marca\n     independente do que tiver na foto */\n  .faixa-inferior {\n    position: absolute; top: 950px; left: 0;\n    width: 1080px; height: 400px;\n    background: #05070C;\n  }\n\n  .selo {\n    position: absolute; top: 40px; right: 40px;\n    width: 292px; height: 292px;\n    display: flex; flex-direction: column;\n    align-items: center; justify-content: center;\n    transform: rotate(-8deg);\n    background: radial-gradient(circle at 38% 32%, #FF8A4D 0%, #FF3D1F 54%, #C01A00 100%);\n    clip-path: polygon(\n      50% 0%, 59% 12%, 72% 6%, 75% 20%, 89% 19%, 86% 33%, 99% 38%,\n      90% 50%, 99% 62%, 86% 67%, 89% 81%, 75% 80%, 72% 94%, 59% 88%,\n      50% 100%, 41% 88%, 28% 94%, 25% 80%, 11% 81%, 14% 67%, 1% 62%,\n      10% 50%, 1% 38%, 14% 33%, 11% 19%, 25% 20%, 28% 6%, 41% 12%);\n    filter: drop-shadow(0 14px 40px rgba(255, 61, 31, 0.62));\n  }\n  .selo .num {\n    font-size: 100px; font-weight: 900; line-height: 0.85;\n    color: var(--preco); letter-spacing: -5px;\n    text-shadow: 0 4px 0 rgba(0,0,0,0.26);\n  }\n  .selo .off {\n    font-size: 38px; font-weight: 900; letter-spacing: 5px;\n    color: #FFFFFF; margin-top: 4px; text-shadow: 0 3px 0 rgba(0,0,0,0.26);\n  }\n\n  .preco-bloco {\n    position: absolute;\n    left: 50%; bottom: 150px;\n    transform: translateX(-50%);\n    width: 760px; height: 150px;\n    background: linear-gradient(180deg, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.74) 100%);\n    border: 3px solid var(--neon);\n    border-radius: 22px;\n    display: flex; align-items: center; justify-content: center; gap: 22px;\n    box-shadow: 0 0 60px color-mix(in srgb, var(--neon) 42%, transparent);\n  }\n  .preco-bloco .por-rotulo { font-size: 32px; font-weight: 900; color: #FFFFFF; line-height: 1; }\n  .preco-bloco .valores { display: flex; flex-direction: column; align-items: center; }\n  .preco-bloco .de {\n    font-size: 28px; font-weight: 800;\n    color: rgba(255,255,255,0.60);\n    text-decoration: line-through;\n    text-decoration-color: #FF4B3A;\n    text-decoration-thickness: 4px;\n  }\n  .preco-bloco .por {\n    font-size: 84px; font-weight: 900; line-height: 0.94;\n    color: var(--preco); letter-spacing: -3px;\n    text-shadow: 0 4px 26px color-mix(in srgb, var(--preco) 52%, transparent);\n  }\n  .preco-bloco .por .cifrao { font-size: 42px; vertical-align: 20px; margin-right: 4px; }\n\n  .watermark {\n    position: absolute;\n    left: 50%; bottom: 40px;\n    transform: translateX(-50%);\n    font-size: 28px; font-weight: 900; letter-spacing: 1px;\n    color: rgba(255,255,255,0.94);\n    background: rgba(255,255,255,0.08);\n    padding: 10px 28px;\n    border-radius: 999px;\n    white-space: nowrap;\n  }\n</style>\n</head>\n<body data-cat=\"{{CATEGORIA}}\">\n  <img class=\"foto-fundo\" src=\"{{IMAGEM_PRODUTO}}\" alt=\"\">\n  <div class=\"transicao\"></div>\n  <div class=\"faixa-inferior\"></div>\n\n  <div class=\"selo\">\n    <div class=\"num\">{{DESCONTO}}%</div>\n    <div class=\"off\">OFF</div>\n  </div>\n\n  <div class=\"preco-bloco\">\n    <div class=\"por-rotulo\">POR</div>\n    <div class=\"valores\">\n      <div class=\"de\">DE R$ {{PRECO_DE}}</div>\n      <div class=\"por\"><span class=\"cifrao\">R$</span>{{PRECO_POR}}</div>\n    </div>\n  </div>\n\n  <div class=\"watermark\">@ofertasepromocoesbr</div>\n</body>\n</html>\n";

const origem = $('Montar Mensagem (Padrao O&P)').all();
const origemPorId = origem.reduce((mapa, it) => {
  if (it.json && it.json.id_produto != null) mapa[String(it.json.id_produto)] = it.json;
  return mapa;
}, {});

const out = [];

$input.all().forEach((item, i) => {
  const idProduto = item.json && item.json.id_produto;
  let base = idProduto != null ? origemPorId[String(idProduto)] : null;

  if (!base) {
    console.log(
      `[MONTAR HTML DO CARD] item ${i} chegou sem "id_produto" reconhecivel ` +
      `(valor: ${JSON.stringify(idProduto)}) — usando pareamento por POSICAO ` +
      'como fallback (origem[' + i + ']). Isso e o comportamento antigo, que causa ' +
      'o bug de imagem trocada se as duas listas sairem de ordem — investigar por ' +
      'que id_produto nao chegou ate aqui (provavelmente algum node no caminho de ' +
      'imagem nao esta repassando o campo).'
    );
    base = origem[i] && origem[i].json;
  }

  if (!base) {
    out.push({ json: { tem_imagem: false, motivo: `item ${i} sem par em Montar Mensagem nem por id_produto nem por posicao` } });
    return;
  }

  let b64 = String(item.json.imagem_b64 || '');
  b64 = b64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');

  if (b64.length < 1000) {
    out.push({ json: { ...base, tem_imagem: false, motivo: 'base64 vazio' } });
    return;
  }

  const mime = b64.startsWith('UklGR') ? 'image/webp' : 'image/png';

  // split/join troca TODAS as ocorrencias. .replace() com texto simples
  // trocaria so a primeira — foi esse o bug que segurou o projeto.
  let html = TEMPLATE.split('{{IMAGEM_PRODUTO}}').join('data:' + mime + ';base64,' + b64);
  for (const [k, v] of Object.entries(base.card)) {
    html = html.split('{{' + k + '}}').join(String(v));
  }

  const body_json = JSON.stringify({
    html,
    options: { type: 'png', fullPage: false },
    viewport: { width: 1080, height: 1350, deviceScaleFactor: 1 },
  });

  out.push({
    json: {
      ...base,
      tem_imagem: true,
      tamanho_b64: b64.length,
      tamanho_html: html.length,
      placeholder_sobrou: html.includes('{{'),
      html_do_card: html,
      body_json,
    }
  });
});

return out;
