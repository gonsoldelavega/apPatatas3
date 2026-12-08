#!/usr/bin/env bash
# Limpieza supervisada de compras duplicadas en staging (misma factura contada dos veces).
# Modo por defecto: SOLO INFORME. Con CLEANUP_APPLY=1 las marca como eliminadas (borrado suave, reversible:
# deleted_at se puede volver a poner a null) y deja un evento de auditoria por cada una.
# Regla: en una empresa, las compras vivas con mismo proveedor (NIF), fecha y total (+-0,005) son la misma factura.
# Se conserva UNA: primero la que lleva lineas/kilos (stock), luego la de numero fiable, luego la del registro, luego la mas antigua.
# Un numero NO es fiable si esta vacio, es una fecha (25-07-26) o empieza por SIN-NUM. Una sobrante con pagos solo se
# elimina si la conservada ya esta pagada por completo (los pagos de la sobrante son entonces la misma factura pagada dos
# veces y se quedan sin factura viva); si no, se omite y se lista aparte. Se lanza con [cleanup-registry-dups-dry] o [cleanup-registry-dups-apply].
set -Eu

repository="${1:-${GITHUB_WORKSPACE:-}}"
apply="${CLEANUP_APPLY:-0}"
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
    psql --no-psqlrc -At -v ON_ERROR_STOP=1 -U "${POSTGRES_USER}" -d "${POSTGRES_DB}"
}

PLAN_SQL="
create temp table dup_plan as
with live as (
  select p.id,p.company_id,p.supplier_tax_identity_key sk,p.issue_date,p.total,p.status::text status,
         p.supplier_legal_name,coalesce(p.supplier_invoice_number,'') num,p.source_registry_key,p.created_at,
         (coalesce(btrim(p.supplier_invoice_number),'')<>'' and btrim(p.supplier_invoice_number) !~ '^[0-9]{1,2}[-/.][0-9]{1,2}[-/.][0-9]{2,4}\$'
            and upper(p.supplier_invoice_number) !~ '^SIN-?NUM') strong,
         exists(select 1 from purchase_invoice_lines l where l.purchase_invoice_id=p.id) has_lines,
         exists(select 1 from payments y where y.purchase_invoice_id=p.id) has_pay
  from purchase_invoices p
  where p.deleted_at is null and p.status in('draft','confirmed') and p.supplier_tax_identity_key is not null
),
grp as (select company_id,sk,issue_date,round(total,2) tr,count(*) n from live group by 1,2,3,4 having count(*)>1),
ranked as (
  select l.*,g.n,
         row_number() over(partition by l.company_id,l.sk,l.issue_date,round(l.total,2)
           order by l.has_lines desc,l.strong desc,(l.source_registry_key is not null) desc,l.created_at asc,l.id) rk
  from live l join grp g on g.company_id=l.company_id and g.sk=l.sk and g.issue_date=l.issue_date and g.tr=round(l.total,2)
)
select r.*,(select k.id from ranked k where k.company_id=r.company_id and k.sk=r.sk and k.issue_date=r.issue_date and round(k.total,2)=round(r.total,2) and k.rk=1) keeper
from ranked r where r.rk>1;
update dup_plan d set has_pay=(d.has_pay and coalesce((select sum(y.amount) from payments y where y.purchase_invoice_id=d.keeper),0)+0.01 < (select k.total from purchase_invoices k where k.id=d.keeper));
"

if [ "${apply}" = "1" ]; then
  echo "== APLICANDO limpieza de compras duplicadas =="
else
  echo "== INFORME (no se modifica nada) de compras duplicadas =="
fi
run_sql <<SQL
${PLAN_SQL}
select 'se conserva '||left(keeper::text,6)||' | se elimina '||left(id::text,6)||' | '||to_char(issue_date,'YYYY-MM-DD')||' | '||total||' | '||coalesce(supplier_legal_name,'?')||' | num='||coalesce(nullif(num,''),'-')||' | '||status||' | '||case when source_registry_key is null then 'a mano' else 'registro' end||case when has_lines then ' | con lineas' else '' end||case when has_pay then ' | TIENE PAGOS Y LA CONSERVADA NO ESTA PAGADA (se omite)' else '' end
  from dup_plan order by company_id,issue_date,keeper;
select 'TOTAL a eliminar: '||count(*) filter(where not has_pay)||' compras por '||coalesce(sum(total) filter(where not has_pay),0)||' | omitidas por pagos: '||count(*) filter(where has_pay) from dup_plan;
SQL

if [ "${apply}" = "1" ]; then
  run_sql <<SQL
${PLAN_SQL}
with owner as (select distinct on(company_id) company_id,user_id from memberships where role='owner' order by company_id,user_id),
del as (
  update purchase_invoices p
     set deleted_at=now(),deleted_by_user_id=o.user_id,
         delete_reason='Duplicada: misma factura que '||left(d.keeper::text,8)||' (limpieza del registro 2026-12-08)'
    from dup_plan d join owner o on o.company_id=d.company_id
   where p.id=d.id and not d.has_pay and p.deleted_at is null
  returning p.id,p.company_id,p.total,d.keeper
)
insert into audit_events(company_id,actor_user_id,entity_type,entity_id,action,after_data)
select del.company_id,o.user_id,'purchase_invoice',del.id::text,'purchase_invoice.deleted_duplicate',
       jsonb_build_object('keeper',del.keeper,'total',del.total,'reason','limpieza duplicados registro 2026-12-08')
  from del join owner o on o.company_id=del.company_id;
select 'Eliminadas (borrado suave): '||count(*) from dup_plan where not has_pay;
SQL
  echo "== Resultado tras la limpieza =="
  run_sql <<'SQL'
select left(c.id::text,8)||' '||c.name||' | compras confirmadas='||(select count(*) from purchase_invoices p where p.company_id=c.id and p.status='confirmed' and p.deleted_at is null)||' total='||(select coalesce(sum(total),0) from purchase_invoices p where p.company_id=c.id and p.status='confirmed' and p.deleted_at is null) from companies c order by c.created_at;
SQL
fi
echo "== fin =="
