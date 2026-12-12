#!/usr/bin/env bash
# Apunta «qué suele pedir» de cinco clientes (pizarra del inicio). Solo rellena si el nombre encaja con UN cliente activo y aun no tiene texto.
# Se lanza con [seed-usual-orders]. Imprime lo que ha hecho y los casos dudosos (0 o varios candidatos) sin tocarlos.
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
create temp table wanted(pattern text, usual text);
insert into wanted values
  ('s[aá]nchez', 'Bastón 10 mm'),
  ('adarra', 'Bastón 10 mm'),
  ('royal', 'Bastón 12 mm con piel'),
  ('calla[ií]to', 'Bastón 12 mm sin piel'),
  ('hostia', 'Chips 1 mm');
select 'candidato '||w.pattern||' -> '||c.legal_name||coalesce(' / '||c.trade_name,'')||' (empresa '||left(c.company_id::text,8)||', '||c.kind||', activo='||c.is_active||', actual='||coalesce(c.usual_order,'-')||')'
from wanted w join contacts c on (c.legal_name ~* w.pattern or coalesce(c.trade_name,'') ~* w.pattern)
where c.kind in ('customer','both') order by w.pattern, c.company_id;
with matches as (
  select w.pattern, w.usual, c.id, c.company_id
  from wanted w join contacts c on (c.legal_name ~* w.pattern or coalesce(c.trade_name,'') ~* w.pattern)
  where c.kind in ('customer','both') and c.is_active
), single as (
  select pattern, usual, company_id, (array_agg(id))[1] id from matches group by pattern, usual, company_id having count(*) = 1
), done as (
  update contacts c set usual_order = s.usual from single s where c.id = s.id and c.usual_order is null returning s.pattern, c.legal_name
)
select 'APUNTADO '||pattern||' -> '||legal_name from done;
select 'DUDOSO '||w.pattern||': '||count(m.id)||' coincidencias' from wanted w left join contacts m on (m.legal_name ~* w.pattern or coalesce(m.trade_name,'') ~* w.pattern) and m.kind in ('customer','both') and m.is_active group by w.pattern having count(m.id) <> 1;
SQL
# lanzado 2026-12-12
