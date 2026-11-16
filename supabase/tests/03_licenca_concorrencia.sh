#!/usr/bin/env bash
# Resgate duplo simultâneo com DUAS sessões reais do Postgres (item 4a, critério B4).
# O worker resgata com um único UPDATE condicional; aqui se prova que o Postgres deixa passar exatamente UMA das duas.
# Roda no banco local do README (nunca no Supabase de produção): grava e apaga linhas de teste em license_keys.
#   PGHOST=/tmp PGPORT=54329 PGUSER=postgres PGDATABASE=rls_teste bash supabase/tests/03_licenca_concorrencia.sh
set -euo pipefail
PSQL=(psql -X -q -t -A -v ON_ERROR_STOP=1)
RODADAS=${RODADAS:-40}

SQL_RESGATE="update public.license_keys set redeemed_at = now() where key_hash = :'h' and redeemed_at is null and revoked_at is null returning id;"
SQL_REVOGA="update public.license_keys set revoked_at = now() where key_hash = :'h' and redeemed_at is null and revoked_at is null returning id;"

# psql -c não interpola :'h'; por isso o SQL entra por stdin. $1 = hash (64 hex), $2 = SQL.
rodar() { printf '%s\n' "$2" | "${PSQL[@]}" -v h="$1"; }
nova() {
  rodar "$1" "insert into public.license_keys (key_hash, plan_id, days, label, redeemable_until) values (:'h', 'basico', 30, 'teste de concorrência', '2099-01-01');" >/dev/null
}
linhas() { grep -c . "$1" || true; }
limpar() { "${PSQL[@]}" -c "delete from public.license_keys where label = 'teste de concorrência';" >/dev/null; }
trap limpar EXIT
limpar

falhas=0
# 1) Duas sessões soltas ao mesmo tempo, várias vezes: exatamente uma ganha em cada rodada.
for i in $(seq 1 "$RODADAS"); do
  h=$(printf '%064x' "$i")
  nova "$h"
  a=$(mktemp); b=$(mktemp)
  rodar "$h" "$SQL_RESGATE" >"$a" & p1=$!
  rodar "$h" "$SQL_RESGATE" >"$b" & p2=$!
  wait $p1 $p2
  total=$(( $(linhas "$a") + $(linhas "$b") ))
  [ "$total" -eq 1 ] || { echo "FALHOU rodada $i: $total sessões resgataram a mesma licença"; falhas=$((falhas+1)); }
  rm -f "$a" "$b"
done

# 2) Determinístico: a primeira sessão segura a transação aberta com a linha travada; a segunda chega no meio.
h=$(printf '%064x' 9001); nova "$h"
a=$(mktemp); b=$(mktemp)
( printf "begin;\n%s\nselect pg_sleep(2);\ncommit;\n" "${SQL_RESGATE//:\'h\'/\'$h\'}" | "${PSQL[@]}" ) >"$a" & p1=$!
sleep 0.7
rodar "$h" "$SQL_RESGATE" >"$b" & p2=$!
wait $p1 $p2
total=$(( $(grep -c -E '^[0-9a-f-]{36}$' "$a" || true) + $(linhas "$b") ))
[ "$total" -eq 1 ] || { echo "FALHOU (travada): $total sessões resgataram a mesma licença"; falhas=$((falhas+1)); }
rm -f "$a" "$b"

# 3) Resgatar x revogar ao mesmo tempo: um só ganha (a licença não pode terminar usada E revogada).
for i in $(seq 1 "$RODADAS"); do
  h=$(printf '%064x' $((5000 + i))); nova "$h"
  a=$(mktemp); b=$(mktemp)
  rodar "$h" "$SQL_RESGATE" >"$a" & p1=$!
  rodar "$h" "$SQL_REVOGA" >"$b" & p2=$!
  wait $p1 $p2
  total=$(( $(linhas "$a") + $(linhas "$b") ))
  [ "$total" -eq 1 ] || { echo "FALHOU resgatar x revogar, rodada $i: $total ganharam"; falhas=$((falhas+1)); }
  rm -f "$a" "$b"
done

[ "$falhas" -eq 0 ] && echo "CONCORRÊNCIA OK — $RODADAS rodadas de resgate duplo, 1 travada e $RODADAS de resgatar x revogar: sempre exatamente um vencedor." || { echo "$falhas falha(s)"; exit 1; }
