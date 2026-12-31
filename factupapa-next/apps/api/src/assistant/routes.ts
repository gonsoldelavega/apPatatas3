import { createHash, timingSafeEqual } from "node:crypto";
import type { Pool } from "pg";
import type { SessionIdentity } from "../auth/repository.js";
import { loadRegistrySyncTargets } from "../finance/registry-auto-sync.js";
import type { FinanceService } from "../finance/service.js";
import { json } from "../http/response.js";
import { HttpError } from "../http/errors.js";
import type { RouteHandler } from "../http/router.js";
import { buildWeeklyKg } from "./weekly-kg.js";

const HEADER = "x-assistant-key";
const WINDOW_MS = 60_000;
const MAX_FAILURES = 10;
const MAX_REQUESTS = 60;

export function hashAssistantKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

export function keyMatches(presented: string | undefined, expectedSha256: string): boolean {
  if (!presented || presented.length < 32 || presented.length > 200) return false;
  const a = Buffer.from(hashAssistantKey(presented), "hex");
  const b = Buffer.from(expectedSha256, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface AssistantDeps {
  pool: Pool;
  finance: FinanceService;
  /** SHA-256 (hex) de la clave de lectura; sin él, el acceso está apagado. */
  keySha256: string | undefined;
  log: (level: "info" | "warn", fields: Record<string, unknown>) => void;
}

/**
 * Acceso de SOLO LECTURA para el asistente (Claude): resúmenes ya calculados, sin NIF, emails ni teléfonos.
 * Se apaga quitando la clave del servidor. Cada consulta queda registrada y hay límite de peticiones.
 */
export function createAssistantRoutes(deps: AssistantDeps): RouteHandler {
  let failures: number[] = [];
  let requests: number[] = [];
  const recent = (list: number[], now: number) => list.filter((at) => now - at < WINDOW_MS);

  return async ({ request, response, url }) => {
    if (!url.pathname.startsWith("/assistant/")) return false;
    const expected = deps.keySha256;
    if (!expected || !/^[0-9a-f]{64}$/.test(expected)) throw new HttpError("not_found", 404);
    if (request.method !== "GET") throw new HttpError("forbidden", 403);
    const now = Date.now();
    failures = recent(failures, now);
    requests = recent(requests, now);
    if (failures.length >= MAX_FAILURES || requests.length >= MAX_REQUESTS) throw new HttpError("portal_too_many_attempts", 429);
    const header = request.headers[HEADER];
    if (!keyMatches(Array.isArray(header) ? header[0] : header, expected)) {
      failures.push(now);
      deps.log("warn", { event: "assistant.denied", path: url.pathname });
      throw new HttpError("forbidden", 401);
    }
    requests.push(now);
    const target = (await loadRegistrySyncTargets(deps.pool))[0];
    if (!target) throw new HttpError("not_found", 404);
    const identity: SessionIdentity = {
      userId: target.userId, companyId: target.companyId, email: target.email, displayName: target.displayName,
      companyName: target.companyName, role: "owner", familyId: "00000000-0000-4000-8000-000000000000",
    };
    deps.log("info", { event: "assistant.read", path: url.pathname });
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });

    if (url.pathname === "/assistant/weekly-kg") {
      const weeks = Math.min(52, Math.max(1, Number(url.searchParams.get("weeks") ?? 12) || 12));
      const volume = await deps.finance.weeklyVolume(identity);
      const rows = (volume.sales as Array<{ date: string; client: string; product: string; unit: string | null; qty: number | null }>);
      json(response, 200, { today, weeks: buildWeeklyKg(today, rows, weeks), note: "Kilos vendidos (albaranes emitidos/facturados y facturas manuales), semanas de lunes a domingo. Solo productos en kg." });
      return true;
    }
    if (url.pathname === "/assistant/live-stats") {
      json(response, 200, await deps.finance.liveStats(identity));
      return true;
    }
    if (url.pathname === "/assistant/stock") {
      json(response, 200, await deps.finance.stock(identity));
      return true;
    }
    if (url.pathname === "/assistant/monthly-summary") {
      const months = Math.min(24, Math.max(1, Number(url.searchParams.get("months") ?? 6) || 6));
      json(response, 200, await deps.finance.monthlySummary(identity, months));
      return true;
    }
    throw new HttpError("not_found", 404);
  };
}
