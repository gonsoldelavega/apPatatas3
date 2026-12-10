#!/usr/bin/env bash
# Solo lectura: ingresos vivos de Cuentas desde 1-nov con su origen (auto = anotado al cobrar, manual = escrito a mano).
set -Eu
repository="${1:-${GITHUB_WORKSPACE:-}}"
environment_file="${HOME}/staging/repo/factupapa-next/infrastructure/.env"
override_file="${HOME}/staging/docker-compose.staging.yml"
[ -f "${environment_file}" ] || { echo "Falta el entorno privado de staging" >&2; exit 1; }
export COMPOSE_PROJECT_NAME=factupapa_staging
export COMPOSE_FILE="${repository}/factupapa-next/infrastructure/docker-compose.yml:${override_file}"
set -a
# shellcheck disable=SC1090
source "${environment_file}"
set +a
cd "${repository}/factupapa-next/infrastructure"
echo "== Apuntes vivos desde 2026-11-01: id | fecha | tipo | lado | importe | concepto | autor | origen | creado =="
docker compose exec -T -e PGPASSWORD="${POSTGRES_PASSWORD}" postgres \
  psql --no-psqlrc -At -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" <<'SQL'
select id||' | '||entry_date||' | '||kind||' | '||side||' | '||amount||' | '||concept||' | '||created_by_name||' | '||
  case when source_delivery_note_id is not null then 'AUTO-ALB' when source_payment_id is not null then 'AUTO-FAC' else 'manual' end||' | '||to_char(created_at,'MM-DD HH24:MI')
from shared_ledger_entries where deleted_at is null and entry_date>='2026-11-01'
order by entry_date, created_at;
SQL
echo "== Totales vivos por tipo y lado (todo el historico) =="
docker compose exec -T -e PGPASSWORD="${POSTGRES_PASSWORD}" postgres \
  psql --no-psqlrc -At -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" <<'SQL'
select 'TOTAL '||kind||' | '||side||' | n='||count(*)||' | '||sum(amount) from shared_ledger_entries where deleted_at is null group by kind,side order by kind,side;
select 'Cuentas ajustadas: '||count(*) from shared_ledger_entries where deleted_at is null and kind='settlement';
SQL
