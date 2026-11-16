// "O que é esta página?": explicação curta de cada tela do painel (o que é, para que serve e um exemplo).
// Texto nosso. Mantenha curto: 1–2 frases por campo. `aviso` = recurso que ainda não está pronto.

export interface Explicacao {
  oQueE: string;
  paraQueServe: string;
  exemplo: string;
  aviso?: string;
}

export const EXPLICACOES = {
  dashboard: {
    oQueE: 'O resumo do dia: quantas ofertas saíram, quantas estão na fila, falhas e o gráfico dos últimos 7 dias.',
    paraQueServe: 'Bater o olho e saber se está tudo funcionando, sem abrir cada tela.',
    exemplo: 'Abriu de manhã e viu "Enviados hoje: 0" às 11h? Algo travou: veja os Avisos.',
  },
  marketplaces: {
    oQueE: 'Onde você conecta as lojas (AliExpress, Shopee, Mercado Livre) com os seus dados de afiliado.',
    paraQueServe: 'Sem loja conectada, o sistema não acha ofertas. Com ela, todo link já sai com a sua comissão.',
    exemplo: 'Você conecta a Shopee com o seu AppID e o Secret: a partir daí, toda oferta da Shopee postada leva o seu link de afiliado.',
  },
  canais: {
    oQueE: 'Onde você liga o Telegram (por um bot) e o WhatsApp (pelo QR code do número que vai postar).',
    paraQueServe: 'É por aqui que as ofertas saem. Os grupos e canais aparecem aqui depois de conectar.',
    exemplo: 'Você cria um bot no @BotFather, cola o token, coloca o bot como admin do seu canal e ele já pode postar lá.',
  },
  grupos: {
    oQueE: 'Um "grupo de disparo" é uma regra: de quais lojas buscar, quais filtros usar, como a mensagem fica e para onde enviar.',
    paraQueServe: 'Separar públicos e temas diferentes, cada um com o seu filtro e o seu limite por dia.',
    exemplo: 'Grupo "Casa e Cozinha": Shopee e Mercado Livre, desconto a partir de 30%, palavras "panela, airfryer", envia para o canal do Telegram e para um grupo de WhatsApp, até 20 por dia.',
  },
  produtos: {
    oQueE: 'Busca de ofertas na hora, usando os filtros de um grupo, e a fila do que está esperando para sair.',
    paraQueServe: 'Achar ofertas de um tema específico sem esperar a automação e escolher o que entra na fila.',
    exemplo: 'Você busca "fone bluetooth" no grupo Eletrônicos, marca os 3 melhores e manda para a fila.',
  },
  producao: {
    oQueE: 'Os próximos itens de cada grupo, mostrados exatamente como vão sair no Telegram e no WhatsApp.',
    paraQueServe: 'Revisar antes de postar: aprovar, editar o texto, pular ou mudar a ordem.',
    exemplo: 'Uma oferta de catálogo do Mercado Livre aparece com "confira o preço": você abre o anúncio, confere e aprova. Uma oferta relâmpago você põe em "Enviar primeiro".',
  },
  automacoes: {
    oQueE: 'O robô que trabalha sozinho: em cada rodada busca ofertas novas e posta algumas em cada canal.',
    paraQueServe: 'Manter os grupos ativos o dia todo sem você precisar postar, respeitando horários e limites para não queimar o número.',
    exemplo: 'Das 8h às 22h, a cada 30 minutos, até 3 ofertas por canal. Fora desse horário nada sai.',
  },
  convite: {
    oQueE: 'Uma mensagem com o link de convite do grupo, enviada nos horários que você marcar.',
    paraQueServe: 'Incentivar quem já está no grupo a chamar mais gente. O link é pego na hora, então nunca fica velho.',
    exemplo: 'Todo dia às 12h e às 19h: "Chama a galera! Entra no nosso grupo de ofertas: {link}". O número do bot precisa ser admin do grupo.',
  },
  disparar: {
    oQueE: 'Envio manual de um produto específico: você cola o endereço da página do produto e escolhe os grupos.',
    paraQueServe: 'Postar na hora uma oferta que você achou sozinho, sem depender da busca automática.',
    exemplo: 'Achou uma air fryer com 50% na Shopee: cola o endereço, coloca um cupom, se tiver, e envia agora para o grupo Casa e Cozinha.',
  },
  transmissao: {
    oQueE: 'Uma mensagem de texto livre para todos os seus canais e grupos de uma vez, agora ou agendada.',
    paraQueServe: 'Avisos, recados e cupons que não são uma oferta de produto.',
    exemplo: '"⚡ Cupom FRETEGRATIS válido até as 23h!" para o Telegram e o WhatsApp de uma vez, às 20h.',
  },
  visaoBusiness: {
    oQueE: 'O painel que junta o gasto com anúncios e as entradas reais nos grupos para mostrar quanto custa cada membro novo.',
    paraQueServe: 'Saber se o anúncio está valendo a pena e qual campanha traz gente mais barata.',
    exemplo: 'Gastou R$ 100 no Instagram e entraram 200 pessoas no grupo: R$ 0,50 por entrada.',
    aviso: 'Ainda não disponível: depende da conexão com o Meta Ads.',
  },
  links: {
    oQueE: 'Um link curto seu (go.intelligentflow.app.br/seu-nome) que leva para o seu grupo ou canal e conta os cliques.',
    paraQueServe: 'Divulgar um endereço fácil e bonito, saber de onde vêm as pessoas e trocar o destino sem mudar o link divulgado.',
    exemplo: 'Na bio do Instagram você usa go.intelligentflow.app.br/ofertas?utm_source=instagram e no TikTok ?utm_source=tiktok. Na tela você vê qual rede trouxe mais cliques.',
  },
  paginasPonte: {
    oQueE: 'Uma página que aparece antes de a pessoa entrar no grupo, com título, texto, imagem e um botão "Entrar no grupo".',
    paraQueServe: 'Convencer melhor quem vem de anúncio e medir as visitas com o pixel do Meta ou o Google Analytics.',
    exemplo: 'O anúncio leva para uma página "Grupo VIP de ofertas: promoções todo dia" com a foto do grupo. Quem clica no botão entra no WhatsApp.',
  },
  metaAds: {
    oQueE: 'A conexão com a sua conta de anúncios do Facebook e Instagram.',
    paraQueServe: 'Trazer o gasto diário dos anúncios para o painel e comparar com as entradas reais nos grupos.',
    exemplo: 'Você conecta a conta e o painel mostra quanto cada campanha gastou por dia.',
    aviso: 'Ainda não disponível: precisa de um app aprovado pela Meta.',
  },
  campanhas: {
    oQueE: 'Um jeito de juntar, num período, o gasto com anúncio que você digita, as visitas de um link inteligente e as entradas dos grupos de WhatsApp.',
    paraQueServe: 'Ter uma estimativa de quanto custa cada pessoa que entra no grupo enquanto o anúncio roda.',
    exemplo: 'A campanha "Black Friday" usa o link /bf e o grupo Ofertas BR, de 20 a 27/11. Você lança R$ 100 de gasto, entraram 200 pessoas no grupo nesses dias: cerca de R$ 0,50 por entrada.',
    aviso: 'É estimativa, não medição: o WhatsApp não informa por onde a pessoa chegou, então toda entrada do grupo no período é contada, venha do anúncio ou não.',
  },
  monitoramento: {
    oQueE: 'Entradas, saídas e crescimento de cada grupo de WhatsApp, dia a dia.',
    paraQueServe: 'Ver se o grupo está crescendo e se o volume de ofertas está espantando gente.',
    exemplo: 'No sábado você postou 40 ofertas e saíram 15 pessoas; na terça, com 15 ofertas, saíram 2. Sinal de que 40 por dia é demais.',
  },
  historico: {
    oQueE: 'Tudo o que já foi enviado, um envio por linha, com o status e o motivo quando falhou.',
    paraQueServe: 'Conferir o que saiu, quando, para onde e de onde veio (automação, disparo manual ou busca).',
    exemplo: 'Uma oferta não apareceu no WhatsApp? Filtre por "Falhou" e veja o motivo, como "número desconectado".',
  },
  avisos: {
    oQueE: 'Alertas automáticos quando algo precisa da sua atenção, com um botão para resolver.',
    paraQueServe: 'Descobrir o problema antes de os grupos ficarem parados.',
    exemplo: '"WhatsApp desconectado" com o botão "Reconectar", ou "3 ofertas esperando sua aprovação".',
  },
  configuracoes: {
    oQueE: 'O seu plano, o seu perfil e a senha da conta.',
    paraQueServe: 'Ver o uso em relação ao limite do plano e manter a conta segura.',
    exemplo: 'Trocar a senha ou ver quantos grupos de disparo você ainda pode criar.',
  },
  extensao: {
    oQueE: 'Uma extensão do Chrome que manda o produto da página que você está vendo direto para a fila.',
    paraQueServe: 'Postar um produto que você mesmo achou navegando (Mercado Livre, Shopee e AliExpress), com o preço que aparece na página, sem copiar e colar.',
    exemplo: 'Você está num produto do Mercado Livre com preço bom, clica no ícone IF, marca o grupo e clica em "Enviar agora": o post sai com o preço da página e o seu link de afiliado.',
  },
} satisfies Record<string, Explicacao>;

export type ChaveExplicacao = keyof typeof EXPLICACOES;
