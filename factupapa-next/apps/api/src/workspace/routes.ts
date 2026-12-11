import type { AuthApplication } from "../auth/service.js";
import { assertAllowedKeys } from "../domain/validation.js";
import { HttpError } from "../http/errors.js";
import { bearerToken, readJson, requireUuid } from "../http/request.js";
import type { RouteHandler } from "../http/router.js";
import { json, noContent } from "../http/response.js";
import { textValue, optionalTextValue } from "./common.js";
import { validateEntry, type LedgerService } from "./ledger.js";
import { validateAttachment, type NoteAttachmentsService } from "./attachments.js";
import { validateNote, type NotesService } from "./notes.js";
import {
  validateOrderCreate,
  validateOrderLine,
  validateOrderLinePatch,
  validateOrderPatch,
  validateProgress,
  type OrdersService,
} from "./orders.js";
import { validateTask, type TasksService } from "./tasks.js";

export interface WorkspaceServices {
  notes: NotesService;
  tasks: TasksService;
  orders: OrdersService;
  ledger: LedgerService;
  attachments?: NoteAttachmentsService;
}

const PREFIXES = ["/notes", "/tasks", "/orders", "/ledger"];

/** Pedidos, tareas, notas y cuentas entre núcleos. Accesibles para el maestro y los socios. */
export function createWorkspaceRoutes(auth: AuthApplication, services: WorkspaceServices): RouteHandler {
  const { notes, tasks, orders, ledger, attachments } = services;
  return async ({ request, response, url }) => {
    const path = url.pathname;
    if (!PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) return false;
    const method = request.method ?? "GET";
    const identity = await auth.authenticate(bearerToken(request));
    const idOf = (value: string | undefined) => requireUuid(value);
    let match: RegExpMatchArray | null;

    // ── Notas ────────────────────────────────────────────────────────────────
    if (path === "/notes" && method === "GET") return json(response, 200, await notes.list(identity, url)), true;
    if (path === "/notes" && method === "POST") {
      return json(response, 201, await notes.create(identity, validateNote(await readJson(request), false))), true;
    }
    if (attachments && (match = path.match(/^\/notes\/([^/]+)\/attachments$/)) && method === "POST") {
      const body = await readJson(request, 9_000_000);
      return json(response, 201, await attachments.add(identity, idOf(match[1]), validateAttachment(body))), true;
    }
    if (attachments && (match = path.match(/^\/notes\/([^/]+)\/attachments\/([^/]+)$/))) {
      if (method === "GET") {
        const file = await attachments.content(identity, idOf(match[1]), idOf(match[2]));
        response.writeHead(200, {
          "content-type": file.mimeType,
          "content-length": String(file.body.length),
          "cache-control": "private, max-age=3600",
          "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'; sandbox",
        });
        response.end(file.body);
        return true;
      }
      if (method === "DELETE") return await attachments.remove(identity, idOf(match[1]), idOf(match[2])), noContent(response), true;
    }
    if ((match = path.match(/^\/notes\/([^/]+)$/))) {
      if (method === "PATCH") {
        return json(response, 200, await notes.update(identity, idOf(match[1]), validateNote(await readJson(request), true))), true;
      }
      if (method === "DELETE") return await notes.archive(identity, idOf(match[1])), noContent(response), true;
    }

    // ── Tareas ───────────────────────────────────────────────────────────────
    if (path === "/tasks" && method === "GET") return json(response, 200, await tasks.list(identity, url)), true;
    if (path === "/tasks" && method === "POST") {
      return json(response, 201, await tasks.create(identity, validateTask(await readJson(request), false))), true;
    }
    if ((match = path.match(/^\/tasks\/([^/]+)$/))) {
      if (method === "PATCH") {
        return json(response, 200, await tasks.update(identity, idOf(match[1]), validateTask(await readJson(request), true))), true;
      }
      if (method === "DELETE") return await tasks.remove(identity, idOf(match[1])), noContent(response), true;
    }
    if ((match = path.match(/^\/tasks\/([^/]+)\/(done|reopen)$/)) && method === "POST") {
      return json(response, 200, await tasks.setDone(identity, idOf(match[1]), match[2] === "done")), true;
    }

    // ── Pedidos ──────────────────────────────────────────────────────────────
    if (path === "/orders" && method === "GET") return json(response, 200, await orders.list(identity, url)), true;
    if (path === "/orders/delivery-day" && method === "GET") {
      const date = url.searchParams.get("date") ?? new Date().toISOString().slice(0, 10);
      return json(response, 200, await orders.deliveryDay(identity, date)), true;
    }
    if (path === "/orders" && method === "POST") {
      return json(response, 201, await orders.create(identity, validateOrderCreate(await readJson(request)))), true;
    }
    if ((match = path.match(/^\/orders\/([^/]+)$/))) {
      if (method === "GET") return json(response, 200, await orders.get(identity, idOf(match[1]))), true;
      if (method === "PATCH") {
        return json(response, 200, await orders.update(identity, idOf(match[1]), validateOrderPatch(await readJson(request)))), true;
      }
    }
    if ((match = path.match(/^\/orders\/([^/]+)\/cancel$/)) && method === "POST") {
      return json(response, 200, await orders.cancel(identity, idOf(match[1]))), true;
    }
    if ((match = path.match(/^\/orders\/([^/]+)\/lines$/)) && method === "POST") {
      return json(response, 201, await orders.addLine(identity, idOf(match[1]), validateOrderLine(await readJson(request)))), true;
    }
    if ((match = path.match(/^\/orders\/([^/]+)\/(deliver|undeliver)$/)) && method === "POST") {
      return json(response, 200, await orders.setDelivered(identity, idOf(match[1]), match[2] === "deliver")), true;
    }
    if ((match = path.match(/^\/orders\/([^/]+)\/reopen$/)) && method === "POST") {
      return json(response, 200, await orders.reopen(identity, idOf(match[1]))), true;
    }
    if ((match = path.match(/^\/orders\/([^/]+)\/lines\/([^/]+)$/)) && method === "PATCH") {
      return json(response, 200, await orders.updateLine(identity, idOf(match[1]), idOf(match[2]), validateOrderLinePatch(await readJson(request)))), true;
    }
    if ((match = path.match(/^\/orders\/([^/]+)\/lines\/([^/]+)$/)) && method === "DELETE") {
      return json(response, 200, await orders.removeLine(identity, idOf(match[1]), idOf(match[2]))), true;
    }
    if ((match = path.match(/^\/orders\/([^/]+)\/lines\/([^/]+)\/progress$/)) && method === "POST") {
      return json(
        response,
        200,
        await orders.progress(identity, idOf(match[1]), idOf(match[2]), validateProgress(await readJson(request))),
      ), true;
    }

    // ── Cuentas entre núcleos ────────────────────────────────────────────────
    if (path === "/ledger/summary" && method === "GET") return json(response, 200, await ledger.summary(identity, url)), true;
    if (path === "/ledger/entries" && method === "GET") return json(response, 200, await ledger.list(identity, url)), true;
    if (path === "/ledger/entries" && method === "POST") {
      return json(response, 201, await ledger.create(identity, validateEntry(await readJson(request), false))), true;
    }
    if ((match = path.match(/^\/ledger\/entries\/([^/]+)$/))) {
      if (method === "PATCH") {
        return json(response, 200, await ledger.update(identity, idOf(match[1]), validateEntry(await readJson(request), true))), true;
      }
      if (method === "DELETE") return await ledger.remove(identity, idOf(match[1])), noContent(response), true;
    }
    if (path === "/ledger/settle" && method === "POST") {
      const body = await readJson(request);
      assertAllowedKeys(body, ["notes"]);
      return json(response, 201, await ledger.settle(identity, optionalTextValue(body.notes, 2000) ?? null)), true;
    }
    if (path === "/ledger/settings" && method === "GET") return json(response, 200, await ledger.settings(identity)), true;
    if (path === "/ledger/settings" && method === "PUT") {
      const body = await readJson(request);
      assertAllowedKeys(body, ["sideAName", "sideBName"]);
      return json(response, 200, await ledger.saveSettings(identity, { sideAName: textValue(body.sideAName, 60), sideBName: textValue(body.sideBName, 60) })), true;
    }

    throw new HttpError("not_found", 404);
  };
}
