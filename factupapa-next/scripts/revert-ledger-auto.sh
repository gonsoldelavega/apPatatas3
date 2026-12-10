#!/usr/bin/env bash
# Deshace el duplicado de Cuentas: recupera los 25 apuntes manuales retirados por "Limpieza de duplicados" (tenian el
# nucleo correcto) y retira (borrado suave) los ingresos creados automaticamente al marcar albaranes como cobrados.
# Los albaranes siguen marcados como cobrados (sello PAGADO); solo cambian los apuntes de Cuentas. Tag: [revert-ledger-apply]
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
where deleted_by_name='Limpieza de duplicados' and id in (
'ffab0d7a-18ca-4751-9b54-6d60ff6cc3d8','2e89e635-0279-43d8-a3f1-8fef79a1b74c','8d4f622b-8e69-4827-b347-0a061ff9c89e',
'87aefa90-0b0f-449d-8d5f-3655f73de24b','cfc7a526-6a19-4f42-9a2c-0e5f6df7502a','2e752402-e287-4278-8fc8-d220bc374cd0',
'c9450108-d301-49f0-b691-682175f5b422','951bc8f4-0333-4f3a-97b8-877c2e3ac9f6','1165f17e-d00a-46a1-a99a-0f197a393065',
'4d1e12f2-fffe-49ad-868d-aaf7694b3cc7','5c1f3c21-473a-4fd2-9530-a9b58db17c3d','1eda0136-796a-43fe-939c-d7031c5af8c7',
'1c4112fb-c97e-4db2-9d7f-f8c01f212608','89c4105e-b1d2-409c-993e-90bc0b263455','5ce3e5cd-5c05-4ec0-8f69-696c2d0d0fb8',
'c097eefe-2b11-4ed4-abb0-d6c7a34f104b','0fec62c5-8797-4b7a-aa77-8503894718f3','1c148f1d-2057-4d2e-afd8-85f20cd1e025',
'4cee0f2e-aaac-4b15-b7a9-f5f5e4c58fe0','7255a436-c7f7-462a-8c88-3212f62841cf','d0aa3d8a-4325-4c98-be81-94b996a5bf28',
'5a533628-70cf-4e95-9eda-2788103a9b0f','f7f29a86-9ba8-4f66-b738-f75dc8b965eb','75241517-08f7-4b9a-9c5c-0bec88388242',
'3ffe82fe-ec12-48fb-aaf9-4367932c918b');
update shared_ledger_entries set deleted_at=now(), deleted_by_name='Deshacer cobros automaticos'
where deleted_at is null and source_delivery_note_id is not null;
select 'restaurados vivos: '||count(*) from shared_ledger_entries where deleted_by_name is null and id in ('ffab0d7a-18ca-4751-9b54-6d60ff6cc3d8','5a533628-70cf-4e95-9eda-2788103a9b0f','3ffe82fe-ec12-48fb-aaf9-4367932c918b');
select 'automaticos vivos: '||count(*) from shared_ledger_entries where deleted_at is null and source_delivery_note_id is not null;
select 'TOTAL '||kind||' | '||side||' | n='||count(*)||' | '||sum(amount) from shared_ledger_entries where deleted_at is null group by kind,side order by kind,side;
SQL
