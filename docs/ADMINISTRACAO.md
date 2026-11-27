# Administração da plataforma (28/10/2026)

Serve para o dono criar a conta de outra pessoa (ex.: um amigo que usa o painel sem pagar) e escolher o plano dela, sem abrir o cadastro público.

## Como funciona
- **Quem é administrador:** quem tem linha em `platform_admins`. É diferente de `account_members.role` (papel dentro de uma conta). Só o worker escreve nessa tabela; o navegador só lê a própria linha, para decidir se mostra o menu.
- **Onde fica:** menu "Plataforma → Administração" (`/admin`), só para administrador.
- **Criar conta:** o painel manda `{ nome, email, senha, plano }` ao worker (`POST /admin/contas`). O worker cria o usuário no Supabase Auth com o e-mail já confirmado (service_role, só no worker), o gatilho `handle_new_user` cria a conta, e o worker aplica o plano escolhido. A senha aparece uma vez na tela para o dono repassar; o worker não a devolve, não a loga e não a grava.
- **Trocar plano:** `POST /admin/contas/:id/plano`. Planos sem cobrança (`cortesia`, `basico`, `profissional`, `premium`) ficam sem `trial_ends_at`; voltar para `trial` dá 7 dias novos.
- **Plano Cortesia:** mesmos limites e recursos do Dono, mas o Dono continua só do administrador (o painel nunca oferece `owner`).
- **Registro:** cada criação e troca grava em `admin_log` (quem, qual conta, de qual plano para qual). Leitura só pelo SQL Editor do Supabase.

## Suspender e excluir (30/10/2026; fechado em 16/11/2026)
- **Suspender** (`POST /admin/contas/:id/suspensao`): grava `accounts.suspended_at`. O worker recusa todas as rotas da conta (403) e as automações dela não rodam. Desde a migration 0021 o banco também recusa: `private.is_member` devolve falso para conta suspensa, então o painel não lê nem escreve nada dela e mostra a tela "Conta suspensa". Os dados ficam; reativar devolve tudo na hora. O login no Supabase Auth não é bloqueado (a pessoa entra e vê só o aviso).
- **Excluir** (`POST /admin/contas/:id/excluir`, com o e-mail da conta digitado): o worker faz logout e apaga a instância do WhatsApp da conta na Evolution, depois apaga a conta (cascata) e os logins que só pertencem a ela. O resultado da Evolution fica em `admin_log.detail->'whatsapp'` (`apagada`, `nao_existia`, `falhou` com o erro, `sem_evolution`, `sem_instancia`). Se falhar, a conta é excluída do mesmo jeito e a tela avisa com o nome da instância: apague à mão (comando em `DEPLOY-VPS.md`, "Outros comandos úteis").
- Conta de administrador não é suspensa nem excluída por aqui.
- Conferir depois de uma exclusão:
```sql
select created_at, detail->'whatsapp' from admin_log where action = 'excluir_conta' order by created_at desc limit 5;
```

## Licenças de acesso e vencimento (item 4a, 16/11/2026)
Venda manual, sem cobrança automática: você vende por fora (WhatsApp), gera a licença aqui e manda ao cliente.
- **Gerar** (`POST /admin/licencas`): cliente (rótulo), plano (Básico, Profissional ou Premium), dias de acesso e até quando pode ser resgatada. A licença `IF-XXXXX-XXXXX-XXXXX-XXXXX` aparece **uma vez**, na tela; o banco guarda só o HMAC-SHA256 (chave `LICENSE_HMAC_KEY` do `.env` da VPS). Perdeu a licença: gere outra e revogue a antiga.
- **Cliente novo:** cola a licença em `/cadastro` com e-mail, senha e aceite dos termos. O worker cria a conta (o cadastro público do Supabase continua desligado) e o plano vale por `hoje + dias`.
- **Renovar:** o cliente cola a nova licença na faixa do painel ou na tela "Assinatura vencida". Licença do **mesmo plano** da conta: vencimento no futuro soma os dias a ele; já venceu, soma a partir de hoje. Licença de **outro plano** só vale depois que o vencimento passou (o dia do vencimento ainda é de acesso): antes disso o painel recusa com "Você ainda tem o plano X ativo até DD/MM. Use esta licença depois dessa data." e a licença **não é gasta**. Depois do vencimento (carência ou bloqueio), a licença de qualquer plano vale, conta a partir de hoje e troca o plano. Para subir de plano no meio do período, o dono ajusta o plano e o vencimento à mão na Administração. Conta sem vencimento (plano interno `trial`, que só existe em conta antiga ou criada por você: não há teste grátis para o cliente) aceita qualquer plano. Conta Dono ou Cortesia recusa sempre.
- **Estados:** até o vencimento, ativa; até 7 dias depois, carência (tudo funciona, faixa com os dias que faltam); depois disso, bloqueada (o painel só mostra "Assinatura vencida", o worker recusa as rotas, e nada é enviado nem agendado). Os dados ficam. Tudo em horário de Brasília.
- **Listar:** situação (disponível, usada, revogada, expirada) e quem usou (conta e e-mail). **Revogar** só vale para licença que ninguém usou.
- **Vencimento à mão** (`POST /admin/contas/:id/vencimento`, botão "Vencimento" na lista de contas): data ou vazio (sem prazo). Não vale para contas Dono, Cortesia e de administrador.
- **Conta sem vencimento nunca vence**, inclusive as que já existiam antes da migration 0025. Quem já paga precisa ter a data ajustada aqui.
- **Registro:** `admin_log` guarda `gerar_licenca`, `revogar_licenca`, `resgatar_licenca` (cadastro e renovação) e `ajustar_vencimento`, com o id da licença e nunca o texto dela.
- **Licença presa** (o worker caiu depois de reivindicar e antes de criar a conta; aparece "Usada" sem conta, e o cliente não conseguiu entrar): confira que a conta não existe e libere.
```sql
-- só depois de conferir que NÃO existe conta para esse e-mail
update license_keys set redeemed_at = null, redeemed_account_id = null
where id = 'ID-DA-LICENCA' and redeemed_account_id is null;
```
- **Ver o que foi resgatado** (não mostra licença nem hash):
```sql
select l.label, l.plan_id, l.days, l.redeemed_at, a.name, a.plan_expires_on
from license_keys l left join accounts a on a.id = l.redeemed_account_id
order by l.created_at desc limit 20;
```

## Trava do /admin com autenticador (`ADMIN_EXIGE_AAL2`, 27/11/2026)
- **O que faz:** com a variável ligada, toda rota `/admin` do worker só aceita sessão `aal2` (senha + código de 6 números do aplicativo autenticador). Sessão só com senha (`aal1`) recebe 403 com `mfa_necessario`, e o painel pede o código na própria página `/admin`. O login não muda: o código nunca é pedido lá.
- **Como o worker decide:** o `aal` é a claim do **mesmo token** que o `exigirConta` já validou com `auth.getUser` (`apps/worker/src/sessao.ts`). Token forjado ou expirado dá 401 antes de qualquer leitura da claim. Quem não é administrador continua com o 403 de sempre, sem pista do MFA.
- **Cadastro:** Configurações → "Autenticador da Administração" (só aparece para administrador). Lê o QR Code, confirma com o código; remover também pede o código. Usa o MFA nativo do Supabase Auth (TOTP): **sem migration**. O TOTP precisa estar habilitado no projeto (Authentication → Sign In / Providers → Multi-Factor).
- **Flag:** `ADMIN_EXIGE_AAL2` no `.env` da VPS. Vazia ou `0` = desligada (padrão). `1` = ligada. Mudou, recrie o worker.
- **Risco de se trancar:** com a flag ligada e sem o aplicativo (celular perdido, fator removido) o `/admin` não abre. O resto do painel, os disparos e as automações não dependem disso. Saída: Configurações (não exige código para cadastrar um fator novo se não houver nenhum); se o fator antigo ainda existe e o celular sumiu, esvazie a flag e recrie o worker, ou apague o fator no Supabase (Authentication → Users → o usuário → Factors).
- **Rollout:** (1) merge e deploy com a flag desligada; (2) cadastrar o autenticador na tela nova; (3) testar o `/admin` com o código (com a flag desligada o painel mostra um cartão opcional "Confirmar com o autenticador"); (4) só então ligar a flag e recriar o worker. **Rollback:** deixar a flag vazia e recriar o worker.

## O que NÃO existe de propósito
- **Limite por plano no worker.** Hoje nenhum plano limita grupos, lojas ou disparos (Fase 10). "Cortesia" e "Teste" se comportam igual na prática, mudando só o que a interface mostra.
- **Cadastro público.** Continua desligado no Supabase (`Allow new users to sign up`). O cadastro por licença usa a API de administração do Supabase, não o cadastro público. Cobrança automática (Mercado Pago) é o item 4b.

## Operação
Aplicar a migration `0017_administracao.sql` (SQL Editor do Supabase) e atualizar o worker (`git pull` + `docker compose … up -d --build`). Conferir:
```sql
select * from platform_admins;         -- tem que listar o dono
select id, name from plans where id = 'cortesia';
```

Adicionar outro administrador (raro; ele passa a ver todas as contas):
```sql
insert into platform_admins (user_id) select id from auth.users where email = 'EMAIL@exemplo.com';
```
Tirar:
```sql
delete from platform_admins where user_id = (select id from auth.users where email = 'EMAIL@exemplo.com');
```

## Riscos conhecidos
- Quem for administrador enxerga e-mail e plano de todas as contas, e pode criar usuários. Mantenha a lista curta.
- O worker e a VPS são compartilhados entre as contas. Muitas contas ativas pesam na coleta e nos envios.
