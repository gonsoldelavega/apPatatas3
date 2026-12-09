#!/usr/bin/env bash
# Diagnostico (solo lectura): que facturas/albaranes cobrados no aparecen en Cuentas (shared_ledger_entries).
# Cruza por importe (+-0,01) y fecha (+-10 dias). Se lanza con [diagnose-cuentas] en el mensaje del commit.
set -Eu  # diagnostico: un apartado que falle no debe impedir el resto ni la auditoria

repository="${1:-${GITHUB_WORKSPACE:-}}"
environment_file="${HOME}/staging/repo/factupapa-next/infrastructure/.env"
override_file="${HOME}/staging/docker-compose.staging.yml"
[ -n "${repository}" ] || { echo "Indica la ruta del repositorio" >&2; exit 1; }
[ -f "${environment_file}" ] || { echo "Falta el entorno privado de staging" >&2; exit 1; }

export COMPOSE_PROJECT_NAME=factupapa_staging
export COMPOSE_FILE="${repository}/factupapa-next/infrastructure/docker-compose.yml:${override_file}"
set -a
# shellcheck disable=SC1090
source "${environment_file}"
set +a
cd "${repository}/factupapa-next/infrastructure"

run_sql() {
  docker compose exec -T -e PGPASSWORD="${POSTGRES_PASSWORD}" postgres \
    psql --no-psqlrc -At -U "${POSTGRES_USER}" -d "${POSTGRES_DB}"
}

echo "== A. Cuentas: totales por mes, tipo y lado =="
run_sql <<'SQL'
select mes || ' | ' || kind || ' | ' || side || ' | n=' || n || ' | ' || total from (
  select to_char(entry_date,'YYYY-MM') mes, kind, side, count(*) n, sum(amount) total
  from shared_ledger_entries where deleted_at is null group by 1,2,3) t order by mes, kind, side;
SQL

echo "== B. Ingresos anotados en Cuentas (fecha | lado | importe | concepto | quien) =="
run_sql <<'SQL'
select entry_date || ' | ' || side || ' | ' || amount || ' | ' || concept || ' | ' || created_by_name
from shared_ledger_entries where deleted_at is null and kind='income' order by entry_date, created_at;
SQL

echo "== C. Facturas emitidas (venta) sin ingreso en Cuentas (mismo importe +-0,01, +-10 dias) =="
run_sql <<'SQL'
select i.issue_date || ' | ' || coalesce(i.series||'-'||i.number,'s/n') || ' | ' || i.contact_legal_name || ' | total=' || i.total
  || ' | cobrado=' || coalesce((select sum(p.amount) from payments p where p.invoice_id=i.id),0)
  || ' | cobro por: ' || coalesce((select string_agg(distinct coalesce(u.display_name,'?') || ' ' || p.paid_at::date || ' ' || coalesce(p.method,''), '; ') from payments p left join users u on u.id=p.created_by_user_id where p.invoice_id=i.id),'sin cobro registrado')
  || ' | creada por: ' || coalesce((select display_name from users where id=i.created_by_user_id),'?')
from invoices i
where i.status='issued' and i.direction='sale'
  and not exists (select 1 from shared_ledger_entries e where e.company_id=i.company_id and e.deleted_at is null and e.kind='income'
        and abs(e.amount-i.total)<=0.01 and abs(e.entry_date-i.issue_date)<=10)
order by i.issue_date;
SQL

echo "== D. Albaranes emitidos sin ingreso en Cuentas (importe sin IVA o con IVA, +-10 dias). Incluye si estan facturados =="
run_sql <<'SQL'
select n.issue_date || ' | ' || n.series||'-'||n.number || ' | ' || coalesce(c.legal_name,'?') || ' | sin IVA=' || n.subtotal || ' | total=' || n.total || ' | ' || n.status
  || ' | factura: ' || coalesce((select string_agg(i.series||'-'||i.number||' cobrada='||coalesce((select sum(p.amount) from payments p where p.invoice_id=i.id),0)||'/'||i.total,', ') from invoice_delivery_notes idn join invoices i on i.id=idn.invoice_id where idn.delivery_note_id=n.id),'sin facturar')
  || ' | creado por: ' || coalesce((select display_name from users where id=n.created_by_user_id),'?')
from delivery_notes n left join contacts c on c.id=n.contact_id
where n.status in ('issued','invoiced')
  and not exists (select 1 from shared_ledger_entries e where e.company_id=n.company_id and e.deleted_at is null and e.kind='income'
        and (abs(e.amount-n.subtotal)<=0.01 or abs(e.amount-n.total)<=0.01) and abs(e.entry_date-n.issue_date)<=10)
order by n.issue_date;
SQL

echo "== E. Ingresos en Cuentas que no casan con ninguna factura ni albaran (por si el importe es de varios) =="
run_sql <<'SQL'
select e.entry_date || ' | ' || e.side || ' | ' || e.amount || ' | ' || e.concept
from shared_ledger_entries e where e.deleted_at is null and e.kind='income'
  and not exists (select 1 from invoices i where i.company_id=e.company_id and i.status='issued' and abs(i.total-e.amount)<=0.01 and abs(i.issue_date-e.entry_date)<=10)
  and not exists (select 1 from delivery_notes n where n.company_id=e.company_id and n.status in ('issued','invoiced') and (abs(n.subtotal-e.amount)<=0.01 or abs(n.total-e.amount)<=0.01) and abs(n.issue_date-e.entry_date)<=10)
order by e.entry_date;
SQL
