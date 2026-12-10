#!/usr/bin/env bash
# Restaura los dos ingresos de Royal (64 y 160 EUR) que el usuario pide recuperar (borrado suave -> deleted_at = null). Se lanza con [restore-ledger-two].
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
docker compose exec -T -e PGPASSWORD="${POSTGRES_PASSWORD}" postgres \
  psql --no-psqlrc -At -v ON_ERROR_STOP=1 -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" <<'SQL'
update shared_ledger_entries set deleted_at=null, deleted_by_name=null
where id in ('16a26795-aa46-43a5-aaef-471c77e6ab1d','d5c3bb6f-cc3f-4bf1-990e-5df9740d04a5');
select 'vivos: '||id||' | '||amount||' | '||concept from shared_ledger_entries
where id in ('16a26795-aa46-43a5-aaef-471c77e6ab1d','d5c3bb6f-cc3f-4bf1-990e-5df9740d04a5') and deleted_at is null;
select 'TOTAL '||kind||' | '||side||' | '||sum(amount) from shared_ledger_entries where deleted_at is null group by kind,side order by kind,side;
SQL
