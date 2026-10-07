# Deploy do worker na VPS (Hostinger, Ubuntu 24.04)

Passo a passo para colocar o worker no ar em `https://api.intelligentflow.app.br`.
Um comando por passo. Copie e cole **uma linha de cada vez** no terminal da VPS e confira o resultado antes de seguir.

Como fica:
- O worker roda num contêiner Docker chamado **`if-worker`**, na porta 3000, **sem abrir porta nenhuma no servidor**.
- Quem recebe o tráfego da internet é o **Nginx Proxy Manager** que já existe na VPS (contêiner `npm`, portas 80/443/81). Ele encaminha `api.intelligentflow.app.br` para `if-worker:3000` pela rede Docker `npm_default` e cuida do HTTPS (Let's Encrypt).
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

Uso de memória (limite: 512 MB):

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

## Problemas comuns

| Sintoma | Causa provável |
|---|---|
| `if-worker` em `Restarting` | `.env` incompleto ou `CREDENTIALS_KEY` com tamanho errado: o log diz qual |
| `502 Bad Gateway` no `/health` | worker fora da rede `npm_default`, ou Forward Hostname diferente de `if-worker` |
| Erro de certificado no Proxy Manager | DNS do `api` ainda não aponta para a VPS, ou Cloudflare com nuvem laranja |
| Painel diz "Não consegui falar com o worker" | worker parado, ou `VITE_WORKER_URL` errado no Netlify |
| Grupos não aparecem sozinhos no painel | o bot já era admin antes de conectar: remova e adicione de novo, ou use "Adicionar por @canal ou chat_id" |
