# Conectar o Mercado Livre

O Mercado Livre é diferente das outras lojas: não há chave permanente. O painel usa a sessão do seu navegador logado como afiliado, e ela **expira**. O painel testa todo dia e avisa quando precisar colar de novo.

> O Mercado Livre é marcado como experimental: usa endereços internos que o Mercado Livre pode mudar sem aviso.

## Onde encontrar o cookie e o X-Csrf-Token

1. No navegador, entre no gerador de afiliados (mercadolivre.com.br/afiliados) com a sua conta de afiliado.
2. Abra as ferramentas do navegador (tecla F12) e vá na aba **Network** (Rede).
3. No gerador, cole o endereço de um produto e gere o link. Na aba Network, filtre por `createLink` e clique nessa chamada.
4. Em **Headers** e depois **Request Headers**, copie o valor inteiro de **Cookie** e o valor de **X-Csrf-Token**.
5. No IntelligentFlow, abra **Marketplaces**, configure o Mercado Livre, cole os dois valores e clique em **Testar e Salvar**.

> O X-Csrf-Token não é o cookie `_csrf`: é um valor diferente, que aparece no cabeçalho da mesma chamada.

## Como as ofertas do Mercado Livre saem

O preço do anúncio do Mercado Livre vem do marketplace e pode diferir do que aparece na página do produto. O Mercado Livre funciona assim:

- **Automático (padrão em grupo novo):** o que está pendente sai sozinho. Grupos criados antes continuam como estavam.
- **Semi-automático:** ligue **Mercado Livre: exigir aprovação** no grupo. As ofertas entram como pendentes, você confere o preço na tela **Produção** e aprova. Só o que foi aprovado sai.
- Ofertas de **catálogo** mostram "confira o preço" e um botão **Abrir anúncio**.

Para conferir o preço na própria página do produto, use a [Extensão do Chrome](/ajuda/extensao-do-chrome).

## Quando o cookie expirar

O painel avisa em **Avisos** ("sessão expirada"). Repita os passos acima e salve de novo.
