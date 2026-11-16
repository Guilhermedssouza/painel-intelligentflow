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

## O que NÃO existe de propósito
- **Limite por plano no worker.** Hoje nenhum plano limita grupos, lojas ou disparos (Fase 10). "Cortesia" e "Teste" se comportam igual na prática, mudando só o que a interface mostra.
- **Cadastro público.** Continua desligado no Supabase (`Allow new users to sign up`). Só ligue depois da Fase 10.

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
