# Deploy do worker na VPS (Hostinger, Ubuntu 24.04)

Passo a passo para colocar o worker no ar em `https://api.intelligentflow.app.br`.
Um comando por passo. Copie e cole **uma linha de cada vez** no terminal da VPS e confira o resultado antes de seguir.

Como fica:
- O worker roda num contêiner Docker chamado **`if-worker`**, na porta 3000, **sem abrir porta nenhuma no servidor**.
- Quem recebe o tráfego da internet é o **Nginx Proxy Manager** que já existe na VPS (contêiner `npm`, portas 80/443/81). Ele encaminha `api.intelligentflow.app.br` para `if-worker:3000` pela rede Docker `npm_default` e cuida do HTTPS (Let's Encrypt).
- WhatsApp (Fase 2 parte B): a Evolution API (`if-evolution`) com Postgres (`if-evolution-postgres`) e Redis (`if-evolution-redis`) próprios, numa rede só deles com o worker (`if_internal`). **Sem porta, sem domínio, sem Proxy Host**: só o worker fala com ela. Passo a passo na seção 10.
- Nada aqui mexe nos outros contêineres (n8n-principal, n8n-jose-roberto, n8n-cheirodemata, browserless, portainer, n8n-sandbox-*).

---

## 0. DNS (uma vez, antes de tudo)

No painel onde o domínio `intelligentflow.app.br` é gerenciado (registro.br, Hostinger ou Cloudflare), crie:

| Tipo | Nome | Valor |
|---|---|---|
| A | `api` | IP da VPS |

Se usar Cloudflare, deixe a nuvem **cinza** (só DNS) por enquanto, senão o Let's Encrypt do Proxy Manager pode falhar.

Para conferir (no seu computador ou na VPS), o comando abaixo deve mostrar o IP da VPS. Pode levar alguns minutos para propagar:

```bash
getent hosts api.intelligentflow.app.br
```

---

## 1. Entrar na VPS

No seu computador (troque `IP_DA_VPS`):

```bash
ssh root@IP_DA_VPS
```

Confere se o Docker Compose está instalado (deve mostrar uma versão `v2.x`):

```bash
docker compose version
```

Confere se a rede do Proxy Manager existe (deve aparecer uma linha com `npm_default`):

```bash
docker network ls --filter name=npm_default
```

Se não aparecer nada, descubra o nome da rede do Proxy Manager com o comando abaixo e me avise antes de seguir (o `docker-compose.yml` espera `npm_default`):

```bash
docker inspect npm --format '{{range $rede, $_ := .NetworkSettings.Networks}}{{$rede}} {{end}}'
```

---

## 2. Dar à VPS acesso só-leitura ao repositório (deploy key)

O repositório é privado. Uma "deploy key" deixa a VPS **baixar** o código, sem poder alterar nada no GitHub.

Cria um par de chaves só para isso (aperte Enter se perguntar algo):

```bash
ssh-keygen -t ed25519 -C "vps-intelligentflow" -f ~/.ssh/intelligentflow_deploy -N ""
```

Mostra a chave **pública** (a que vai para o GitHub):

```bash
cat ~/.ssh/intelligentflow_deploy.pub
```

No GitHub: repositório `painel-intelligentflow` → **Settings** → **Deploy keys** → **Add deploy key**:
- Title: `VPS Hostinger`
- Key: cole a linha inteira que começou com `ssh-ed25519`
- **Deixe DESMARCADO** "Allow write access"
- **Add key**

Ensina o SSH a usar essa chave para o GitHub (cola o bloco inteiro de uma vez; ele escreve 5 linhas no arquivo de configuração do SSH):

```bash
cat >> ~/.ssh/config <<'EOF'
Host github-intelligentflow
  HostName github.com
  User git
  IdentityFile ~/.ssh/intelligentflow_deploy
  IdentitiesOnly yes
EOF
```

Testa (na primeira vez pergunta "Are you sure you want to continue connecting?" → digite `yes`). Deve responder `Hi Guilhermedssouza/painel-intelligentflow! You've successfully authenticated...`:

```bash
ssh -T github-intelligentflow
```

---

## 3. Baixar o código

Baixa o repositório para a pasta `/opt/intelligentflow`:

```bash
git clone git@github-intelligentflow:Guilhermedssouza/painel-intelligentflow.git /opt/intelligentflow
```

Entra na pasta (todos os comandos daqui para frente são rodados dentro dela):

```bash
cd /opt/intelligentflow
```

> O clone pega a branch `main`. O worker da Fase 2 só está na `main` **depois que o PR for mergeado**.

---

## 4. Criar o arquivo de configuração (.env)

Copia o modelo:

```bash
cp deploy/vps/.env.example deploy/vps/.env
```

Gera a chave de criptografia das credenciais. **Copie o resultado** e guarde também no seu gerenciador de senhas (se perder essa chave, os tokens salvos não abrem mais e é preciso reconectar o bot):

```bash
openssl rand -base64 32
```

Abre o arquivo para editar:

```bash
nano deploy/vps/.env
```

Preencha:
- `SUPABASE_URL` → Supabase → Project Settings → API → Project URL
- `SUPABASE_SERVICE_ROLE_KEY` → mesma tela, chave **service_role** (secreta: só aqui, nunca no Netlify)
- `CREDENTIALS_KEY` → o resultado do `openssl` acima
- `PUBLIC_API_URL` → deixe `https://api.intelligentflow.app.br`

Salva e sai do nano: `Ctrl+O`, `Enter`, `Ctrl+X`.

Deixa o arquivo legível só pelo root:

```bash
chmod 600 deploy/vps/.env
```

---

## 5. Subir o worker

Constrói a imagem e sobe o contêiner `if-worker` (a primeira vez demora uns 2–4 minutos; usa ~1 GB de disco):

```bash
APP_VERSION=$(git rev-parse --short HEAD) docker compose -f deploy/vps/docker-compose.yml up -d --build
```

Confere se está de pé. Espere uns 30 segundos: a coluna STATUS deve mostrar `Up ... (healthy)`:

```bash
docker ps --filter name=if-worker
```

Testa o `/health` de dentro do contêiner (deve mostrar `{"ok":true,...}`):

```bash
docker exec if-worker node -e "fetch('http://127.0.0.1:3000/health').then(r=>r.text()).then(console.log)"
```

Se o STATUS mostrar `Restarting`, veja o motivo no log (passo 8). O mais comum é variável faltando no `.env`: o log diz qual.

---

## 6. Criar o Proxy Host no Nginx Proxy Manager

1. No navegador, abra `http://IP_DA_VPS:81` e entre no Proxy Manager.
2. **Hosts** → **Proxy Hosts** → **Add Proxy Host**.
3. Aba **Details**:
   - Domain Names: `api.intelligentflow.app.br` (digite e aperte Enter)
   - Scheme: `http`
   - Forward Hostname / IP: `if-worker`
   - Forward Port: `3000`
   - Cache Assets: desligado
   - Block Common Exploits: **ligado**
   - Websockets Support: **ligado**
4. Aba **SSL**:
   - SSL Certificate: **Request a new SSL Certificate**
   - **Force SSL**: ligado
   - HTTP/2 Support: ligado
   - Email: o seu
   - Marque "I Agree to the Let's Encrypt Terms of Service"
5. **Save**. Em alguns segundos o certificado é emitido (se der erro, confira o DNS do passo 0).

---

## 7. Testar pela internet

De qualquer lugar (VPS ou seu computador). Deve mostrar `{"ok":true,"servico":"intelligentflow-worker","versao":"<commit>",...}`:

```bash
curl https://api.intelligentflow.app.br/health
```

Se der `502 Bad Gateway`: o Proxy Manager não achou o `if-worker`. Confira o passo 1 (rede `npm_default`) e se o contêiner está `healthy` (passo 5).

---

## 8. Ver os logs

Mostra as últimas 100 linhas e continua mostrando as novas (para sair: `Ctrl+C`; o worker continua rodando):

```bash
docker logs -f --tail 100 if-worker
```

Uso de memória (limite do worker: 512 MB; Evolution na seção 10.12):

```bash
docker stats if-worker --no-stream
```

---

## 9. Atualizar (quando sair código novo na `main`)

Entra na pasta:

```bash
cd /opt/intelligentflow
```

Baixa o código novo:

```bash
git pull
```

Reconstrói e reinicia o worker (fica fora do ar só alguns segundos):

```bash
APP_VERSION=$(git rev-parse --short HEAD) docker compose -f deploy/vps/docker-compose.yml up -d --build
```

Confere se a versão no `/health` é o commit novo (compare com `git rev-parse --short HEAD`):

```bash
curl https://api.intelligentflow.app.br/health
```

De vez em quando, apaga imagens antigas que sobram das atualizações (libera disco; não mexe em contêiner rodando):

```bash
docker image prune -f
```

---

## 10. Ligar o WhatsApp (Evolution API v2.3.7) — Fase 2 parte B

Faça **depois** que o PR da parte B for mergeado na `main`. O número de WhatsApp não é necessário para estes passos; ele só entra no fim (seção 11). Durante o passo 10.7 o worker reinicia (alguns segundos sem Telegram).

**10.1** Entra na pasta:

```bash
cd /opt/intelligentflow
```

**10.2** Anota o commit que está no ar agora (é para onde você volta se o Telegram quebrar). Guarda num arquivo e mostra na tela; copie também para algum lugar fora da VPS:

```bash
git rev-parse --short HEAD | tee ~/if-commit-antes-whatsapp.txt
```

**10.3** Confere a memória livre. A Evolution, o Postgres e o Redis somam até ~1,3 GB (limites 768 + 384 + 128 MB). A coluna `available` da linha `Mem:` deve ter pelo menos **1,5G**; se tiver menos, me avise antes de seguir:

```bash
free -h
```

**10.4** No Supabase → **SQL Editor**: cole e rode o conteúdo de `supabase/migrations/0005_whatsapp.sql` (do GitHub). Depois cole e rode `supabase/tests/02_testes_rls.sql`: deve terminar com `RLS OK`. Se a 0005 não for aplicada, o Telegram continua funcionando, mas o WhatsApp dá erro.

**10.5** Baixa o código novo:

```bash
git pull
```

**10.6** Gera a chave da Evolution e a senha do banco dela, direto no `.env` (cada comando acrescenta uma linha com um valor aleatório; rode **uma vez só** cada um):

```bash
echo "EVOLUTION_API_KEY=$(openssl rand -hex 32)" >> deploy/vps/.env
```

```bash
echo "EVOLUTION_DB_PASSWORD=$(openssl rand -hex 32)" >> deploy/vps/.env
```

Confere que cada nome aparece **uma** vez (deve mostrar 2 linhas, com valores):

```bash
grep -E '^EVOLUTION_(API_KEY|DB_PASSWORD)=' deploy/vps/.env
```

Guarde os dois valores no gerenciador de senhas. **Não troque a `EVOLUTION_DB_PASSWORD` depois** do primeiro "up": o Postgres já criado continua com a senha antiga e a Evolution para de subir (para trocar de verdade, tem que trocar dentro do banco antes).

**10.7** Sobe tudo (worker novo + Evolution + Postgres + Redis). A primeira vez baixa ~600 MB de imagens:

```bash
APP_VERSION=$(git rev-parse --short HEAD) docker compose -f deploy/vps/docker-compose.yml up -d --build
```

**10.8** Espera 1–2 minutos e confere: os 4 contêineres com `(healthy)`. A coluna PORTS **não** pode ter `0.0.0.0` em nenhum deles:

```bash
docker compose -f deploy/vps/docker-compose.yml ps
```

**10.9** O Telegram continua no ar? `/health` deve mostrar a versão nova (o commit do `git pull`):

```bash
curl https://api.intelligentflow.app.br/health
```

E no painel: **Canais → Telegram → Enviar mensagem de teste**. Tem que chegar no grupo.

**10.10** O worker alcança a Evolution? Deve mostrar `{"status":404,...,"The \"if-teste\" instance does not exist"}` (404 é o certo aqui: prova que a chave bateu e a Evolution respondeu):

```bash
docker exec if-worker node -e "fetch('http://evolution:8080/instance/connectionState/if-teste',{headers:{apikey:process.env.EVOLUTION_API_KEY}}).then(r=>r.text()).then(console.log)"
```

**10.11** A Evolution alcança o WhatsApp? Deve mostrar `200`:

```bash
docker exec if-evolution node -e "fetch('https://web.whatsapp.com/sw.js').then(r=>console.log(r.status)).catch(e=>console.log('SEM ACESSO:',e.message))"
```

**10.12** Uso de memória dos 4:

```bash
docker stats --no-stream if-worker if-evolution if-evolution-postgres if-evolution-redis
```

### Se o Telegram quebrar: voltar para o commit anotado

Volta o código para o commit do passo 10.2 e sobe o worker antigo; o `--remove-orphans` para a Evolution, o Postgres e o Redis (os dados deles ficam nos volumes):

```bash
cd /opt/intelligentflow && git checkout $(cat ~/if-commit-antes-whatsapp.txt) && APP_VERSION=$(git rev-parse --short HEAD) docker compose -f deploy/vps/docker-compose.yml up -d --build --remove-orphans
```

Confere: `curl https://api.intelligentflow.app.br/health` mostra o commit antigo. O repositório fica "parado" nesse commit; para voltar à `main` depois (quando eu corrigir):

```bash
git checkout main && git pull
```

### WhatsApp: problemas conhecidos de QR / pareamento na 2.3.x (pesquisado em 07/10/2026)

Issues abertas/fechadas da Evolution sobre isso: [#2437](https://github.com/EvolutionAPI/evolution-api/issues/2437) (guarda-chuva de QR/pareamento), [#2378](https://github.com/EvolutionAPI/evolution-api/issues/2378) ("Erro ao tentar gerar QRCode versão 2.3.7"), [#2335](https://github.com/EvolutionAPI/evolution-api/issues/2335) e [#2463](https://github.com/EvolutionAPI/evolution-api/issues/2463) (QR em loop, erros 515/408), [#2696](https://github.com/EvolutionAPI/evolution-api/issues/2696) (código de pareamento gerado mas o celular não vincula, aberta).

- **`CONFIG_SESSION_PHONE_VERSION` NÃO funciona na 2.3.7.** A doc e a #2437 ainda mandam usar, mas o código da 2.3.7 não lê essa variável (foi removida): a versão do WhatsApp Web é buscada sozinha a cada conexão em `https://web.whatsapp.com/sw.js`, e se falhar usa a versão embutida do Baileys. Não adianta colocar no `.env`. O que importa é o passo 10.11 dar `200`. A versão usada aparece no log:

  ```bash
  docker logs if-evolution 2>&1 | grep "Baileys version" | tail -1
  ```

- **Causa mais comum segundo a #2437**: falta de CPU/RAM quando o WhatsApp manda o histórico logo depois de ler o QR (erros 408/515, aparelho desconectado sozinho). O compose já desliga o que pesa: histórico, chats, contatos, etiquetas e mensagens não são gravados, e a instância é criada com `syncFullHistory: false`. Confira `docker stats` (passo 10.12) durante a leitura do QR.
- **Se o QR não aparecer ou ficar em loop** (nesta ordem):
  1. Passo 10.11 deu `200`? Se não, a VPS está sem saída para o WhatsApp (firewall/DNS).
  2. No painel: **Recriar instância** e leia o QR em até ~20 s.
  3. Contorno da #2437: tirar o Redis do caminho. No `deploy/vps/docker-compose.yml`, serviço `evolution`, troque `CACHE_REDIS_ENABLED: "true"` por `"false"` e `CACHE_LOCAL_ENABLED: "false"` por `"true"`, rode o comando do passo 10.7 e **Recriar instância** no painel. (Me avise se precisar: vira commit.)
- **Código por número gerado mas o celular não vincula** (#2696, aberta): use o **QR Code**.
- **"QR Code expirou" no painel**: a Evolution desiste depois de 30 QRs sem leitura (`QRCODE_LIMIT`). Gere outro.
- **Logs da Evolution** (só erros e avisos; o log nunca mostra a chave):

  ```bash
  docker logs --tail 100 if-evolution
  ```

## 11. No celular (quando o número de teste chegar)

1. Chip dedicado no celular, WhatsApp (ou WhatsApp Business) instalado e ativado com esse número.
2. No painel: **Canais → WhatsApp → aba QR Code → Gerar QR Code**.
3. No celular: WhatsApp → **⋮ / Configurações → Aparelhos conectados → Conectar aparelho** → aponte para o QR. (Alternativa: aba **Código por número** no painel, número com 55 + DDD, e no celular "Conectar com número de telefone".)
4. O painel muda sozinho para **CONECTADO** com o número. Clique em **Atualizar grupos**.
5. **Enviar mensagem de teste** em 1 grupo. Confira no WhatsApp.

## 12. Atualizar para a Fase 3 parte A (Marketplaces: AliExpress e Shopee)

Não tem variável nova nem migration nova (a tabela `marketplace_credentials` e a view `marketplace_status` já existem). A `CREDENTIALS_KEY` que já está no `.env` é a mesma usada para cifrar as credenciais das lojas.

**Pré-requisito: a seção 10 (até o 10.12) feita.** O `docker-compose.yml` da `main` já tem a Evolution e para com "defina EVOLUTION_API_KEY" se o passo 10.6 não foi feito. A seção 10 não precisa do número de WhatsApp. Se já fez, siga direto.

**12.1** Entra na pasta e baixa o código:

```bash
cd /opt/intelligentflow && git pull
```

**12.2** Reconstrói e reinicia (o worker fica fora do ar só alguns segundos; a Evolution já no ar não é recriada):

```bash
APP_VERSION=$(git rev-parse --short HEAD) docker compose -f deploy/vps/docker-compose.yml up -d --build
```

**12.3** Confere a versão (deve ser o commit do `git pull`):

```bash
curl https://api.intelligentflow.app.br/health
```

**12.4** O worker alcança as duas lojas? Cada linha deve mostrar um número de status HTTP (qualquer número serve; `SEM ACESSO` = firewall/DNS da VPS):

```bash
docker exec if-worker node -e "for (const u of ['https://api-sg.aliexpress.com/sync','https://open-api.affiliate.shopee.com.br/graphql']) fetch(u,{method:'POST'}).then(r=>console.log(u,r.status)).catch(e=>console.log(u,'SEM ACESSO:',e.message))"
```

**12.5** Logs das tentativas de credencial (nunca mostram segredo; só loja, conta e tipo de falha):

```bash
docker logs --tail 100 if-worker 2>&1 | grep marketplaces
```

## 13. Atualizar para a Fase 3 parte B (Grupos, Produtos, Enviar agora, Histórico)

Tem **uma migration nova (0006)** e nenhuma variável nova no `.env`. **A ordem importa: migration → worker → painel.**

**13.1 Migration (Supabase).** No Supabase: SQL Editor → New query → cole o conteúdo de `supabase/migrations/0006_grupos_fila_historico.sql` → Run. Ela renomeia `accept_without_original_price` para `accept_without_discount`, cria colunas novas em `queue_items` e `dispatches`, e fecha a escrita do navegador em `dispatch_groups`, `dispatch_group_destinations` e `queue_items` (agora só o worker escreve). Pode rodar mais de uma vez. Para conferir: New query → cole `supabase/tests/02_testes_rls.sql` → Run → tem que terminar com `RLS OK — todos os testes passaram`.

**13.2 Worker (VPS).**

```bash
cd /opt/intelligentflow && git pull
APP_VERSION=$(git rev-parse --short HEAD) docker compose -f deploy/vps/docker-compose.yml up -d --build
curl https://api.intelligentflow.app.br/health
```

O `health` tem que mostrar o commit novo. Ao subir, o worker marca como `falhou` ("envio interrompido (reinício do worker)") qualquer item que ficou preso em `enviando` há mais de 10 minutos.

**13.3 Painel (Netlify).** O deploy da `main` sai sozinho (nenhuma variável nova). Espere o deploy ficar "Published".

**13.4 Conferir os links e as lojas:**

- Marketplaces → AliExpress → **Testar busca** → cada oferta mostra o link e uma linha "Link curto: N caracteres (limite 100)". Tem que vir `s.click.aliexpress.com/e/_...` com menos de 100 caracteres. Se vier "Link LONGO", me diga: a troca é uma constante (`TIPO_LINK_ALIEXPRESS`).
- Marketplaces → Shopee → **Testar busca** com uma palavra comum (ex.: `fone`): os primeiros resultados devem ter muitas vendas (antes vinham com 0 a 2).

**13.5 Logs do envio (nunca mostram segredo):**

```bash
docker logs --tail 100 if-worker 2>&1 | grep -E "\[busca\]|\[envio\]"
```

## 14. Atualizar para a Fase 4 parte A (Automações por rodadas)

Tem **uma migration nova (0007)** e **uma variável nova (`DATABASE_URL`)**. A ordem importa: **migration → `.env` → worker → painel → desligar o n8n → ligar a automação.** (O worker novo grava colunas que só existem depois da 0007.)

**14.1 Migration (Supabase).** SQL Editor → New query → cole `supabase/migrations/0007_automacoes_rodadas.sql` → Run. Depois cole `supabase/tests/02_testes_rls.sql` → Run → tem que terminar com `RLS OK`. **Não** acrescente o schema `pgboss` em Project Settings → API → Exposed schemas (ele não pode aparecer na API).

**14.2 `DATABASE_URL` (Supabase → VPS).** No Supabase: botão **Connect** (topo) → **Session pooler** (porta **5432**; não use o "Transaction pooler", 6543) → copie a URI. Troque `[YOUR-PASSWORD]` pela senha do banco (se não lembrar: Project Settings → Database → Reset database password; isso não mexe na `service_role`). Na VPS:

```bash
cd /opt/intelligentflow && git pull && nano deploy/vps/.env
```

Acrescente uma linha (tudo numa linha só, com `?sslmode=no-verify` no fim):

```
DATABASE_URL=postgres://postgres.SEUPROJETO:SENHA@aws-0-REGIAO.pooler.supabase.com:5432/postgres?sslmode=no-verify
```

**14.3 Worker.**

```bash
APP_VERSION=$(git rev-parse --short HEAD) docker compose -f deploy/vps/docker-compose.yml up -d --build
```

```bash
docker logs --tail 50 if-worker 2>&1 | grep -E "agendador|pg-boss"
```

Tem que aparecer `[agendador] pg-boss no schema "pgboss": tick a cada minuto…`. Se aparecer `agendador EM MEMÓRIA`, a `DATABASE_URL` não foi lida (passo 14.2 + `up -d --force-recreate`); se aparecer `[agendador] não iniciou: …`, o motivo vem na mesma linha (senha errada, porta 6543, etc.). O Telegram e o envio manual seguem funcionando mesmo assim.

**14.4 Painel (Netlify).** O deploy da `main` sai sozinho (nenhuma variável nova). Espere "Published".

**14.5 Desligar o n8n** (decisão da Fase 4: o painel é a única fonte de posts no "Ofertas e Promoções BR"). No n8n: desative (toggle **Active**) o fluxo que posta no canal. Não precisa apagar nada.

**14.6 Primeira rodada em produção (roteiro).**
1. Grupos → edite o grupo do canal: confira keywords (vazio = selo "Geral"), "Desconto máx. informado pela loja" = 70, horários do grupo vazios (por enquanto) e o destino "Ofertas e Promoções BR".
2. Automações → **Nova automação** → o grupo → deixe 3h, 08:00–22:00, Telegram **3** por rodada para o primeiro teste, "Enviar no WhatsApp" **desligado**, ativa → Criar.
3. No card, clique **Rodar agora**. Em 3 a 6 minutos (2 a 3 min entre posts) devem chegar **3 posts** no canal.
4. **No canal**, confira em cada post: preço igual ao da loja ao clicar no link; Shopee **sem "De R$" e sem %**; sem a linha de imposto; link curto (AliExpress `s.click.aliexpress.com/e/_…`); nenhum produto repetido do que o n8n postou nos últimos 7 dias **só se** os envios do n8n não estão no Histórico (o dedupe só conhece o que o painel enviou — nos primeiros dias pode repetir algo que o n8n mandou).
5. **No Histórico**: 3 linhas "enviado" no destino do canal, com a hora espaçada de 1 a 3 min. **Em Automações**: "Última rodada" = 3 TG / 0 WA enviados, o motivo dos descartados nas notas, e "Ofertas e Promoções BR: 3 / 60 hoje".
6. Se tudo bater, edite a automação para Telegram **10** por rodada. A próxima rodada sai sozinha no horário mostrado em "Próxima rodada" (11h, 14h, 17h, 20h).
7. Logs, se algo parecer errado: `docker logs --tail 200 if-worker 2>&1 | grep -E "\[automacao\]|\[agendador\]|\[envio\]|\[shopee\]"`.

**Parar tudo na hora**: Automações → **Pausar todas as automações** (para inclusive a rodada que está rodando).

**Rodada presa depois de reiniciar o worker**: o worker fecha sozinho ao subir (status "Interrompida" na última rodada) e devolve os itens à fila.

## Outros comandos úteis

Reiniciar o worker sem reconstruir:

```bash
docker compose -f /opt/intelligentflow/deploy/vps/docker-compose.yml restart
```

Parar o worker (o site do painel continua no ar, mas conectar bot e mensagens de teste param):

```bash
docker compose -f /opt/intelligentflow/deploy/vps/docker-compose.yml down
```

Depois de mudar o `.env`, recrie o contêiner para ele ler de novo:

```bash
docker compose -f /opt/intelligentflow/deploy/vps/docker-compose.yml up -d --force-recreate
```

**Apagar à mão uma instância do WhatsApp** (só quando excluir uma conta em `/admin` avisar que a instância NÃO foi apagada; o nome vem no aviso e em `admin_log.detail->'whatsapp'`). Troque `if-XXXXXXXX` pelo nome. Resposta 404 = já não existe.

```bash
docker exec if-worker node -e "const n='if-XXXXXXXX',h={apikey:process.env.EVOLUTION_API_KEY};(async()=>{for(const a of ['logout','delete']){const r=await fetch('http://evolution:8080/instance/'+a+'/'+n,{method:'DELETE',headers:h});console.log(a,r.status)}})()"
```

## Problemas comuns

| Sintoma | Causa provável |
|---|---|
| `if-worker` em `Restarting` | `.env` incompleto ou `CREDENTIALS_KEY` com tamanho errado: o log diz qual |
| `502 Bad Gateway` no `/health` | worker fora da rede `npm_default`, ou Forward Hostname diferente de `if-worker` |
| Erro de certificado no Proxy Manager | DNS do `api` ainda não aponta para a VPS, ou Cloudflare com nuvem laranja |
| Painel diz "Não consegui falar com o worker" | worker parado, ou `VITE_WORKER_URL` errado no Netlify |
| Grupos não aparecem sozinhos no painel | o bot já era admin antes de conectar: remova e adicione de novo, ou use "Adicionar por @canal ou chat_id" |
| `docker compose` para com "defina EVOLUTION_API_KEY no deploy/vps/.env" | falta o passo 10.6. Nada foi alterado: o worker antigo segue no ar |
| `if-evolution` em `Restarting` | senha do Postgres trocada depois do primeiro "up", ou Postgres sem memória: veja `docker logs --tail 50 if-evolution` |
| Painel: "O WhatsApp ainda não foi configurado no worker" | `EVOLUTION_API_KEY` vazia no `.env` (passo 10.6) ou worker não recriado (passo 10.7) |
| Painel: "A Evolution API recusou a chave do worker" | `.env` editado depois de subir: rode o passo 10.7 de novo para os dois contêineres lerem a mesma chave |
| QR não aparece / em loop | ver "problemas conhecidos de QR" na seção 10 |
| Marketplaces: "Não consegui falar com o worker" ao clicar em Desconectar | worker antigo (sem `DELETE` no CORS): faça a seção 12 |
| Marketplaces: "A AliExpress/Shopee está inalcançável" | VPS sem saída para a loja: passo 12.4 |
| "Não consegui abrir a credencial salva (a chave do servidor mudou?)" | `CREDENTIALS_KEY` trocada no `.env`: configure a loja de novo no painel |
| Log: `agendador EM MEMÓRIA` | `DATABASE_URL` vazia ou contêiner não recriado (seção 14.2/14.3) |
| Log: `[agendador] não iniciou: … password authentication failed` | senha do banco errada na `DATABASE_URL` |
| Log: `[agendador] não iniciou` com `prepared statement` / `6543` | usou o Transaction pooler: troque para o Session pooler (porta 5432) |
| Automação ativa mas nada sai | fora da janela, "Pausar todas" ligado, teto do dia do destino batido ("x / teto hoje") ou máx./dia do grupo; a última rodada diz o motivo |

## 15. Fase 4B — migration 0008 e deploy

Ordem: **migration → worker.** (O worker novo funciona com ou sem a 0008, mas a migration é o que fecha o aviso do advisor.)

1. Supabase → SQL Editor → cole `supabase/migrations/0008_is_member_fora_da_api.sql` → Run. Depois `supabase/tests/02_testes_rls.sql` → Run → tem que terminar com `RLS OK`.
2. Confirme em Project Settings → API → Exposed schemas que **`private` não está na lista** (só `public` e `graphql_public`).
3. Deploy do worker como nas fases anteriores. **Não mexa no `.env`** (a `DATABASE_URL` continua com `?sslmode=no-verify`).


## 16. Licenças de acesso (item 4a) — migration 0025 e `LICENSE_HMAC_KEY`

**Ordem (importa): migration → `.env` → worker → painel.** Worker novo sem a 0025 derruba o painel inteiro: toda rota lê `accounts.plan_expires_on`.

1. Supabase → SQL Editor → cole `supabase/migrations/0025_licencas_acesso.sql` → Run. Depois `supabase/tests/02_testes_rls.sql` → Run → tem que terminar com `RLS OK`.
2. Na VPS, gere a chave do HMAC e coloque em `deploy/vps/.env` (guarde uma cópia fora da VPS; trocar a chave invalida as licenças ainda não usadas, não as contas):
```bash
openssl rand -hex 32
```
   `LICENSE_HMAC_KEY=<o resultado>`. Menos de 32 caracteres derruba o boot do worker com a explicação; vazio deixa só as licenças desligadas (as outras rotas seguem).
3. Atualize o worker como nas seções anteriores (`git pull` + `docker compose … up -d --build`). No log **não** pode aparecer `LICENSE_HMAC_KEY não definida`.
4. Publique o painel.
5. **Ajuste o vencimento de quem já paga** (Administração → Vencimento). Conta sem data nunca vence.
6. Conferir de ponta a ponta: gere uma licença de 1 dia, abra `/cadastro` numa janela anônima, crie a conta e confira `select * from terms_acceptances order by id desc limit 1;` (versão `2026-11-18`, que exige a migration 0029 aplicada). Depois, no SQL, `update accounts set plan_expires_on = current_date - 10 where id = '...'` mostra a tela "Assinatura vencida"; cole uma licença nova **do mesmo plano da conta** (ou de outro plano, já que a conta está vencida) e a tela some. Antes do vencimento, uma licença de **outro** plano é recusada com "Você ainda tem o plano X ativo até DD/MM…" e continua disponível.
7. O Nginx Proxy Manager precisa mandar `X-Real-IP` (já é o padrão) para o limite de tentativas por IP funcionar.
