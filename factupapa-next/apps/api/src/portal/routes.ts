import type { IncomingMessage } from "node:http";
import type { AuthApplication } from "../auth/service.js";
import { assertAllowedKeys } from "../domain/validation.js";
import { HttpError } from "../http/errors.js";
import { readJson, requireUuid } from "../http/request.js";
import type { RouteHandler } from "../http/router.js";
import { json } from "../http/response.js";
import { bearerToken } from "../http/request.js";
import type { OrdersService } from "../workspace/orders.js";
import { validateCredentials, validatePortalOrder, type PortalService } from "./service.js";
import type { PortalDocumentsService } from "./documents.js";
import { validateStanding, type PortalStandingService } from "./standing.js";
import { validateIncident, type PortalIncidentsService } from "./incidents.js";
import { validatePaymentInfo, type PortalPaymentInfoService } from "./payment-info.js";
import { validateImageBody, type ProductImagesService } from "./images.js";

function portalToken(request: IncomingMessage): string {
  const header = request.headers.authorization;
  if (!header?.startsWith("Bearer ") || header.length <= 7) throw new HttpError("portal_unauthorized", 401);
  return header.slice(7);
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Rutas del cliente (portal de pedidos). Su sesión es propia: no sirve para la app del equipo. */
export function createPortalRoutes(service: PortalService, documents?: PortalDocumentsService, images?: ProductImagesService, standing?: PortalStandingService, incidents?: PortalIncidentsService, payment?: PortalPaymentInfoService): RouteHandler {
  return async ({ request, response, url }) => {
    const path = url.pathname;
    if (!path.startsWith("/portal/")) return false;
    const method = request.method ?? "GET";

    if (path === "/portal/login" && method === "POST") {
      const body = await readJson(request, 2_000);
      assertAllowedKeys(body, ["username", "password"]);
      if (typeof body.username !== "string" || typeof body.password !== "string" || body.username.length > 60 || body.password.length > 128) {
        throw new HttpError("invalid_request", 400);
      }
      return json(response, 200, await service.login(body.username.trim(), body.password, request.socket.remoteAddress ?? "unknown")), true;
    }

    const token = portalToken(request);
    const identity = await service.authenticate(token);
    let match: RegExpMatchArray | null;

    if (path === "/portal/logout" && method === "POST") {
      await service.logout(identity, token);
      return json(response, 200, { ok: true }), true;
    }
    if (path === "/portal/me" && method === "GET") return json(response, 200, await service.me(identity)), true;
    if (path === "/portal/account/credentials" && method === "POST") {
      return json(response, 200, await service.changeCredentials(identity, token, validateCredentials(await readJson(request, 2_000)))), true;
    }
    if (standing && path === "/portal/standing" && method === "GET") return json(response, 200, { items: await standing.list(identity) }), true;
    if (standing && path === "/portal/standing" && method === "POST") {
      return json(response, 201, { items: await standing.create(identity, validateStanding(await readJson(request, 20_000))) }), true;
    }
    if (standing && (match = path.match(/^\/portal\/standing\/([^/]+)$/))) {
      const id = requireUuid(match[1]);
      if (method === "DELETE") return json(response, 200, { items: await standing.remove(identity, id) }), true;
      if (method === "PATCH") {
        const body = await readJson(request, 200);
        assertAllowedKeys(body, ["isActive"]);
        if (typeof body.isActive !== "boolean") throw new HttpError("invalid_request", 400);
        return json(response, 200, { items: await standing.setActive(identity, id, body.isActive) }), true;
      }
    }
    if (payment && path === "/portal/payment-info" && method === "GET") return json(response, 200, { info: await payment.forClient(identity) }), true;
    if (documents && path === "/portal/documents" && method === "GET") return json(response, 200, await documents.list(identity)), true;
    if (documents && (match = path.match(/^\/portal\/documents\/statement\/(\d{4}-\d{2})\/pdf$/)) && method === "GET") {
      const file = await documents.statementPdf(identity, match[1]!);
      response.writeHead(200, { "content-type": "application/pdf", "content-disposition": `inline; filename="${file.filename}"`, "content-length": String(file.buffer.length), "cache-control": "private, no-store" });
      response.end(file.buffer);
      return true;
    }
    if (incidents && path === "/portal/incidents" && method === "GET") return json(response, 200, { items: await incidents.listForClient(identity) }), true;
    if (incidents && path === "/portal/incidents" && method === "POST") {
      return json(response, 201, await incidents.create(identity, validateIncident(await readJson(request, 500_000)))), true;
    }
    if (incidents && (match = path.match(/^\/portal\/incidents\/([^/]+)\/photo$/)) && method === "GET") {
      const photo = await incidents.photoForClient(identity, requireUuid(match[1]));
      response.writeHead(200, { "content-type": photo.contentType, "content-length": String(photo.data.length), "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" });
      response.end(photo.data);
      return true;
    }
    if (documents && (match = path.match(/^\/portal\/documents\/(delivery-notes|invoices)\/([^/]+)\/pdf$/)) && method === "GET") {
      const id = requireUuid(match[2]);
      const file = match[1] === "invoices" ? await documents.invoicePdf(identity, id) : await documents.deliveryNotePdf(identity, id);
      response.writeHead(200, {
        "content-type": "application/pdf",
        "content-disposition": `inline; filename="${file.filename}"`,
        "content-length": String(file.buffer.length),
        "cache-control": "private, no-store",
      });
      response.end(file.buffer);
      return true;
    }
    if (images && (match = path.match(/^\/portal\/products\/([^/]+)\/image$/)) && method === "GET") {
      const image = await images.forClient(identity, requireUuid(match[1]));
      response.writeHead(200, {
        "content-type": image.contentType,
        "content-length": String(image.data.length),
        "cache-control": "private, max-age=86400",
        "x-content-type-options": "nosniff",
      });
      response.end(image.data);
      return true;
    }
    if (path === "/portal/catalog" && method === "GET") return json(response, 200, { items: await service.catalog(identity) }), true;
    if (path === "/portal/orders" && method === "GET") return json(response, 200, { items: await service.listOrders(identity) }), true;
    if (path === "/portal/orders" && method === "POST") {
      return json(response, 201, await service.createOrder(identity, validatePortalOrder(await readJson(request, 20_000)))), true;
    }
    if ((match = path.match(/^\/portal\/orders\/([^/]+)\/cancel$/)) && method === "POST") {
      return json(response, 200, await service.cancelOrder(identity, requireUuid(match[1]))), true;
    }
    throw new HttpError("not_found", 404);
  };
}

/** Rutas del equipo: pedidos por confirmar y accesos de los clientes. */
export function createPortalAdminRoutes(auth: AuthApplication, service: PortalService, orders: OrdersService, images?: ProductImagesService, incidents?: PortalIncidentsService, payment?: PortalPaymentInfoService): RouteHandler {
  return async ({ request, response, url }) => {
    const path = url.pathname;
    if (!path.startsWith("/portal-admin/")) return false;
    const method = request.method ?? "GET";
    const identity = await auth.authenticate(bearerToken(request));
    let match: RegExpMatchArray | null;

    if (path === "/portal-admin/orders" && method === "GET") {
      return json(response, 200, { items: await service.adminOrders(identity, url.searchParams.get("status") ?? "pending") }), true;
    }
    if (path === "/portal-admin/orders/count" && method === "GET") return json(response, 200, await service.pendingCount(identity)), true;
    if (payment && path === "/portal-admin/payment-info" && method === "GET") return json(response, 200, { info: await payment.get(identity) }), true;
    if (payment && path === "/portal-admin/payment-info" && method === "PUT") {
      return json(response, 200, { info: await payment.save(identity, validatePaymentInfo(await readJson(request, 2_000))) }), true;
    }
    if (incidents && path === "/portal-admin/incidents" && method === "GET") {
      return json(response, 200, { items: await incidents.adminList(identity, url.searchParams.get("status") ?? "open") }), true;
    }
    if (incidents && path === "/portal-admin/incidents/count" && method === "GET") return json(response, 200, await incidents.openCount(identity)), true;
    if (incidents && (match = path.match(/^\/portal-admin\/incidents\/([^/]+)\/photo$/)) && method === "GET") {
      const photo = await incidents.adminPhoto(identity, requireUuid(match[1]));
      response.writeHead(200, { "content-type": photo.contentType, "content-length": String(photo.data.length), "cache-control": "private, no-store", "x-content-type-options": "nosniff" });
      response.end(photo.data);
      return true;
    }
    if (incidents && (match = path.match(/^\/portal-admin\/incidents\/([^/]+)\/resolve$/)) && method === "POST") {
      const body = await readJson(request, 2_000);
      assertAllowedKeys(body, ["response"]);
      return json(response, 200, await incidents.resolve(identity, requireUuid(match[1]), body.response)), true;
    }
    if (path === "/portal-admin/availability" && method === "GET") return json(response, 200, { items: await service.availability(identity) }), true;
    if (images && (match = path.match(/^\/portal-admin\/products\/([^/]+)\/image$/))) {
      const productId = requireUuid(match[1]);
      if (method === "PUT") {
        await images.set(identity, productId, validateImageBody(await readJson(request, 500_000)));
        return json(response, 200, { ok: true }), true;
      }
      if (method === "DELETE") {
        await images.remove(identity, productId);
        return json(response, 200, { ok: true }), true;
      }
    }
    if ((match = path.match(/^\/portal-admin\/products\/([^/]+)\/visibility$/)) && method === "PUT") {
      const body = await readJson(request, 200);
      assertAllowedKeys(body, ["visible"]);
      if (typeof body.visible !== "boolean") throw new HttpError("invalid_request", 400);
      await service.setVisibility(identity, requireUuid(match[1]), body.visible);
      return json(response, 200, { ok: true }), true;
    }
    if ((match = path.match(/^\/portal-admin\/products\/([^/]+)\/availability$/)) && method === "PUT") {
      const body = await readJson(request, 200);
      assertAllowedKeys(body, ["available"]);
      if (typeof body.available !== "boolean") throw new HttpError("invalid_request", 400);
      await service.setAvailability(identity, requireUuid(match[1]), body.available);
      return json(response, 200, { ok: true }), true;
    }
    if ((match = path.match(/^\/portal-admin\/orders\/([^/]+)\/confirm$/)) && method === "POST") {
      const body = await readJson(request, 1_000);
      assertAllowedKeys(body, ["deliverer"]);
      return json(response, 200, await service.confirm(identity, requireUuid(match[1]), body.deliverer, orders)), true;
    }
    if ((match = path.match(/^\/portal-admin\/orders\/([^/]+)\/reject$/)) && method === "POST") {
      const body = await readJson(request, 2_000);
      assertAllowedKeys(body, ["reason"]);
      return json(response, 200, await service.reject(identity, requireUuid(match[1]), body.reason)), true;
    }
    if ((match = path.match(/^\/portal-admin\/contacts\/([^/]+)\/account$/))) {
      const contactId = requireUuid(match[1]);
      if (method === "GET") return json(response, 200, { account: await service.getAccount(identity, contactId) }), true;
      if (method === "PUT") {
        const body = await readJson(request, 1_000);
        assertAllowedKeys(body, ["cutoffTime", "isActive", "resetPassword", "minOrder"]);
        if (body.minOrder !== undefined && (typeof body.minOrder !== "number" || !Number.isFinite(body.minOrder) || body.minOrder < 0 || body.minOrder > 100000)) throw new HttpError("invalid_request", 400);
        if (body.cutoffTime !== undefined && (typeof body.cutoffTime !== "string" || !TIME.test(body.cutoffTime))) throw new HttpError("invalid_request", 400);
        if (body.isActive !== undefined && typeof body.isActive !== "boolean") throw new HttpError("invalid_request", 400);
        if (body.resetPassword !== undefined && typeof body.resetPassword !== "boolean") throw new HttpError("invalid_request", 400);
        return json(response, 200, await service.saveAccount(identity, contactId, {
          ...(body.cutoffTime !== undefined ? { cutoffTime: body.cutoffTime as string } : {}),
          ...(body.isActive !== undefined ? { isActive: body.isActive as boolean } : {}),
          ...(body.resetPassword !== undefined ? { resetPassword: body.resetPassword as boolean } : {}),
          ...(body.minOrder !== undefined ? { minOrder: (body.minOrder as number).toFixed(2) } : {}),
        })), true;
      }
    }
    throw new HttpError("not_found", 404);
  };
}
