import type { Pool } from "pg";
import { withTenantTransaction } from "../database/client.js";
import { assertAllowedKeys } from "../domain/validation.js";
import { HttpError } from "../http/errors.js";
import { log } from "../observability/logger.js";
import { addDays, madridNow } from "./window.js";
import { validatePortalOrder, type PortalIdentity, type PortalOrderInput, type PortalService } from "./service.js";

const MAX_STANDING_PER_ACCOUNT = 7;
/** Se genera el pedido cuando faltan como mucho estos días para la entrega. */
const GENERATE_DAYS_AHEAD = 3;

export interface StandingInput extends Omit<PortalOrderInput, "deliveryDate"> {
  weekday: number;
}

export interface StandingView {
  id: string;
  weekday: number;
  deliveryFrom: string;
  deliveryTo: string;
  wantsInvoice: boolean;
  notes: string | null;
  isActive: boolean;
  nextDate: string;
  lines: Array<{ productId: string; name: string; quantity: string }>;
}

export function validateStanding(body: Record<string, unknown>): StandingInput {
  assertAllowedKeys(body, ["weekday", "deliveryFrom", "deliveryTo", "wantsInvoice", "notes", "lines"]);
  const weekday = body.weekday;
  if (typeof weekday !== "number" || !Number.isInteger(weekday) || weekday < 1 || weekday > 7) throw new HttpError("invalid_request", 400);
  const { weekday: _weekday, ...rest } = body;
  // Se reutiliza la validación del pedido normal (horario, líneas, cantidades); la fecha es solo de relleno.
  const { deliveryDate: _date, ...order } = validatePortalOrder({ ...rest, deliveryDate: "2000-01-01" });
  return { ...order, weekday };
}

/** Día de la semana ISO (1 = lunes … 7 = domingo) de una fecha YYYY-MM-DD. */
export const isoWeekday = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;

/** Próxima fecha (estrictamente futura) que cae en ese día de la semana. */
export function nextOccurrence(today: string, weekday: number): string {
  return addDays(today, ((weekday - isoWeekday(today) + 7) % 7) || 7);
}

const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export class PortalStandingService {
  constructor(private readonly pool: Pool, private readonly portal: PortalService, private readonly now: () => Date = () => new Date()) {}

  private tenant(identity: PortalIdentity) {
    return { companyId: identity.companyId, userId: identity.accountId };
  }

  async list(identity: PortalIdentity): Promise<StandingView[]> {
    const today = madridNow(this.now()).date;
    return withTenantTransaction(this.pool, this.tenant(identity), async (client) => {
      const rows = await client.query<Omit<StandingView, "lines" | "nextDate">>(
        `select id, weekday::int weekday, to_char(delivery_from, 'HH24:MI') "deliveryFrom", to_char(delivery_to, 'HH24:MI') "deliveryTo",
                wants_invoice "wantsInvoice", notes, is_active "isActive"
           from portal_standing_orders where account_id = $1 order by weekday, created_at`,
        [identity.accountId],
      );
      if (!rows.rowCount) return [];
      const lines = await client.query<{ standingId: string; productId: string; name: string; quantity: string }>(
        `select l.standing_id "standingId", l.product_id "productId", p.name, l.quantity::text quantity
           from portal_standing_order_lines l join products p on p.company_id = l.company_id and p.id = l.product_id
          where l.standing_id = any($1::uuid[]) order by lower(p.name)`,
        [rows.rows.map((row) => row.id)],
      );
      return rows.rows.map((row) => ({
        ...row,
        nextDate: nextOccurrence(today, row.weekday),
        lines: lines.rows.filter((line) => line.standingId === row.id).map(({ standingId: _s, ...line }) => line),
      }));
    });
  }

  async create(identity: PortalIdentity, input: StandingInput): Promise<StandingView[]> {
    await withTenantTransaction(this.pool, this.tenant(identity), async (client) => {
      const count = await client.query<{ n: number }>("select count(*)::int n from portal_standing_orders where account_id = $1", [identity.accountId]);
      if ((count.rows[0]?.n ?? 0) >= MAX_STANDING_PER_ACCOUNT) throw new HttpError("portal_too_many_orders", 429);
      // Solo productos que el cliente tiene en su catálogo.
      const allowed = await client.query<{ id: string }>(
        `select p.id from products p join contact_product_prices cpp on cpp.company_id = p.company_id and cpp.product_id = p.id and cpp.contact_id = $2 and cpp.is_active = true
          where p.is_active = true and p.id = any($1::uuid[])`,
        [input.lines.map((line) => line.productId), identity.contactId],
      );
      if (allowed.rowCount !== input.lines.length) throw new HttpError("portal_product_unavailable", 422);
      const created = await client.query<{ id: string }>(
        `insert into portal_standing_orders(company_id, account_id, contact_id, weekday, delivery_from, delivery_to, wants_invoice, notes)
         values ($1, $2, $3, $4, $5::time, $6::time, $7, $8) returning id`,
        [identity.companyId, identity.accountId, identity.contactId, input.weekday, input.deliveryFrom, input.deliveryTo, input.wantsInvoice, input.notes],
      );
      for (const line of input.lines) {
        await client.query(
          "insert into portal_standing_order_lines(company_id, standing_id, product_id, quantity) values ($1, $2, $3, $4)",
          [identity.companyId, created.rows[0]!.id, line.productId, line.quantity],
        );
      }
    });
    return this.list(identity);
  }

  async setActive(identity: PortalIdentity, id: string, isActive: boolean): Promise<StandingView[]> {
    await withTenantTransaction(this.pool, this.tenant(identity), async (client) => {
      const result = await client.query("update portal_standing_orders set is_active = $3 where id = $1 and account_id = $2", [id, identity.accountId, isActive]);
      if (!result.rowCount) throw new HttpError("not_found", 404);
    });
    return this.list(identity);
  }

  async remove(identity: PortalIdentity, id: string): Promise<StandingView[]> {
    await withTenantTransaction(this.pool, this.tenant(identity), async (client) => {
      const result = await client.query("delete from portal_standing_orders where id = $1 and account_id = $2", [id, identity.accountId]);
      if (!result.rowCount) throw new HttpError("not_found", 404);
    });
    return this.list(identity);
  }

  /**
   * Crea los pedidos fijos que toquen: uno por plantilla activa cuando faltan ≤ 3 días para su próxima entrega.
   * Quedan «por confirmar» como cualquier pedido del portal. Devuelve cuántos ha creado.
   */
  async generateDue(): Promise<number> {
    const today = madridNow(this.now()).date;
    const due = await this.pool.query<{
      standing_id: string; account_id: string; company_id: string; contact_id: string; contact_name: string; cutoff_time: string;
      weekday: number; delivery_from: string; delivery_to: string; wants_invoice: boolean; notes: string | null; last_generated_for: string | null;
      lines: Array<{ productId: string; quantity: string }>;
    }>("select standing_id, account_id, company_id, contact_id, contact_name, cutoff_time::text, weekday::int, delivery_from::text, delivery_to::text, wants_invoice, notes, last_generated_for::text, lines from portal_due_standing_orders()");
    let created = 0;
    for (const row of due.rows) {
      const date = nextOccurrence(today, row.weekday);
      if (daysBetween(today, date) > GENERATE_DAYS_AHEAD) continue;
      if (row.last_generated_for && row.last_generated_for >= date) continue;
      const identity: PortalIdentity = {
        accountId: row.account_id, companyId: row.company_id, contactId: row.contact_id, contactName: row.contact_name, cutoffTime: row.cutoff_time,
      };
      const mark = () => withTenantTransaction(this.pool, this.tenant(identity), (client) =>
        client.query("update portal_standing_orders set last_generated_for = $2 where id = $1", [row.standing_id, date]));
      try {
        // Lo agotado o retirado del catálogo se omite; si no queda nada, esta semana no hay pedido.
        const available = new Set((await this.portal.catalog(identity)).filter((item) => !item.unavailable).map((item) => item.productId));
        const lines = row.lines.filter((line) => available.has(line.productId));
        if (!lines.length) { await mark(); continue; }
        await this.portal.createOrder(identity, {
          deliveryDate: date,
          deliveryFrom: row.delivery_from.slice(0, 5),
          deliveryTo: row.delivery_to.slice(0, 5),
          wantsInvoice: row.wants_invoice,
          notes: ["Pedido fijo semanal (creado automáticamente).", row.notes].filter(Boolean).join(" "),
          lines,
        }, { system: true });
        await mark();
        created += 1;
      } catch (error) {
        // Fecha fuera de ventana (p. ej. ajo pelado a menos de 48 h): se reintenta en la siguiente pasada o se pierde esa semana.
        if (error instanceof HttpError && error.code === "portal_date_not_allowed") continue;
        log("warn", { event: "portal.standing.failed", standingId: row.standing_id, error: error instanceof HttpError ? error.code : "unexpected" });
        if (error instanceof HttpError) await mark().catch(() => undefined);
      }
    }
    return created;
  }
}
