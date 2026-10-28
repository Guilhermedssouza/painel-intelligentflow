# Conectar o Telegram

O Telegram posta por um **bot** que você cria. O painel precisa do token desse bot.

## Criar o bot

1. No Telegram, abra uma conversa com o @BotFather.
2. Envie `/newbot` e siga as perguntas (nome e usuário do bot).
3. O BotFather devolve o **token**. Guarde-o: ele é a senha do bot.

## Conectar no painel

1. Abra **Canais** e, no card do Telegram, cole o token em **Token do bot**.
2. Clique em **Conectar**. O painel confere o token antes de salvar.

## Colocar o bot no seu canal ou grupo

1. No Telegram, abra o canal ou grupo onde as ofertas vão sair.
2. Adicione o bot como **administrador**, com permissão de publicar mensagens.
3. No painel, em **Canais**, adicione o destino pelo `@canal` (ou pelo `chat_id`).
4. Clique em **Enviar mensagem de teste** no destino. O selo "Admin" ao lado do destino confirma que o bot é administrador.

> Se o bot não for administrador, o Telegram recusa as mensagens e o envio falha.
