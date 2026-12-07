#!/usr/bin/env bash
# Diagnostico (solo lectura) del balance en staging: compras duplicadas dentro de una misma empresa,
# proveedores duplicados, compras sin numero, borradores atrasados, albaranes viejos sin facturar y gastos fijos.
# No modifica nada ni imprime secretos. Se lanza con [diagnose-balance] en el mensaje del commit.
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

echo "== 1. Empresas y totales (confirmadas / borradores) =="
run_sql <<'SQL'
select left(c.id::text,8) || ' ' || c.name
  || ' | compras confirmadas=' || (select count(*) from purchase_invoices p where p.company_id=c.id and p.status='confirmed' and p.deleted_at is null)
  || ' total=' || (select coalesce(sum(total),0) from purchase_invoices p where p.company_id=c.id and p.status='confirmed' and p.deleted_at is null)
  || ' | borradores=' || (select count(*) from purchase_invoices p where p.company_id=c.id and p.status='draft' and p.deleted_at is null)
  || ' | facturas emitidas=' || (select count(*) from invoices i where i.company_id=c.id and i.status='issued')
  || ' total=' || (select coalesce(sum(total),0) from invoices i where i.company_id=c.id and i.status='issued')
  from companies c order by c.created_at;
SQL

echo "== 2. Posibles compras duplicadas dentro de una misma empresa (misma fecha y mismo total) =="
run_sql <<'SQL'
select left(p.company_id::text,8) || ' | ' || to_char(p.issue_date,'YYYY-MM-DD') || ' | ' || p.total || ' | ' || count(*) || ' compras | ' ||
  string_agg(coalesce(p.supplier_legal_name,'?') || ' #' || coalesce(nullif(p.supplier_invoice_number,''),'sin numero') || ' (' || left(p.id::text,6) || ',' || case when p.source_registry_key is null then 'a mano' else 'registro' end || ')', ' ; ')
from purchase_invoices p where p.status='confirmed' and p.deleted_at is null
group by p.company_id, p.issue_date, p.total having count(*) > 1 order by p.issue_date desc limit 40;
SQL

echo "== 3. Mismo numero de factura con proveedores distintos (misma empresa) =="
run_sql <<'SQL'
select left(p.company_id::text,8) || ' | ' || lower(btrim(p.supplier_invoice_number)) || ' | ' || count(distinct p.supplier_id) || ' proveedores | ' || string_agg(distinct coalesce(p.supplier_legal_name,'?'), ' ; ')
from purchase_invoices p where p.status='confirmed' and p.deleted_at is null and coalesce(btrim(p.supplier_invoice_number),'') <> ''
group by p.company_id, lower(btrim(p.supplier_invoice_number)) having count(distinct p.supplier_id) > 1 limit 30;
SQL

echo "== 4. Proveedores duplicados por NIF (misma empresa) =="
run_sql <<'SQL'
select left(company_id::text,8) || ' | ' || regexp_replace(upper(tax_id),'[^A-Z0-9]','','g') || ' | ' || count(*) || ' contactos | ' || string_agg(legal_name || ' (' || left(id::text,6) || ',' || kind || ',' || case when is_active then 'activo' else 'inactivo' end || ')', ' ; ')
from contacts where coalesce(tax_id,'') <> '' group by company_id, regexp_replace(upper(tax_id),'[^A-Z0-9]','','g') having count(*) > 1 limit 30;
SQL

echo "== 5. Compras confirmadas sin numero de factura =="
run_sql <<'SQL'
select left(company_id::text,8) || ' | sin numero: ' || count(*) || ' compras por ' || coalesce(sum(total),0) || ' | a mano=' || count(*) filter (where source_registry_key is null)
from purchase_invoices where status='confirmed' and deleted_at is null and coalesce(btrim(supplier_invoice_number),'') = '' group by company_id;
SQL

echo "== 6. Borradores de compra y de factura con mas de 7 dias =="
run_sql <<'SQL'
select 'compra borrador | ' || left(company_id::text,8) || ' | ' || to_char(issue_date,'YYYY-MM-DD') || ' | ' || coalesce(supplier_legal_name,'?') || ' | ' || coalesce(supplier_invoice_number,'(sin numero)') || ' | ' || total
  from purchase_invoices where status='draft' and deleted_at is null and created_at < now() - interval '7 days' order by issue_date desc limit 25;
select 'factura borrador | ' || left(company_id::text,8) || ' | ' || to_char(issue_date,'YYYY-MM-DD') || ' | ' || total
  from invoices where status='draft' and created_at < now() - interval '7 days' order by issue_date desc limit 25;
SQL

echo "== 7. Albaranes emitidos sin facturar con mas de 30 dias =="
run_sql <<'SQL'
select left(company_id::text,8) || ' | ' || count(*) || ' albaranes por ' || coalesce(sum(subtotal),0) || ' (mas antiguo ' || min(issue_date) || ')'
from delivery_notes where status='issued' and issue_date < current_date - 30 group by company_id;
SQL

echo "== 8. Gastos fijos =="
run_sql <<'SQL'
select left(company_id::text,8) || ' | ' || name || ' | ' || amount || ' | desde ' || starts_on || ' | hasta ' || coalesce(ends_on::text,'sin fin') || ' | ' || case when is_active then 'activo' else 'baja' end
from recurring_expenses order by company_id, is_active desc, name limit 40;
SQL

echo "== 9. Compras confirmadas con mas de 60 dias y sin ningun pago =="
run_sql <<'SQL'
select left(p.company_id::text,8) || ' | ' || count(*) || ' compras por ' || coalesce(sum(p.total),0)
from purchase_invoices p where p.status='confirmed' and p.deleted_at is null and p.issue_date < current_date - 60
  and not exists (select 1 from payments pay where pay.purchase_invoice_id=p.id) group by p.company_id;
SQL
echo "== fin =="
