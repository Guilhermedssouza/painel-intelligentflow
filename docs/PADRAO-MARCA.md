# Padrão de marca — Posts de promoção (Telegram)

**Status: TRAVADO em 2026-09-05** (revisado no mesmo dia: removida a linha "Preço e cupom podem mudar sem aviso" — o `📢 Anúncio` sozinho cobre a identificação publicitária do CONAR, e o aviso extra poluía sem os concorrentes usarem). Revisado em 2026-10-06 (painel IntelligentFlow): preços passam a sair com "R$" na linha DE/POR, e oferta sem preço antigo vira a variante "POR R$ X" quando o grupo aceita esse tipo de oferta (§2.2). Revisado em 2026-10-07 (Fase 3B): AliExpress ganha, logo abaixo da linha de preço, `🧾 + impostos de importação no checkout` (a API devolve o preço sem o imposto; nunca estimamos valor), e a regra da oferta sem preço antigo passa a ser "sem desconto informado" (§2.2). Nada aqui muda por post. Se mudar, muda aqui primeiro, com data, e vale para todos os posts seguintes.

Motivo de existir: marca registrada é repetição. O leitor tem que reconhecer o post antes de ler o texto. Isso só funciona se o esqueleto for idêntico sempre e a variação for só o produto.

---

## 1. O que é fixo x o que varia

| Elemento | Fixo | Varia |
|---|---|---|
| Ordem das linhas | ✅ sempre a mesma | — |
| Emojis e posição | ✅ sempre os mesmos | — |
| Moldura, cor, watermark da imagem | ✅ | — |
| Frases de aviso e CTA | ✅ | — |
| Chip da plataforma | ✅ por plataforma | qual plataforma |
| Headline (chamada) | formato travado | texto |
| Produto, preços, nota, cupom, link | — | ✅ |

**Regra-mãe:** nenhuma linha do template pode sumir. Se um dado falta, entra a variante fixa de fallback — nunca uma linha em branco, nunca o post encurtado.

---

## 2. Template da legenda (caption do sendPhoto)

`parse_mode: HTML`. Limite duro de **1024 caracteres** em caption de foto (não 4096 — esse é do sendMessage).

```
<b>{HEADLINE}</b>

✅ {titulo_produto}

🔥 {LINHA_PRECO}

🎟️ {BLOCO_CUPOM}
{LINHA_EXTRA_PLATAFORMA}

🔗 {link}

📢 Anúncio
```

`{LINHA_PRECO}` tem duas variantes fixas (ver §2.2):

- **Com preço antigo:** `<b>DE R$ 279,90 | POR R$ 149,90</b>` — os dois valores sempre com "R$" (decisão de 2026-10-06; o fluxo antigo do n8n mostrava sem "R$").
- **Sem preço antigo** (Shopee, ou grupo que aceita ofertas sem desconto): `<b>POR R$ 149,90</b>` — sem "DE" e sem percentual.
- **AliExpress**: a linha seguinte é `🧾 + impostos de importação no checkout` (variável `{imposto_line}`; vazia nas outras lojas, e a linha some).

No painel, o Padrão IntelligentFlow é montado com as variáveis `{headline}`, `{titulo}`, `{preco_de_por}`, `{bloco_cupom}`, `{texto_extra}` e `{link}` (ver `packages/core/src/template/prontos.ts`).

A nota saiu do texto e foi para dentro da imagem (ver §5). O link vai cru,
no estilo dos canais de referência — isso **exige encurtador próprio**: link
de afiliado cru do Mercado Livre passa de 150 caracteres e destrói o post.
Enquanto não houver encurtador, trocar `LINK_ESTILO` para `'mascarado'` no
Code node volta ao link clicável com texto "COMPRAR NA {LOJA}".

### 2.1 Bloco do cupom — sempre presente, duas variantes

Você pediu "tendo cupom, precisa ter cupom sempre". Literalmente sempre é impossível: nem todo produto tem cupom. O que resolve o seu problema real (post nunca sair diferente) é o bloco existir **sempre**, com duas variantes fixas:

- **Com cupom:** `Cupom: <code>ABC123</code>`
  `<code>` no Telegram vira **toque para copiar**. Cupom em texto normal o cara tem que selecionar na mão e desiste.
- **Sem cupom:** `Aplique os cupons da loja antes de fechar o pedido`

Nunca uma terceira variante. Nunca omitir a linha.

### 2.2 Linha de preço — regra anti-desconto-falso

Mercado Livre e Amazon inflam o preço "de". Se você repassa isso, o grupo perde confiança e não volta. O desconto é sempre **recalculado** pelos dois preços; o percentual informado pela loja é ignorado.

Com preço antigo confiável (maior que o atual):

- Desconto **acima do máximo** (padrão **80%**) → suspeito ou erro de API: **descarta o produto**, não posta. Vale mesmo com o grupo em "Sem filtros".
- Desconto **abaixo do mínimo** → não é promoção: descarta. No canal Ofertas e Promoções BR o mínimo é **10%**; no painel o mínimo é configurado por grupo (padrão 20%).
- Dentro da faixa → linha `DE R$ X | POR R$ Y`.

Sem preço antigo confiável (a loja não informou, ou o "de" é menor ou igual ao "por"):

- Se a loja **informa o percentual de desconto** (Shopee: `priceDiscountRate`, só em parte dos produtos; valor entre 0 e 1 é tratado como fração, 0,48 → 48%), o filtro usa esse número no desconto mínimo e máximo, e o item da fila registra a origem **"informado pela loja"**. O post **nunca** mostra "DE R$" nem o percentual: sai `POR R$ Y`.
- Se **não há desconto nenhum** (nem calculado, nem informado), depende da opção do grupo **"Aceitar ofertas sem desconto informado"** (`accept_without_discount`, desligada por padrão; substitui a "sem preço antigo" da migration 0003):
  - **Desligada** → descarta o produto ("sem desconto informado"): sem âncora não há como provar desconto.
  - **Ligada** → o produto passa (os outros filtros continuam valendo) e a linha vira `POR R$ Y`, sem "DE" e sem percentual.

A linha de preço nunca some: só troca de variante.

### 2.3 Filtro de reputação (também é filtro anti-golpe)

Só posta se: **nota ≥ 4.0** e **avaliações ≥ 50**. Abaixo disso, descarta — não existe versão "sem a linha de nota".
Quando a loja **não informa** nota ou avaliações (ex.: Amazon por scraping), o filtro não se aplica a esse dado — a mesma exceção que o fluxo do n8n já fazia para a Amazon.

---

## 3. Identidade por plataforma

O post é **seu** primeiro, da plataforma depois. Moldura, badge e watermark são sempre O&P (coral). A plataforma aparece só como chip e no CTA. Assim o grupo reconhece a marca, e ainda sabe na hora de onde é a oferta.

| Plataforma | Emoji | CTA (travado) | Cor do chip | Linha extra fixa |
|---|---|---|---|---|
| Mercado Livre | 🟡 | `COMPRAR NO MERCADO LIVRE` | `#FFE600` | — |
| Amazon | 🟠 | `COMPRAR NA AMAZON` | `#FF9900` | — |
| AliExpress | 🔴 | `COMPRAR NO ALIEXPRESS` | `#E62E04` | `🪙 Use suas moedas no checkout para baixar mais o preço` |
| Shopee | 🛍️ | `COMPRAR NA SHOPEE` | `#EE4D2D` | — |

A linha extra do AliExpress existe porque lá o preço final com moedas é menor que o anunciado — é informação real de vantagem, e vira assinatura do canal.

---

## 4. Headline — a única parte escrita por IA

É onde a marca escorrega. Sem trava, a IA escreve diferente todo dia e o canal fica sem voz.

**Regras duras (validadas por código, não por confiança na IA):**

- 30 a 60 caracteres
- CAIXA ALTA inteira
- Sem emoji, sem preço, sem `%`, sem nome de marca de loja
- Proibido: "compre", "clique", "corre", "imperdível", "aproveite", "não perca", "melhor preço"
- Tem que falar do **uso do produto na vida da pessoa**, não do desconto

**Três fórmulas permitidas (só essas):**

1. **Benefício no cotidiano** — `UM PUMA NO PÉ MUDA O RITMO DO SEU DIA`
2. **Problema que some** — `CORTAR LEGUMES DEIXA DE SER O PIOR DA COZINHA`
3. **Upgrade** — `SUA COZINHA GANHA O AJUDANTE QUE FALTAVA`

**Fallback:** se a saída da IA violar qualquer regra, o código descarta e usa a frase fixa `ACHADO DO DIA`. Sem segunda tentativa, sem improviso.

---

## 5. Imagem — composta, não a foto crua

As referências que você mandou não usam a foto do anúncio. Usam foto **composta**: moldura, badge, selo de desconto, card de nota, watermark. É isso que faz parecer canal profissional.

**Cenário: fundo infinito, nunca superfície desenhada.** Testado e descartado
em 2026-09-05: mesa em perspectiva. Foto de marketplace já vem com perspectiva
e sombra próprias; qualquer plano desenhado no card briga com ela e vira um
bloco flutuando sob o produto. Fundo infinito (parede e chão fundidos, sem
linha de horizonte) não afirma perspectiva, então nunca conflita — é o mesmo
princípio do ciclorama de estúdio de produto. O que ancora o produto é a
sombra de contato elíptica, não uma superfície.

**Selo de desconto: maior peso visual do card.** Círculo coral de 268px,
girado -9°, borda branca. O percentual é o dado que mais converte em canal de
promoção e precisa vencer a watermark e a nota na hierarquia. Pastilha
pequena de canto foi testada e é fraca demais.

**Especificação travada — 1080 x 1350 (4:5).** Revisado em 2026-09-05: saiu o card com moldura creme/coral, entrou foto ocupando o quadro inteiro com as informações sobrepostas.

| Elemento | Posição | Regra |
|---|---|---|
| Foto | quadro inteiro | `object-fit: cover` — preenche sem deformar |
| Gradiente | 46% inferior | preto 0 → 78%, garante leitura do texto branco |
| Watermark | acima da pílula | `@ofertasepromocoesbr`, branco, opacidade 72% |
| Pílula de nota | rodapé, centralizada | largura acompanha o conteúdo; fundo preto 78% + blur; número em **branco**, estrelas douradas com meia estrela exata, contagem em cinza |

**Revisado em 2026-09-05: a nota NÃO leva a cor da marca.** O número era coral
e o card inteiro passou a parecer propaganda. Cor de identidade aplicada a um
dado factual faz o dado ser lido como enfeite, não como informação. Os canais
de referência acertam nisso: número branco, estrelas douradas padrão — parece
elemento arrancado da interface do marketplace, não algo desenhado por quem
está vendendo.

**A pílula só aparece com 1.000+ avaliações** (`AVALIACOES_PARA_MOSTRAR_NOTA`).
Prova social fraca chama atenção para o que é fraco: mostrar 5 estrelas com 320
avaliações é pior que não mostrar nada. O produto continua sendo postado — o
filtro de qualidade já o aprovou —, só não carrega a prova social na imagem.

**O ponto fraco desta escolha, registrado de propósito:** foto sangrada só
fica boa com foto ambientada. Foto de marketplace (produto recortado em fundo
branco) fica pobre neste layout. Enquanto não houver fonte de foto ambientada,
esperar resultado inferior ao layout anterior em produtos com fundo branco.

**Detalhe que quebra tudo se ignorado:** não passe a URL da imagem para o Telegram nem para o gerador. Shopee e AliExpress bloqueiam hotlink — o Telegram baixa do lado dele e devolve `wrong file identifier/HTTP URL specified`. É exatamente o bug de `imageUrl` que travou seu pipeline Shopee.

**Solução:** baixar a imagem no n8n como binário → converter para base64 → embutir como `data:` URI dentro do HTML do card. Aí ninguém depende de hotlink, e a imagem que vai pro Telegram já é binária composta.

---

## 6. Ferramenta de composição

n8n não compõe imagem sozinho. Três caminhos, na ordem que eu recomendo:

1. **browserless (self-hosted, grátis) — recomendado.** Você já roda Docker na VPS Hostinger. Sobe o container, manda o HTML do card, recebe PNG. O template fica versionado como arquivo seu (`imagem/card.template.html`), controle total de CSS e fonte.
2. **APITemplate.io / Bannerbear / Placid** — editor visual, sem manutenção, mas ~US$29-49/mês para algo que a VPS faz de graça.
3. **sharp/ImageMagick em Code node** — precisa de `NODE_FUNCTION_ALLOW_EXTERNAL` no self-hosted e compor texto vira SVG na mão. Pior custo-benefício dos três.

---

## 7. Regras de envio (Telegram)

- Operação: **sendPhoto** com **binary data**, nunca URL.
- `parse_mode: HTML`. **Não** use MarkdownV2: título de produto do ML/Amazon vem cheio de `-` `.` `(` `)` `!`, que são reservados e derrubam a mensagem com erro 400.
- Escapar `&`, `<`, `>` do título antes de montar a caption.
- `disable_web_page_preview` **não se aplica** a sendPhoto (é parâmetro de sendMessage). Ignorar.
- Rate limit: máx. **1 mensagem a cada 3 segundos** no grupo. Acima disso vem 429 e o Telegram silencia o bot por um tempo.
- Se a composição da imagem falhar: envia `sendMessage` só com o texto no mesmo formato. O post sai sem imagem, mas **nunca sai fora do padrão**.

---

## 8. Deduplicação

Google Sheets, colunas: `id_produto | plataforma | titulo | preco_por | data_postagem | link`.
Antes de postar, consulta: mesmo `id_produto` + `plataforma` nos últimos **7 dias** → descarta.

---

## 9. Link curto próprio (recomendado, não obrigatório)

As referências usam domínio próprio (`go.promozone.ai/mercadolivre/63cdz1`). Duas vantagens reais, nenhuma cosmética:

1. Você mede clique por post — hoje você não faz ideia do que converte.
2. Se um link de afiliado quebra ou a comissão muda de rede, você troca o destino sem os posts antigos morrerem.

Formato: `go.intelligentflow.app.br/{plataforma}/{hash}`.
