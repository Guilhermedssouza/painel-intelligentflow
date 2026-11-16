# Especificação de telas — Painel IntelligentFlow

Base: mapeamento do concorrente feito em 02/10/2026 (todas as abas, formulários e modais de configuração). **Relido em 20/10/2026** (telas, modais de cada loja, formulário de grupo e blog de ajuda); as diferenças estão marcadas **[20/10]**.
Legenda: **[visto]** = existe no concorrente e foi observado. **[nosso]** = a tela estava bloqueada no teste (só título/descrição visíveis) ou é melhoria nossa; a especificação é nossa. Textos de tela citados aqui descrevem a função; na nossa interface o texto é escrito por nós (regra do CLAUDE.md).

Layout geral: barra lateral fixa (grupos de menu abaixo), topo com nome do usuário/avatar e menu (perfil, sair). Rodapé da barra lateral: card **"Blog — Dicas e tutoriais"** [20/10], card "Extensão do Chrome" ("baixar e instalar"), card **"Suporte via WhatsApp" com o número visível e link `wa.me` com mensagem pronta** ("Olá, preciso de suporte com o IntelligentFlow"), badge do plano + "Escolher plano →", usuário logado + botão sair. Itens de plano superior aparecem com cadeado.
[nosso] O número de suporte vem de configuração (`VITE_SUPORTE_WHATSAPP`), não fixo no código; enquanto não houver número o card mostra "em breve" (estado atual). **Pendente: o dono informar o número de suporte.**

Menu do concorrente em 02/10, na ordem:
1. Dashboard · 2. Marketplaces · 3. Canais · 4. Grupos · 5. Produtos · 6. Produção · 7. Automações · 8. Convite Automático · 9. Disparar · 10. Transmissão · 11. Visão Business · 12. Links Inteligentes · 13. Páginas Ponte · 14. Meta Ads · 15. Campanhas · 16. Monitoramento · 17. Histórico · 18. Avisos · 19. Configurações · (fora do menu) Extensão, Planos, Login/Cadastro.

[20/10] Menu do concorrente agora: Dashboard · Marketplaces · Canais · Grupos · Produtos · Produção · **Disparo automático** · **Busca automática** · Convite Automático · Transmissão · Páginas Ponte · Meta Ads · Monitoramento · Histórico · Configurações. Mudanças: "Automações" virou **duas telas** (busca separada do disparo, §7); **Avisos** saiu do menu e virou bloco do Dashboard; **Disparar** saiu do menu mas a página continua em `/disparar`; Visão Business, Links Inteligentes e Campanhas saíram do menu (Links continua citado no plano Premium). **Decisão nossa: manter o nosso menu** (Automações numa tela só e Avisos com tela própria, já construídos); só adotar o que muda função (§1, §7).

---

## 0. Login / Cadastro / Recuperar senha [nosso]
- Supabase Auth: email + senha, link mágico opcional, recuperação de senha.
- No cadastro cria `accounts` + `account_members` (papel `owner`) e uma instância WhatsApp com ID `if-<8 hex>`.
- Período de teste de 7 dias (quando cobrança existir; até lá conta do dono = ilimitada).

## 1. Dashboard [visto]
- Saudação por horário ("Bom dia / Boa tarde / Boa noite, {nome}").
- 5 cards: **Total produtos** (na fila, todos os status) · **Enviados hoje** · **Pendentes** · **Esta semana** (enviados nos últimos 7 dias) · **Falhas** (hoje).
- Gráfico de barras "Disparos por dia — últimos 7 dias" com badge "N total". Estado vazio: "Nenhum disparo nos últimos 7 dias".
- "Produtos por marketplace" (rosca/barras, distribuição da fila). Vazio: "Nenhum produto coletado ainda".
- "Instância WhatsApp": status (CONECTADO / DESCONECTADO com bolinha), link "Configure na aba Canais"; mini-cards **Grupos ativos** e **Marketplaces config.** (x / limite do plano).
- [nosso] Card "Telegram": status do bot.
- [20/10] **"Pendências para começar"**: checklist com 3 passos e link para cada um (conectar uma loja → Marketplaces; conectar WhatsApp → Canais; criar grupo de disparo → Grupos). Some quando os três estão feitos.
- [20/10] **Bloco de Avisos no próprio Dashboard** (os mesmos da tela Avisos, §18), com nível e botão de ação.

## 2. Marketplaces [visto]
Subtítulo: "Configure suas credenciais de afiliado." + contador de conectados.
Um card por loja com: nome, status (NÃO CONFIGURADO / CONECTADO / ERRO / EM MANUTENÇÃO), descrição da credencial, botão **Configurar marketplace**.

Modal de cada loja: título, subtítulo, selo "Criptografado com AES-256-GCM", botão **Abrir plataforma** (link do painel de afiliado da loja), campos, link "Onde encontrar…" (abre guia com passo a passo e prints), botão **Testar e Salvar** (salva só se o teste passar; mostra erro exato se falhar).

| Loja | Campos | Observação na tela |
|---|---|---|
| Amazon BR | Tag de afiliado* (ex: `meunome-20`) · Cookies do SiteStripe (opcional, textarea) + "Como exportar os cookies" | "Sem cookies: links usam tag simples. Com cookies: links encurtados via SiteStripe." |
| Mercado Livre | Tag de afiliado* · Cookie de sessão* + "Como exportar o cookie" | "Usado para gerar links rastreados. Cookies expiram periodicamente — atualize se os links pararem de funcionar." |
| Shopee | AppID* · Secret* | "Onde encontrar meu AppID e Secret" |
| AliExpress | App Key* · App Secret* · Tracking ID* | |
| KaBuM! (Awin) | Publisher ID* · Chave do Data Feed* | |
| Nike (Awin) | Publisher ID* · Chave do Data Feed* | |
| Adidas (Awin) | Publisher ID* · Chave do Data Feed* | |
| Temu | Share ID* | selo "Experimental" |
| Shein | ID de afiliado direto* (`url_from=affiliate_koc_...`) | selo "Experimental" |

**[20/10] Como o concorrente pede cada conexão hoje (modal "Configurar marketplace", relido):**

| Loja | Campos e ajuda | O que muda para nós |
|---|---|---|
| Amazon BR | Tag (ex. `nome-20`, "no topo de associados.amazon.com.br") · cookies **opcionais**: JSON exportado pela extensão Cookie-Editor logado em associados.amazon.com.br. Sem cookies: link com `?tag=`; com cookies: link curto do SiteStripe. | Fase 7B. A busca dele **não usa a conta do usuário**: "a Amazon é abastecida automaticamente para proteger a conta contra bloqueios; para um item específico, use a extensão". |
| Mercado Livre | Tag (em `mercadolivre.com.br/afiliados/perfil`, o nome em destaque, em maiúsculas) · **cookie de sessão**: JSON do Cookie-Editor exportado logado em `mercadolivre.com.br/afiliados/hub`; aceita também só o `MELI_SESSION` ou a string completa. **Não pede `X-Csrf-Token`.** Ajuda: atualizar os cookies **toda semana**. | O nosso pede `Cookie` + `X-Csrf-Token` copiados do DevTools e **também Client ID/Secret de um app de desenvolvedor, que não serve para nada** (a busca oficial dá 403). Ver §2.1. |
| Shopee | AppID · Secret (Ferramentas → API → Criar app, no painel de afiliado). | Igual ao nosso. |
| AliExpress | App Key · App Secret · **Tracking ID** (padrão `default`; Promotions → Tracking Links). | Igual ao nosso. |
| KaBuM!, Nike, Adidas | Publisher ID (Awin) · **URL completa do catálogo** (Awin → Toolbox → Create-a-Feed, marcando produto, preço atual, preço antigo, imagem e categoria; cola-se o link de download inteiro). "Lê todo o catálogo e atualiza as categorias sozinho." KaBuM `awinmid` 17729, Nike BR 17652. | **Corrige** a coluna acima: não é "chave do Data Feed", é a **URL do feed** gerada no Create-a-Feed (Fase 6). |
| Temu | Share ID = valor do parâmetro `refer_share_id` de um link gerado no painel de afiliado; fixo, não expira; o link é montado juntando o Share ID ao produto, **sem cookies**. Selo **"Em manutenção — temporariamente instável"**. | Fase 11. |
| Shein | ID numérico do afiliado (fim do parâmetro `url_from=affiliate_koc_...` de um link gerado). Selo **"Em manutenção"**. | Fase 11. |

[nosso] Quando o cookie de ML/Amazon expirar (teste diário falha), o card vira ERRO e gera Aviso crítico.
[nosso] **Não copiar** a instrução de "exportar todos os cookies / todos os sites" do concorrente: o JSON do Cookie-Editor com "todos os sites" leva sessões de outros serviços (Google etc.). Se aceitarmos JSON, o painel **filtra e guarda só os cookies do domínio `mercadolivre.com.br`** (ou `amazon.com.br`) antes de cifrar, e a ajuda manda exportar só o site atual.

### 2.1 Mercado Livre — como a conexão funciona de verdade [20/10, verificado no Chrome do dono]
- **Busca de ofertas**: endpoint interno do programa de afiliados, o mesmo da vitrine "Produtos selecionados para você" em `/afiliados/hub`: `POST https://www.mercadolivre.com.br/affiliate-program/api/hub/search?is_affiliate=true&device=desktop`, corpo JSON `{"search":"<palavra ou vazio>","sort":"relevance","filters":[...],"offset":0}`. Filtros vistos: `{"id":"category","value":"MLB1055"}` (categorias vêm na própria resposta, com id `MLB...`), `{"id":"best_seller","value":true}` (mais vendidos), `{"id":"extra_commission","value":true}` (ganhos extras). Ordenações: `lowest_price`, `highest_price` (e `relevance`). Página de **18** itens; `offset` 18 traz a próxima.
- **Resposta**: `polycard_client_model.polycards[]`; cada card tem `metadata` (`id` do anúncio `MLB...`, `product_id`, `url`, `type`, `extra_commission`, `brand_commission`), `pictures` e `components`: `title`, `highlight` (MAIS VENDIDO, OFERTA IMPERDÍVEL…), `review_compacted` (nota e "Mais de 10mil vendidos" no `alt_text`), `chip` `affiliates_commission_chip` ("GANHOS 12%" / "GANHOS EXTRAS 31%"), `price` (`current_price.value`, `previous_price.value`, `discount_label`, `installments`).
- Testado de dentro da página logada: palavra-chave, categoria, mais vendidos, ganhos extras e página 2 → 200 com 17–18 itens. **Não testado de fora do navegador (VPS)** nem se exige `X-Csrf-Token` quando chamado por servidor.
- **Link**: `createLink` (já em produção, PR #11).
- **Qual das duas fontes o concorrente usa: não sabemos.** O bloco ML do grupo dele (27 categorias principais + subcategorias + "Tipo de promoção: relâmpago / do dia") bate com os filtros da página **`/ofertas`**, e o hub **não tem** filtro de tipo de promoção (só categoria, mais vendidos e ganhos extras). O pedido de cookie "exportado de `/afiliados/hub`" aponta para o hub. Pode usar as duas. O teste da VPS (Fase 7A.3) cobre as duas.
- **Por que o concorrente não tem ML no disparo manual por URL** ("novos bloqueios de segurança (WAF)", texto da página `/disparar` em 20/10): abrir a página do produto pelo servidor cai no bloqueio.
- **API oficial (`api.mercadolibre.com/sites/MLB/search`)**: 403 com token de app, de qualquer IP (20/10). **Não usar.** O app de desenvolvedor sai da conexão do ML.
- **Página pública `/ofertas`**: tem preço antigo num JSON embutido, abre no navegador do dono, mas da VPS sem cookie redireciona para `/gz/account-verification`. Fica como plano C.

## 3. Canais [visto]
Título "Canais de Disparo".

**WhatsApp**
- Status (Não conectado / Conectando / Conectado com número e foto).
- Abas: **QR Code** | **Código por número** (digita o número → mostra código de pareamento de 8 dígitos).
- Botões: **Gerar QR Code** (QR atualiza sozinho até conectar), **Recriar instância** (apaga e recria na Evolution API), [nosso] **Desconectar**.
- Mostra o ID da instância.

**Telegram**
- "Crie um bot via @BotFather e cole o token abaixo." Campo token + **Conectar** / **Cancelar**.
- Ao conectar: valida com `getMe`, mostra @usuario do bot. [nosso] Lista de grupos/canais onde o bot é admin (descobertos pelo webhook `my_chat_member`) + adicionar manualmente por @canal ou chat_id.

**Boas práticas — leia antes de usar** (caixa fixa):
- Use um número dedicado para disparos, não seu WhatsApp pessoal.
- Disparos só em grupos dos quais o número já é membro.
- O sistema tem limite de envio automático; respeite para evitar banimento.
- Se o número for banido, conecte outro. O histórico é mantido.
- Nunca envie para contatos individuais, só para seus grupos.

**Sua instância na API**: mostra o ID para suporte.

## 4. Grupos (Grupos de Disparo) [visto]
Título + subtítulo "Configure regras de disparo, limites diários, automações e comissões." Botões **Guia de Filtros** e **Novo grupo**.
Lista em cards: nome, lojas (chips coloridos), modo, destinos (contagem WA/TG), enviados hoje / máx. por dia, ativo/pausado (switch), ações editar / duplicar / excluir.
Vazio: "Nenhum grupo criado ainda" + "Criar o primeiro grupo".

### Painel lateral "Novo grupo de disparo" / "Editar grupo"
Subtítulo: "Configure marketplaces, filtros, template e horários de disparo."

1. **Nome do grupo*** (placeholder "ex: Eletrônicos com 30%+ OFF").
2. **Marketplaces**: botões liga/desliga, um por loja, com a cor da loja. Só lojas conectadas ficam habilitadas (as outras mostram "conecte em Marketplaces").
3. **Modo de produtos**: **Manual** ("Recebe produtos somente pela extensão / disparo manual"; [20/10] agora diz só "pela extensão") | **Automático** ("Busca ofertas conforme seus filtros").
4. **Filtros de oferta** — botões **Guia de Regras** (abre modal §4.1) e **Com filtros / Sem filtros** (recolhe a seção).
   - Desconto mín. (%) — padrão 20.
   - Vendas mínimas — bloqueado (cadeado) a menos que o grupo tenha Shopee e/ou AliExpress. Texto: "Disponível exclusivamente para grupos de Shopee e/ou AliExpress."
   - Preço mín. (R$) / Preço máx. (R$) — placeholder "sem limite".
   - [nosso] Nota mínima (padrão 4.0) e Avaliações mínimas (padrão 50) — só aplicadas quando a loja informa.
   - [nosso] Desconto máximo (padrão 80%) — anti-desconto falso.
   - [nosso] **Aceitar ofertas sem desconto informado** (switch, desligado por padrão; substitui o "sem preço antigo", decisão de 07/10/2026). Texto: "A Shopee informa o desconto só em parte dos produtos e nunca o preço original. Desligado, oferta sem nenhum desconto é descartada. Ligado, ela entra sem checar o desconto e o post mostra só o preço atual ("Por R$ X")." Quando a loja informa o %, o filtro usa esse número ("informado pela loja"). O post da Shopee nunca mostra "De R$".
   - [nosso] Grupo novo com Shopee ou AliExpress já vem com **Vendas mínimas = 20** e **Nota mínima 4.0** (editáveis).
   - **Bloco Mercado Livre** (aparece se ML selecionado): "Categorias e Subcategorias do Mercado Livre" — até 3 categorias principais, até 5 subcategorias cada; "O robô alterna entre elas a cada disparo." Select **Tipo de promoção**: Todas as promoções / Oferta relâmpago / Oferta do dia ("Opcional. Pode ser combinada com a categoria.").
     Categorias principais (27): Acessórios para Veículos, Agro, Alimentos e Bebidas, Antiguidades e Coleções, Arte Papelaria e Armarinho, Bebês, Beleza e Cuidado Pessoal, Brinquedos e Hobbies, Calçados Roupas e Bolsas, Casa Móveis e Decoração, Celulares e Telefones, Construção, Câmeras e Acessórios, Eletrodomésticos, Eletrônicos Áudio e Vídeo, Esportes e Fitness, Ferramentas, Festas e Lembrancinhas, Games, Indústria e Comércio, Informática, Instrumentos Musicais, Joias e Relógios, Livros Revistas e Comics, Mais Categorias, Pet Shop, Saúde (lista completa conferida em 20/10; ids pela API pública de categorias do ML `MLB`, que também dá as subcategorias).
     [20/10, nosso] **O ML não usa palavra-chave obrigatória no concorrente** ("Amazon e ML usam seus filtros próprios"). Para nós: se a fonte for o hub (§2.1), o ML aceita **palavra-chave OU categoria** e ganha dois filtros próprios: **"Só mais vendidos"** e **"Só ganhos extras"** (comissão extra), e o card mostra a **comissão %** de cada oferta. Se a fonte for `/ofertas`, vale categoria + tipo de promoção. Decidir depois do teste da 7A.3. Para o ML, "Vendas mínimas" pode passar a valer (a vitrine informa "+10mil vendidos"), mas o número é abreviado: converter antes de comparar.
   - **Bloco Amazon** (se Amazon): "Categoria da Amazon" — "Busca diretamente nas Ofertas do Dia da Amazon." Opções (valor = node id): Todas (all), Alimentos e Bebidas 18991079011, Automotivo 18914209011, Bebês 17242603011, Beleza 16194414011, Brinquedos e Jogos 16194299011, CD e Vinil 7791937011, Casa 16191000011, Computadores e Informática 16339926011, Cozinha 16957125011, DVD e Blu-ray 7791856011, Dispositivos Amazon 16333486011, Eletrodomésticos 16522082011, Eletrônicos e Tecnologia 16209062011, Esporte Aventura e Lazer 17349396011, Ferramentas e Construção 16957182011, Games e Consoles 7791985011, Indústria e Comércio 18991195011, Instrumentos Musicais 18991252011, Jardim e Piscina 18991021011, Livros 6740748011, Loja Kindle 5308307011, Moda 17365811011, Papelaria e Escritório 16957239011, Pet Shop 18991136011, Saúde e Bem-Estar 16215417011.
   - **Bloco Shopee** (se Shopee): "Categoria da Shopee": Todas, Acessórios de Moda, Animais Domésticos, Áudio, Automóveis, Beleza, Bolsas Femininas, Bolsas Masculinas, Câmeras e Drones, Casa e Decoração, Celulares e Dispositivos, Computadores e Acessórios, Eletrodomésticos, Esportes e Atividades ao Ar Livre, Hobbies e Coleções, Jogos e Consoles, Livros e Revistas, Mãe e Bebê, Moda Infantil, Motocicletas, Papelaria, Relógios, Roupas Femininas, Roupas Masculinas, Sapatos Femininos, Sapatos Masculinos, Saúde, Viagens e Bagagens. Texto: "Na Shopee, use palavra-chave OU categoria. Para palavra-chave, selecione Todas." **[nosso, 3B]** A Shopee só busca por palavra-chave até confirmarmos a origem dos ids de categoria com chamada real: o select fica oculto e a tela explica.
   - **Keywords obrigatórias** (vírgula; placeholder "fone, celular, notebook") — "Aplicadas às lojas sem categoria selecionada; Amazon e ML usam seus filtros próprios."
   - **Keywords bloqueadas** (vírgula; placeholder "organizador, capa, cabo, suporte, película" [nosso]).
   - Regra de palavra: comparação por palavra inteira, sem acento e sem caixa ("gel" não bloqueia "geladeira").
5. **Volume**: Máx. ofertas/dia (padrão 10). Texto: "O intervalo entre disparos é configurado em Automações." [nosso] Horários específicos do grupo (opcional, ex: 08h, 12h, 18h), que restringem a janela da automação.
6. **Textos adicionais por loja**: "Adicione a tag `{texto_extra}` no template. O sistema troca pela frase da loja da oferta." Um campo por loja selecionada (ex.: Amazon "🌟 Seja Prime e teste 30 dias grátis: …", Shopee "Cupons do dia: …", AliExpress "🪙 Use suas moedas no checkout…").
7. **Template da mensagem**
   - Botão **Ver preview / Ocultar preview**.
   - **Templates prontos**: 🔥 Oferta direta · 😱 Urgência · 💡 Casual · 📦 Simples · 🛒 Mercado · 🎲 3 variantes aleatórias (padrão) · [nosso] 🏷️ Padrão IntelligentFlow (o template travado do `PADRAO-MARCA.md`, uma variante só).
   - Editor de texto (fonte mono) + chips clicáveis que inserem a variável no cursor:
     `{titulo} {preco} {preco_antigo} {desconto} {preco_completo} {link} {marketplace} {preco_por_unidade} {preco_por_unidade_line} {parcelamento_line} {cupom_line} {cupom} {texto_extra}` + [nosso] `{nota} {avaliacoes} {cta}`.
   - Ajuda: "Separe variantes com `---` em linha própria — o sistema sorteia uma por disparo. As variáveis `_line` só aparecem quando a loja informa o dado."
   - **Preview com dados fictícios**: mostra cada variante ("VARIANTE 1, 2, 3"), formatado como WhatsApp (negrito `*`, riscado `~`) e como Telegram (HTML), com abas WA | TG. **Atenção ao bug do concorrente**: ele mostra "R$ R$ 149,90". As variáveis de preço já trazem o "R$"; o template não deve repetir.
   - Contador de caracteres, aviso se passar de 1024 (limite da legenda de foto no Telegram).
   - [nosso] **Imagem**: Foto do produto | Card IntelligentFlow (card gerado 1080×1350, padrão de marca) | Sem imagem.
8. **IA para títulos e copies** (switch) — "Gera uma mensagem por oferta e reaproveita nos grupos." Selo de plano Profissional/Premium. "Seu template continua sendo usado se a IA falhar."
9. **Grupos WhatsApp destino**: botão **Atualizar** (relê os grupos da instância), lista com checkbox (nome, nº participantes), campo **Adicionar por link de convite** (`https://chat.whatsapp.com/…`) + **Adicionar**, ajuda "Abra o grupo → Informações → Link de convite → copie e cole aqui." Vazio: "WhatsApp não conectado ou sem grupos disponíveis."
10. **Grupos / Canais Telegram**: lista com checkbox. Vazio: "Bot Telegram não conectado. Configure em Canais →".
11. Botão **Criar grupo** / **Salvar alterações**.

### 4.1 Modal "Guia dos Filtros de Ofertas" [visto]
Tabela de compatibilidade (linhas: Mercado Livre, Amazon BR, Shopee, AliExpress, Shein/Temu/KaBuM; colunas: Desconto %, Vendas mín., Faixa de preço) com ✓ / ✗ / "Ocasional" (Shopee no desconto). Seções:
1. Vendas mínimas: só Shopee e AliExpress dão o número; com ML/Amazon no grupo o campo é ignorado para eles.
2. Desconto mínimo: preço original vs promocional. Funciona bem em ML, Amazon, AliExpress, Shein, Temu; na Shopee a oferta às vezes não informa o preço original.
3. Palavras proibidas e obrigatórias: regra de palavra inteira.
Dica: para grupos com várias lojas, use desconto, faixa de preço e palavras-chave; para filtros específicos, crie um grupo por loja.

## 5. Produtos (Buscar Produtos + Fila) [visto]
**Busca manual sob demanda**: Grupo de destino* (select) · Marketplace (Todos ou um) · Qtd. (10 / 20 / 50) · botão **Buscar**. Texto: "A busca usa as categorias, palavras-chave e filtros do grupo." [20/10] Aviso abaixo da busca: a Amazon não entra na busca manual (é abastecida automaticamente "para proteger a conta contra bloqueios"); item específico da Amazon só pela extensão. Filtros rápidos: Sem filtro · 💰 Até R$50 · 💰 Até R$100 · 🔥 +30% OFF · 🔥 +50% OFF. [nosso] Eles só apertam as regras do grupo, nunca afrouxam; "Sem filtro" = só as regras do grupo. A resposta da busca mostra quantos vieram da loja, quantos entraram na fila e quantos foram descartados por motivo.

**Fila de disparo**: botões **Limpar enviados** e **Excluir todos** (com confirmação). Cards: Total na fila · Pendentes · Enviados hoje. Abas: Todos (n) · Pendentes (n) · Enviados (n) · [nosso] Falhas (n).
Item da fila: imagem, título, loja, preço antigo → preço, desconto, cupom, grupo, status, horário. Ações: **Enviar agora**, editar texto, remover.
Vazio: "Nenhum produto encontrado" + "Configurar automações".

## 6. Produção [visto: só título]
"Revise o que será enviado em cada grupo." [nosso] Uma coluna por grupo com os próximos N itens já renderizados (texto + imagem final, exatamente como vai sair), com aprovar / pular / editar / reordenar. Opção no grupo: "Exigir aprovação antes de enviar".

## 7. Automações [visto]
Cabeçalho: "Configure busca e disparo automático por marketplace. Um marketplace pode alimentar vários grupos." Cards: **Frescos p/ enviar** · **Buscados hoje** · **Último disparo**.

**Mix de marketplaces (recomendado) — Estratégia de rotação aleatória**: "Em vez de enviar de todas as lojas ao mesmo tempo, o sistema sorteia uma loja por ciclo." Alerta: "Ao ativar o Mix, desative o disparo automático individual das lojas para não duplicar."
- Switch **Disparo automático** ("Envia ofertas pendentes para os grupos selecionados").
- Lojas incluídas no Mix (chips; nenhuma = todas as conectadas).
- **Intervalo de envio**: 15, 20, 30, 45 min (planos pagos), 1h, 2h, 3h, 4h, 5h. "Um ciclo a cada intervalo, dentro da janela. Atrasos não deslocam os próximos ciclos."
- **Janela de horário (BRT)**: início e fim (00:00–23:00). "Fora da janela nada é enviado. O grupo pode restringir mais com horários próprios."
- **Grupos de destino** (multiseleção, só grupos compatíveis). Vazio: "Nenhum grupo compatível" + "Criar grupo".
- "Último disparo: …".

**Uma seção por loja** (Amazon, ML, Shopee, AliExpress, KaBuM, Nike, Temu, Shein, Adidas): status Conectado/Não conectado + **Conectar**; quando conectada: switch de busca automática, frequência de busca, switch de disparo individual, intervalo, janela, grupos de destino, último disparo.

[20/10] O concorrente separou em duas telas:
- **Busca automática**: contador "Buscados hoje" e um card por loja ("Coleta de ofertas": ligada/desligada + intervalo). A ajuda dele recomenda buscar **a cada 12 ou 24 h**, não de hora em hora, para não reencontrar as mesmas ofertas. A busca **enche a fila**; não envia nada.
- **Disparo automático**: Mix de lojas + disparo individual por loja, que **esvaziam a fila** (intervalo 15 min–5 h, janela BRT, grupos).
[nosso] **Diferença de desenho que importa:** na nossa 4A cada rodada **busca e envia** junto (grupo "Geral": rodada a cada 3 h = até 5 buscas por dia em cada loja). Para Shopee e AliExpress (API oficial) isso não é problema. Para **ML e Amazon** (sessão do usuário ou página do site), cada busca a mais é risco de bloqueio da conta. **Decisão pendente para a 7A.3:** ML com coleta própria e espaçada (ex.: 2–4 vezes por dia, enchendo a fila) e o envio seguindo a rodada; ou rodada mais espaçada só no grupo do ML. Não mexer no que já funciona para Shopee/AliExpress.

## 8. Convite Automático [visto]
"Agende mensagens de convite para incentivar a divulgação dos seus grupos." Switch **Ativo** + **Salvar configurações**.
1. Selecionar os grupos de destino (n) — grupos de WhatsApp da instância.
2. Mensagem — suporta *negrito* e _itálico_. Caixa: "Não remova a tag `{link}`. O sistema pega o link de convite oficial de cada grupo na hora do envio." Botão "Adicionar tag {link}".
   [20/10] **Imagem opcional** do convite: uma arte (JPG, PNG ou WebP, até 5 MB) que vai junto em todos os grupos e fica salva até ser trocada ou removida (Supabase Storage).
3. Envio seguro — Intervalo entre grupos (segundos), recomendado 30+.
4. Horários de disparo — 24 chips (00:00–23:00) + **Marcar todos**. "Envio diário nos horários marcados."

## 9. Disparar (Disparo manual) [visto]
"Cole a URL de um produto e dispare para seus grupos agora." Campo URL + **Buscar** → mostra o produto extraído (título, imagem, preços, cupom editáveis) → escolhe grupos de disparo ou destinos avulsos → preview → **Disparar agora** ou **Colocar na fila**.
Suportado: Amazon · Shopee · AliExpress · KaBuM. O concorrente diz que ML não funciona por bloqueio (WAF). [nosso] Tentar ML via extensão (lê a página no navegador do usuário, onde não há bloqueio).
[20/10] A página continua em `/disparar` (fora do menu) e o aviso agora diz "não tem suporte ao Mercado Livre devido a novos bloqueios de segurança (WAF)". [nosso] Ideia a testar: para uma URL do ML, tirar o id `MLB...` e procurá-lo no hub de afiliados (§2.1) em vez de abrir a página do produto. Não testado.

## 10. Transmissão [nosso — bloqueada no teste]
"Programe avisos rápidos, recados e cupons relâmpago para todos os seus grupos de uma vez." Lista de transmissões; criar: texto (com formatação), imagem opcional, destinos (todos ou selecionados, WA/TG), enviar agora ou agendar (data/hora), intervalo entre grupos. Status por destino.

## 11. Visão Business [nosso — bloqueada]
"Organize links, campanhas, Meta Ads e monitoramento para descobrir o custo por entrada real." Painel-resumo: gasto no período, cliques, entradas nos grupos, **custo por entrada** (gasto ÷ entradas), por campanha e por grupo; gráfico diário. Filtros de período.

## 12. Links Inteligentes (Redirecionador) [nosso — bloqueada]
"Crie campanhas, links rastreáveis e acompanhe seus acessos." Criar link: slug (`go.intelligentflow.app.br/{slug}`), destino (grupo WA por convite, canal TG, URL), UTMs, rotação entre vários grupos (quando um enche, vai pro próximo — limite de participantes). Métricas: cliques por dia, origem (UTM), dispositivo.

[26/10] Fase 9A (versão mínima) implementada: destino só URL de WhatsApp/Telegram/Instagram (allowlist), rotação único/aleatório, métricas por dia, `utm_source` e dispositivo; sem robôs de prévia. Não é para link de afiliado de produto. Ver `docs/03-FASES.md`.

## 13. Páginas Ponte [nosso — bloqueada]
"Personalize a página exibida antes do grupo." Editor simples: título, texto, imagem, botão, cores, pixel do Meta/GA. Publicada em subdomínio nosso (sem custo de domínio). Ligada a um Link Inteligente.

## 14. Meta Ads [nosso — bloqueada]
"Conecte anúncios e compare o custo do Meta com as entradas reais no grupo." OAuth do Facebook, escolher conta de anúncios, importar campanhas e gasto diário (Marketing API, insights).

## 15. Campanhas [nosso — bloqueada]
"Vincule campanha, link e grupo para acompanhar o custo por entrada real." Criar campanha: nome, campanha do Meta (opcional), link inteligente, grupo(s), período. Mostra gasto, cliques, entradas, custo por entrada.

[16/11] Implementada **sem Meta**: nome, período (início e fim, dia de Brasília), um link inteligente e de 1 a 20 **grupos de WhatsApp** (não grupo de disparo). Gasto digitado à mão em lançamentos (com dia ou para o período todo), em centavos inteiros. Mostra gasto, visitas ao link, cliques no botão da página ponte (separado), entradas e **custo por entrada estimado**. A frase "custo por entrada real" acima é do concorrente e não vale para nós: a entrada no WhatsApp não carrega origem, e a tela diz isso. Ver `docs/03-FASES.md` (Item 3).

## 16. Monitoramento [nosso — bloqueada]
"Acompanhe entradas, saídas, evasão, retenção e crescimento dos grupos." Via webhook `group-participants.update` da Evolution API. Por grupo: participantes hoje, entradas/saídas por dia, taxa de evasão, retenção D7/D30, gráfico de crescimento.

## 17. Histórico [visto]
"Todas as ofertas enviadas." Tabela: data/hora, produto, loja, grupo de disparo, destino, canal, status (enviado/falhou + motivo), link. Filtros por período, loja, grupo, status. Vazio: "Nenhum disparo ainda — configure um grupo e faça um disparo manual."

## 18. Avisos [visto]
"Alertas automáticos sobre o status das automações e integrações." Contador de críticos. Card de suporte. Cards: **Marketplaces** · **Grupos ativos** · **Regras ativas**. Lista de avisos com nível (Crítico / Atenção / Informação), texto e botão de ação. Exemplos: nenhum marketplace conectado (crítico → "Conectar marketplace"), nenhum grupo ativo (info → "Criar grupo"), [nosso] WhatsApp desconectado, cookie do ML/Amazon expirado, falhas seguidas num destino, fila vazia há X horas, limite diário atingido.

## 19. Configurações [visto]
- **Assinatura**: plano atual, uso vs limite (marketplaces x/y, grupos de disparo x/y), card de upgrade.
- **Perfil**: nome de exibição, email (não editável aqui), Salvar.
- **Segurança**: nova senha + confirmar, Alterar senha.
- **Informações da conta**: ID, data de cadastro, último login.

## 20. Extensão do Chrome [visto]
Página com botão **Baixar extensão**, passo a passo (baixar → extrair ZIP → chrome://extensions → modo desenvolvedor → carregar sem compactação → entrar). A extensão: em página de produto da Amazon ou ML, ícone abre popup com login, lê título/preço/imagem da página, gera link de afiliado, escolhe grupos e salva na fila (ou dispara).
[20/10] Agora é publicada na **Chrome Web Store** (instala com "Usar no Chrome", atualiza sozinha) e funciona em página de produto da **Amazon, Mercado Livre e Shopee**. O login da extensão só identifica a conta e carrega os grupos dela. [nosso] Publicar na Web Store exige conta de desenvolvedor do Google (taxa única) e revisão; o pacote ZIP serve para o uso do dono antes disso.

## 20.1 Blog — Dicas e tutoriais [nosso, 20/10]
O concorrente tem um blog de ajuda (`/blog`) ligado no rodapé da barra lateral, com tutoriais de texto + vídeo: conectar cada loja, Telegram, WhatsApp (QR ou número), criar conta, recuperar senha, busca automática, disparo automático por loja, Mix, Produção, Convite automático e "não está enviando ofertas? veja como resolver" (checklist: dashboard → loja conectada/cookie → canal conectado → filtros do grupo → fila vazia → limite diário → plano → disparo ligado → histórico).
Para nós (**texto 100% nosso**, nada copiado):
- Rota pública `/ajuda` (lista + artigo), conteúdo em Markdown versionado no repo (`apps/web/src/ajuda/*.md`), sem CMS.
- Cada "Onde encontrar…/Como exportar…" dos modais de loja e o card de suporte apontam para o artigo correspondente.
- Artigos da primeira leva: conectar Shopee, AliExpress, Mercado Livre, Telegram, WhatsApp; criar o primeiro grupo; automação; "não está postando ofertas" (checklist acima, adaptado às nossas telas e avisos).
- Prints dos artigos sem cookie, token, tag ou barra de endereço.

## 21. Planos [visto]
Mensal / Anual (-20%). Teste de 7 dias.
| | Básico | Profissional | Premium |
|---|---|---|---|
| Preço referência do concorrente | R$27 | R$57 | R$97 |
| Grupos de disparo | 3 | 10 | ilimitado |
| Marketplaces | 3 | 4 | todos |
| Disparos/dia | 50 | ilimitado | ilimitado |
| Intervalo mínimo | 1h | 15 min | 15 min |
| Transmissão, Monitoramento | — | ✓ | ✓ |
| IA de copies | — | 500/mês | 2.000/mês |
| Links, Páginas Ponte, Meta Ads, Campanhas, Business | — | — | ✓ |
FAQ. Preço e limites são configuráveis na tabela `plans` (não fixos no código).
[20/10] O concorrente agora tem **Mensal / Trimestral / Anual (-20%)**. Trimestral: Básico R$ 65 (R$ 21,67/mês), Profissional R$ 137 (R$ 45,67/mês), Premium R$ 233 (R$ 77,67/mês). Monitoramento conta "1 grupo ativo" no Profissional e no Premium. O **teste gratuito** de 7 dias limita a **1 loja e 1 grupo de disparo**. Mudança de plano ainda é manual pelo suporte (gateway não integrado). Referência para a Fase 10, não decisão.
