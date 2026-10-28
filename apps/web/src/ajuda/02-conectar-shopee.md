# Conectar a Shopee

A Shopee usa uma chave permanente da API de afiliados: você cola o AppID e o Secret uma vez e não precisa renovar.

## Onde encontrar o AppID e o Secret

1. Entre em affiliate.shopee.com.br com a conta de afiliado.
2. Abra o menu **Open API**. Se ele não aparecer, peça acesso à Open API no próprio painel da Shopee; a Shopee aprova a conta.
3. Na página da Open API aparecem o **AppID** e o **Secret**. Copie os dois.

## Conectar no painel

1. No IntelligentFlow, abra **Marketplaces** e clique em **Configurar marketplace** no card da Shopee.
2. Cole o AppID e o Secret.
3. Clique em **Testar e Salvar**. O painel só salva se o teste passar; se falhar, mostra o motivo.

> Se você gerar um Secret novo no painel da Shopee, o antigo para de funcionar. Volte aqui e salve o novo.

Depois de salvar, o painel nunca mostra o segredo de volta: só "conectado" e a data do último teste.
