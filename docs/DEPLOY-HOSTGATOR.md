# Painel na Hostgator (painel.intelligentflow.app.br)

> **Decisão de 28/10/2026:** o endereço em uso é `https://intelligentflow.apponline.app.br` (o dono optou por mantê-lo). O `painel.intelligentflow.app.br` continua liberado (DNS, CORS, Supabase) como reserva. Risco aceito: `apponline.app.br` não é um domínio do dono; se mudar ou sair do ar, painel e links dos anúncios caem. Supabase: Site URL = `https://intelligentflow.apponline.app.br`; Redirect URLs com os dois endereços + localhost.

O painel é um site estático (Vite). Na Hostgator ele roda como arquivos comuns; o worker, o Supabase e o WhatsApp continuam onde estão (VPS e Supabase). **Nada do worker muda de lugar.**

Criado em 28/10/2026 porque o Netlify pausou os deploys de produção por falta de créditos. O que foi testado e o que não foi está no fim.

## 1. Subdomínio, DNS e SSL
1. cPanel da Hostgator → **Domínios / Subdomínios** → criar `painel.intelligentflow.app.br`. Anote a pasta que o cPanel criar (ex.: `public_html/painel`).
2. O DNS do domínio está no **Registro.br** (é lá que estão `go` e `api`, que apontam para a VPS). Crie lá **um registro A** `painel` apontando para o **IP do servidor da Hostgator** (cPanel → coluna da direita, "Endereço IP compartilhado"). **Não mexa** nos registros `go` e `api`.
3. Quando o DNS propagar, cPanel → **SSL/TLS Status** → rodar o **AutoSSL** para o subdomínio. Sem https o login e a extensão não funcionam.

## 2. Gerar os arquivos (`painel-hostgator.zip`)
O ZIP já sai com o `.htaccess` (rotas do React, https, cabeçalhos) e com a extensão do Chrome montada com o endereço novo.

Variáveis (em `apps/web/.env.local`, que não vai para o Git):
```
VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...   # a publishable (pública); NUNCA a secret
VITE_WORKER_URL=https://api.intelligentflow.app.br
VITE_PAINEL_URL=https://painel.intelligentflow.app.br
# opcional: VITE_SUPORTE_WHATSAPP=24999512371 (sem ele vale o número da empresa)
```
Comandos (Node 20+ e pnpm 10):
```
pnpm install
pnpm build:hostgator
```
Resultado: `painel-hostgator.zip` na raiz do repositório.

## 3. Subir
1. cPanel → **Gerenciador de Arquivos** → entre na pasta do subdomínio → ligue **Mostrar arquivos ocultos** (Configurações, canto superior direito).
2. **Upload** do `painel-hostgator.zip` → clique nele → **Extract** na própria pasta.
3. Confirme que `index.html`, `assets/`, `extensao/` e **`.htaccess`** estão na pasta (não numa subpasta). Apague o ZIP.

## 4. Supabase (login e "Esqueci minha senha")
Supabase → **Authentication → URL Configuration**:
- **Site URL:** `https://painel.intelligentflow.app.br`
- **Redirect URLs:** acrescente `https://painel.intelligentflow.app.br/**` (deixe o do Netlify até desligar o Netlify).

Sem isso, o link do e-mail de recuperar senha leva para o endereço antigo.

## 5. Worker na VPS
A partir deste PR o worker já libera `https://painel.intelligentflow.app.br` no CORS por padrão. Duas situações:
- **Antes do deploy do worker novo:** se a VPS tiver `CORS_ORIGINS` no `.env`, acrescente o endereço novo à lista e reinicie o worker. Se não tiver, o painel novo não consegue chamar o worker até o deploy.
- **Depois do deploy do worker novo** (`~/if-commit-antes-...` como sempre): nada a fazer. O destino de Link Inteligente para o painel novo também só passa a valer depois desse deploy.

## 6. Extensão do Chrome
O ZIP da extensão tem o endereço do painel embutido. Depois que o painel novo estiver no ar: em `https://painel.intelligentflow.app.br/extensao` baixe de novo, remova a extensão antiga em `chrome://extensions` e carregue a nova pasta.

## 7. Roteiro de conferência (no navegador, no endereço novo)
1. `https://painel.intelligentflow.app.br` abre e `http://` redireciona para `https://`.
2. Entrar com e-mail e senha.
3. Apertar **F5** em `/grupos` e em `/ajuda/conectar-telegram`: continua na tela (não dá 404).
4. **Esqueci minha senha**: o e-mail chega e o link volta para o endereço novo.
5. **Canais**: o WhatsApp mostra o estado e o painel consegue falar com o worker (sem erro de CORS no console, F12).
6. `/extensao`: o botão baixa o ZIP; instalar, entrar e **Colocar na fila** um produto (só no grupo "Teste promo").
7. Menu: "Dicas e tutoriais" abre a Central de ajuda e o card de suporte abre o WhatsApp.

## O que foi testado e o que não foi (28/10/2026)
**Testado** (Apache 2.4 real no ambiente de desenvolvimento, build com as variáveis acima, Chromium com Supabase simulado): rotas internas e F5, redirecionamento para https, cabeçalhos de segurança, cache do `index.html` e dos `assets`, 404 de arquivo inexistente em `/assets`, ZIP da extensão baixando, Central de ajuda e menu, celular sem rolagem horizontal.
**Não testado** (precisa de você): o servidor, o DNS e o SSL da Hostgator; login real e e-mail de recuperação no Supabase; o worker real respondendo ao endereço novo (CORS ao vivo); a extensão instalada no seu Chrome apontando para o endereço novo. Se o seu plano não tiver `mod_rewrite` ou `mod_headers` ativos, o `.htaccess` é ignorado sem erro: nesse caso F5 em rota interna dá 404 e os cabeçalhos não saem. Peça ao suporte da Hostgator para ativar.
