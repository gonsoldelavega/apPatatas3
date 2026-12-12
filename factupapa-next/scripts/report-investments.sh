#!/usr/bin/env bash
# Informa (solo lectura) de compras de maquinaria o inversion ya importadas a la app. Se lanza con [report-investments].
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
select 'compra en app: '||p.id||' | '||p.supplier_legal_name||' | n='||coalesce(p.supplier_invoice_number,'-')||' | '||p.issue_date||' | total='||p.total||' | estado='||p.status||' | categoria='||coalesce(p.category,'-')||' | registro='||(p.source_registry_key is not null)
from purchase_invoices p
where p.supplier_tax_id ilike 'B96382452' or p.supplier_legal_name ilike '%melero%' or p.category ~* 'inversi|maquinaria|inmovilizado'
order by p.issue_date;
select 'total compras en la app: '||count(*) from purchase_invoices;
SQL
