#!/usr/bin/env bash
# Diagnostico (solo lectura) de la subida de fotos y PDF en «Registrar compra» en staging:
# almacenamiento de objetos visto desde la API, ultimas respuestas de /purchase-documents y /purchases
# y documentos subidos recientemente. No modifica nada ni imprime secretos.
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

echo "== 1. Almacenamiento de documentos, visto desde el contenedor api =="
docker compose exec -T api node -e '
(async () => {
  const endpoint = process.env.S3_ENDPOINT || "";
  const out = { endpointConfigured: Boolean(endpoint), bucket: process.env.S3_BUCKET || "(por defecto)" };
  try {
    const r = await fetch(endpoint.replace(/\/$/, "") + "/minio/health/live", { signal: AbortSignal.timeout(5000) });
    out.minioHealthStatus = r.status;
  } catch (e) { out.minioError = String(e && e.message || e); }
  console.log(JSON.stringify(out));
})();
'

echo "== 2. Ultimas respuestas de la API en subida de documentos y compras (sin datos personales) =="
docker compose logs --no-color --tail=4000 api 2>/dev/null | node -e '
const lines = require("fs").readFileSync(0, "utf8").split(/\r?\n/);
const keep = [];
for (const raw of lines) {
  const start = raw.indexOf("{");
  if (start < 0) continue;
  let j; try { j = JSON.parse(raw.slice(start)); } catch { continue; }
  const path = String(j.path || "");
  const isUpload = /purchase-documents|\/purchases/.test(path);
  const isError = j.level === "error" || j.event;
  if (!isUpload && !isError) continue;
  keep.push({ t: j.timestamp, m: j.method, p: path, s: j.status, code: j.errorCode, ms: j.durationMs, ev: j.event, err: j.errorName && String(j.errorName).slice(0, 60), msg: j.message && String(j.message).replace(/[A-Za-z0-9+\/_-]{24,}/g, "<x>").slice(0, 160) });
}
for (const r of keep.slice(-40)) console.log(JSON.stringify(r));
console.log("lineas_relevantes=" + keep.length);
'

echo "== 3. Documentos de compra subidos en los ultimos 3 dias (tamano y tipo) =="
docker compose exec -T -e PGPASSWORD="${POSTGRES_PASSWORD}" postgres \
  psql --no-psqlrc -At -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" <<'SQL'
select to_char(created_at,'MM-DD HH24:MI') || ' | ' || coalesce(mime_type,'?') || ' | ' || coalesce(byte_size::text,'?') || ' bytes | ' || status
  from documents where kind = 'purchase_invoice' and created_at > now() - interval '3 days' order by created_at desc limit 15;
SQL
