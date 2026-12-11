#!/usr/bin/env bash
# Carga los modelos 130 de 2026 presentados por la gestoria (Bongest) en tax_settlements. Idempotente. Se lanza con [load-tax-settlements].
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
select 'empresa '||c.id||' facturas='||(select count(*) from invoices i where i.company_id=c.id)||' compras='||(select count(*) from purchase_invoices p where p.company_id=c.id) from companies c;
with c as (select co.id from companies co order by (select count(*) from invoices i where i.company_id=co.id) desc limit 1),
u as (select m.user_id from memberships m join c on c.id=m.company_id limit 1)
insert into tax_settlements(company_id,tax_model,year,quarter,estimated_amount,filed_amount,filed_at,status,notes,created_by_user_id)
select c.id,'130',2026,v.q,v.est,v.filed,v.at::timestamptz,'filed',v.note,u.user_id
from c,u,(values
  (1,241.15,241.15,'2026-04-20','Gestoria Bongest: 1T2026 a ingresar 241,15 EUR, domiciliado el 20/04.'),
  (2,428.49,428.08,'2026-07-19','Gestoria Bongest: 2T2026 resultado 428,49 EUR; se pago 0,41 menos y la gestoria ajusto el modelo a lo ingresado.'),
  (3,889.77,889.77,'2026-10-20','Gestoria Bongest: 3T2026 a ingresar 889,77 EUR; presentado con solicitud de fraccionamiento en 12 meses (interes 4,06%).')
) as v(q,est,filed,at,note)
on conflict(company_id,tax_model,year,quarter) do update set estimated_amount=excluded.estimated_amount,filed_amount=excluded.filed_amount,filed_at=excluded.filed_at,status='filed',notes=excluded.notes;
select 'liquidacion: '||tax_model||' '||year||'T'||quarter||' est='||estimated_amount||' presentado='||coalesce(filed_amount::text,'-')||' '||status from tax_settlements order by year,quarter,tax_model;
SQL
