import type { AuthApplication } from "../auth/service.js";
import { bearerToken, readJson, requireUuid } from "../http/request.js";
import { json, noContent } from "../http/response.js";
import type { RouteHandler } from "../http/router.js";
import { FinanceService } from "./service.js";
import {
  financeRange,
  validatePurchase,
  validateRecurringExpense,
  validateStockAdjustment,
  validateStockLevel,
  validateFridgeStock,
  validatePotatoFridge,
  validatePotatoLevel,
  validateProductionRun,
} from "./validation.js";
import { PARTNER_ROLE } from "../authz/partner-policy.js";
import { resolveGuardHistoryFrom } from "../authz/guard.js";
export function createFinanceRoutes(
  auth: AuthApplication,
  finance: FinanceService,
): RouteHandler {
  return async ({ request, response, url }) => {
    if (url.pathname === "/purchase-documents" && request.method === "GET") {
      const id = await auth.authenticate(bearerToken(request));
      json(response, 200, await finance.listPendingDocuments(id));
      return true;
    }
    if (url.pathname === "/purchase-documents/rejected" && request.method === "GET") {
      const id = await auth.authenticate(bearerToken(request));
      json(response, 200, await finance.listRejectedDocuments(id));
      return true;
    }
    if (url.pathname === "/purchase-documents/reprocess-pending" && request.method === "POST") {
      const id = await auth.authenticate(bearerToken(request));
      json(response, 200, await finance.reprocessPendingPurchaseDocuments(id));
      return true;
    }
    if (url.pathname === "/purchase-documents/archive" && request.method === "POST") {
      const id = await auth.authenticate(bearerToken(request));
      const body = await readJson(request, 14_000_000);
      json(
        response,
        201,
        await finance.archiveDocument(id, {
          filename: body.filename,
          mimeType: body.mimeType,
          contentBase64: body.contentBase64,
        }),
      );
      return true;
    }
    if (url.pathname === "/purchase-documents" && request.method === "POST") {
      const id = await auth.authenticate(bearerToken(request)),
        body = await readJson(request, 14_000_000);
      json(
        response,
        201,
        await finance.uploadDocument(id, {
          filename: body.filename,
          mimeType: body.mimeType,
          contentBase64: body.contentBase64,
          documentId: body.documentId,
        }),
      );
      return true;
    }
    const metadata = url.pathname.match(/^\/purchase-documents\/([^/]+)\/metadata$/);
    if (metadata && request.method === "GET") {
      const id = await auth.authenticate(bearerToken(request));
      json(response, 200, await finance.getPendingDocument(id, requireUuid(metadata[1])));
      return true;
    }
    const restore = url.pathname.match(/^\/purchase-documents\/([^/]+)\/restore$/);
    if (restore && request.method === "POST") {
      const id = await auth.authenticate(bearerToken(request));
      await finance.restoreRejectedDocument(id, requireUuid(restore[1]));
      noContent(response);
      return true;
    }
    const doc = url.pathname.match(/^\/purchase-documents\/([^/]+)$/);
    if (doc && request.method === "DELETE") {
      const id = await auth.authenticate(bearerToken(request));
      await finance.rejectPendingDocument(id, requireUuid(doc[1]));
      noContent(response);
      return true;
    }
    if (doc && request.method === "GET") {
      const id = await auth.authenticate(bearerToken(request)),
        file = await finance.downloadDocument(id, requireUuid(doc[1]));
      response.setHeader("Content-Type", file.mimeType);
      response.setHeader(
        "Content-Disposition",
        `inline; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
      );
      response.end(file.body);
      return true;
    }
    const id = await auth.authenticate(bearerToken(request));
    if (url.pathname === "/finance/summary" && request.method === "GET") {
      json(
        response,
        200,
        await finance.summary(
          id,
          financeRange(url),
          // Los socios no ven pendientes de cobro/pago anteriores al corte de fechas.
          id.role === PARTNER_ROLE ? { notBefore: resolveGuardHistoryFrom() } : {},
        ),
      );
      return true;
    }
    const customerInsights = url.pathname.match(/^\/finance\/customers\/([^/]+)\/insights$/);
    if (customerInsights && request.method === "GET") {
      json(response, 200, await finance.customerInsights(id, requireUuid(customerInsights[1])));
      return true;
    }
    if (url.pathname === "/stats/explore" && request.method === "GET") {
      json(response, 200, await finance.exploreStats(id));
      return true;
    }
    if (url.pathname === "/stats/weekly-volume" && request.method === "GET") {
      json(response, 200, await finance.weeklyVolume(id));
      return true;
    }
    if (url.pathname === "/stats/live" && request.method === "GET") {
      json(response, 200, await finance.liveStats(id));
      return true;
    }
    if (url.pathname === "/finance/monthly" && request.method === "GET") {
      const raw = Number(url.searchParams.get("months") ?? 6),
        months = Number.isInteger(raw) && raw >= 1 && raw <= 24 ? raw : 6;
      json(response, 200, await finance.monthlySummary(id, months));
      return true;
    }
    if (url.pathname === "/purchases/registry-sync" && request.method === "POST") {
      json(response, 200, await finance.syncPurchaseRegistry(id));
      return true;
    }
    if (url.pathname === "/purchases/registry-status" && request.method === "GET") {
      json(response, 200, finance.purchaseRegistryStatus());
      return true;
    }
    if (url.pathname === "/stock/potato" && request.method === "GET") {
      const id = await auth.authenticate(bearerToken(request));
      json(response, 200, await finance.potatoOverview(id));
      return true;
    }
    if (url.pathname === "/stock/potato/level" && request.method === "POST") {
      const id = await auth.authenticate(bearerToken(request));
      json(response, 200, await finance.setPotatoLevel(id, validatePotatoLevel(await readJson(request))));
      return true;
    }
    if (url.pathname === "/stock/potato/fridge" && request.method === "POST") {
      const id = await auth.authenticate(bearerToken(request));
      json(response, 200, await finance.adjustPotatoFridge(id, validatePotatoFridge(await readJson(request))));
      return true;
    }
    if (url.pathname === "/stock" && request.method === "GET") {
      json(response, 200, await finance.stock(id));
      return true;
    }
    if (url.pathname === "/stock/movements" && request.method === "GET") {
      const product = url.searchParams.get("productId");
      json(
        response,
        200,
        await finance.stockMovements(id, product ? requireUuid(product) : undefined),
      );
      return true;
    }
    if (url.pathname === "/stock/adjustments" && request.method === "POST") {
      json(
        response,
        201,
        await finance.addStockAdjustment(
          id,
          validateStockAdjustment(await readJson(request)),
        ),
      );
      return true;
    }
    if (url.pathname === "/stock/fridge" && request.method === "POST") {
      json(response, 200, await finance.setFridgeStock(id, validateFridgeStock(await readJson(request))));
      return true;
    }
    if (url.pathname === "/stock/level" && request.method === "POST") {
      json(
        response,
        200,
        await finance.setStockLevel(id, validateStockLevel(await readJson(request))),
      );
      return true;
    }
    if (url.pathname === "/production-runs" && request.method === "GET") {
      json(response,200,await finance.productionRuns(id)); return true;
    }
    if (url.pathname === "/production-runs" && request.method === "POST") {
      json(response,201,await finance.createProductionRun(id,validateProductionRun(await readJson(request)))); return true;
    }
    if (url.pathname === "/purchases/export" && request.method === "GET") {
      json(
        response,
        200,
        await finance.exportConfirmedPurchases(id, financeRange(url)),
      );
      return true;
    }
    if (url.pathname === "/purchases" && request.method === "GET") {
      json(response, 200, await finance.listPurchases(id, financeRange(url)));
      return true;
    }
    if (url.pathname === "/purchases" && request.method === "POST") {
      json(
        response,
        201,
        await finance.createPurchase(
          id,
          validatePurchase(await readJson(request)),
        ),
      );
      return true;
    }
    const p = url.pathname.match(
      /^\/purchases\/([^/]+)(?:\/(confirm|cancel))?$/,
    );
    if (p) {
      const pid = requireUuid(p[1]);
      if (request.method === "GET" && !p[2]) {
        json(response, 200, await finance.getPurchase(id, pid));
        return true;
      }
      if (request.method === "DELETE" && !p[2]) {
        await finance.deletePurchase(id, pid);
        noContent(response);
        return true;
      }
      if (request.method === "POST" && p[2]) {
        json(
          response,
          200,
          await finance.transitionPurchase(
            id,
            pid,
            p[2] === "confirm" ? "confirmed" : "cancelled",
          ),
        );
        return true;
      }
    }
    if (url.pathname === "/recurring-expenses" && request.method === "GET") {
      json(response, 200, await finance.listRecurring(id));
      return true;
    }
    if (url.pathname === "/recurring-expenses" && request.method === "POST") {
      json(
        response,
        201,
        await finance.createRecurring(
          id,
          validateRecurringExpense(await readJson(request)),
        ),
      );
      return true;
    }
    const rec = url.pathname.match(/^\/recurring-expenses\/([^/]+)$/);
    if (rec && request.method === "DELETE") {
      await finance.deactivateRecurring(id, requireUuid(rec[1]));
      noContent(response);
      return true;
    }
    return false;
  };
}
