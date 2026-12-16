import { createHash, randomBytes, randomInt } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { SessionIdentity } from "../auth/repository.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { LoginRateLimiter } from "../auth/rate-limit.js";
import { withTenantTransaction } from "../database/client.js";
import { assertAllowedKeys } from "../domain/validation.js";
import { HttpError, isPostgresUniqueViolation } from "../http/errors.js";
import { actorName, optionalTextValue, positiveDecimal, uuidValue } from "../workspace/common.js";
import { optionalDeliverer, type OrdersService, type OrderCreate } from "../workspace/orders.js";
import { orderWindow, slotsText } from "./window.js";
import { visibleProducts } from "./visibility.js";
import { productRules, validDeliveryWindow, windowText } from "./rules.js";

const SESSION_DAYS = 30;
const MAX_ORDERS_PER_DAY = 20;
const MAX_LINES = 40;
const MAX_QUANTITY = 2000;

export interface PortalIdentity {
  accountId: string;
  companyId: string;
  contactId: string;
  contactName: string;
  cutoffTime: string;
}

export interface PortalNotifier {
  newOrder(summary: PortalOrderSummary): Promise<void>;
}

export interface PortalOrderSummary {
  contactName: string;
  deliveryDate: string;
  slots: string;
  wantsInvoice: boolean;
  lines: number;
  total: string;
}

export interface CatalogItem {
  productId: string;
  name: string;
  /** Unidad en que se pide: kg, bolsa o unidad. */
  orderUnit: "kg" | "bolsa" | "unidad";
  /** Texto de la presentación, p. ej. "bolsa de 2,5 kg". */
  unitLabel: string;
  /** Precio por kg, sin IVA (null si se vende por unidad o es "a consultar"). */
  pricePerKg: string | null;
  /** Kg que trae cada unidad de pedido (bolsa de 2,5 kg → 2.5); null si no aplica. */
  kgPerUnit: number | null;
  /** Precio por unidad de pedido, sin IVA (null si el precio es "a consultar"). */
  price: string | null;
  priceOnRequest: boolean;
  /** El equipo lo ha marcado como agotado: se ve pero no se puede pedir. */
  unavailable: boolean;
  /** Marca de versión de la foto (cambia al subir otra); null si no tiene foto. */
  imageVersion: number | null;
  /** Días mínimos de antelación (1 = desde mañana, 2 = 48 h). */
  leadDays: number;
  taxRate: string;
}

export interface PortalOrderLineView {
  productId: string;
  description: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  lineSubtotal: string;
  priceOnRequest: boolean;
  pricePerKg: string | null;
  kgPerUnit: string | null;
}

export interface PortalOrderView {
  id: string;
  /** Estado que ve el cliente. */
  state: "received" | "confirmed" | "prepared" | "delivered" | "rejected" | "cancelled";
  deliveryDate: string;
  /** Horario orientativo que pidió el cliente ("09:30 – 10:00"); vacío si no indicó. */
  deliveryFrom: string | null;
  deliveryTo: string | null;
  timeText: string;
  wantsInvoice: boolean;
  notes: string | null;
  rejectReason: string | null;
  subtotal: string;
  taxTotal: string;
  total: string;
  createdAt: string;
  lines: PortalOrderLineView[];
}

export interface PortalOrderInput {
  deliveryDate: string;
  deliveryFrom: string;
  deliveryTo: string;
  wantsInvoice: boolean;
  notes: string | null;
  lines: Array<{ productId: string; quantity: string }>;
}

export interface AdminPortalOrder extends PortalOrderView {
  contactId: string;
  contactName: string;
  status: "pending" | "confirmed" | "rejected" | "cancelled";
  confirmedOrderId: string | null;
  decidedByName: string | null;
}

export interface PortalAccountView {
  contactId: string;
  username: string;
  isActive: boolean;
  cutoffTime: string;
  /** Pedido mínimo (base, sin IVA). "0.00" = sin mínimo. */
  minOrder: string;
  lastLoginAt: string | null;
}

export interface CredentialsInput {
  currentPassword: string;
  newUsername?: string;
  newPassword?: string;
}

const USERNAME = /^[a-z0-9][a-z0-9._-]{2,39}$/;
export function validateCredentials(body: Record<string, unknown>): CredentialsInput {
  assertAllowedKeys(body, ["currentPassword", "newUsername", "newPassword"]);
  if (typeof body.currentPassword !== "string" || body.currentPassword.length < 1 || body.currentPassword.length > 128) throw new HttpError("invalid_request", 400);
  const out: CredentialsInput = { currentPassword: body.currentPassword };
  if (body.newUsername !== undefined) {
    if (typeof body.newUsername !== "string") throw new HttpError("invalid_request", 400);
    const username = body.newUsername.trim().toLowerCase();
    if (!USERNAME.test(username)) throw new HttpError("invalid_request", 400);
    out.newUsername = username;
  }
  if (body.newPassword !== undefined) {
    if (typeof body.newPassword !== "string" || body.newPassword.length < 8 || body.newPassword.length > 128) throw new HttpError("invalid_request", 400);
    out.newPassword = body.newPassword;
  }
  if (out.newUsername === undefined && out.newPassword === undefined) throw new HttpError("invalid_request", 400);
  return out;
}

const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");
const cents = (value: number): number => Math.round(value);
const money = (value: number): string => (value / 100).toFixed(2);

export function validatePortalOrder(body: Record<string, unknown>): PortalOrderInput {
  assertAllowedKeys(body, ["deliveryDate", "deliveryFrom", "deliveryTo", "wantsInvoice", "notes", "lines"]);
  if (typeof body.deliveryDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.deliveryDate)) throw new HttpError("invalid_request", 400);
  if (!validDeliveryWindow(body.deliveryFrom, body.deliveryTo)) throw new HttpError("invalid_request", 400);
  if (typeof body.wantsInvoice !== "boolean") throw new HttpError("invalid_request", 400);
  if (!Array.isArray(body.lines) || body.lines.length < 1 || body.lines.length > MAX_LINES) throw new HttpError("invalid_request", 400);
  const merged = new Map<string, number>();
  for (const raw of body.lines) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new HttpError("invalid_request", 400);
    const line = raw as Record<string, unknown>;
    assertAllowedKeys(line, ["productId", "quantity"]);
    const productId = uuidValue(line.productId);
    const quantity = Number(positiveDecimal(line.quantity, 6, 3));
    merged.set(productId, (merged.get(productId) ?? 0) + quantity);
  }
  const lines = [...merged].map(([productId, quantity]) => {
    if (quantity > MAX_QUANTITY) throw new HttpError("invalid_request", 400);
    return { productId, quantity: String(Math.round(quantity * 1000) / 1000) };
  });
  return {
    deliveryDate: body.deliveryDate,
    deliveryFrom: body.deliveryFrom as string,
    deliveryTo: body.deliveryTo as string,
    wantsInvoice: body.wantsInvoice,
    notes: optionalTextValue(body.notes, 500) ?? null,
    lines,
  };
}

/** Usuario a partir del nombre comercial: minúsculas, sin acentos ni símbolos. */
export function usernameBase(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 20);
  return slug.length >= 3 ? slug : `cliente${slug}`;
}

const PASSWORD_ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function generatePassword(): string {
  const group = () => Array.from({ length: 4 }, () => PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)]).join("");
  return `${group()}-${group()}-${group()}-${group()}`;
}

function orderUnitOf(unit: string, packageKind: string, unitsPerPackage: string | null): { orderUnit: "kg" | "bolsa" | "unidad"; factor: number; label: string; kgPerUnit: number | null } {
  const perPackage = Number(unitsPerPackage);
  if (unit === "kg" && ["bag", "sack"].includes(packageKind) && perPackage > 0) {
    return { orderUnit: "bolsa", factor: perPackage, label: `bolsa de ${String(perPackage).replace(".", ",")} kg`, kgPerUnit: perPackage };
  }
  if (unit === "kg") return { orderUnit: "kg", factor: 1, label: "kg", kgPerUnit: 1 };
  return { orderUnit: "unidad", factor: 1, label: unit === "box" ? "caja" : "unidad", kgPerUnit: null };
}

const trimPrice = (value: number): string => (Math.round(value * 10_000) / 10_000).toFixed(4).replace(/0{1,2}$/, "");

interface CatalogRow {
  id: string;
  name: string;
  unit: string;
  packageKind: string;
  unitsPerPackage: string | null;
  price: string | null;
  taxRate: string;
  unavailable: boolean;
  imageVersion: string | null;
}

export class PortalService {
  private readonly limiter = new LoginRateLimiter(10, 15 * 60_000);
  /** Freno global: el hash de contraseñas cuesta CPU, así que se acota el total de intentos de login por minuto, sean del usuario que sean. */
  private readonly globalLimiter = new LoginRateLimiter(240, 60_000);
  private dummyHash: Promise<string> | undefined;

  constructor(
    private readonly pool: Pool,
    private readonly notifier?: PortalNotifier,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private tenant(identity: PortalIdentity) {
    return { companyId: identity.companyId, userId: identity.accountId };
  }

  // ── Acceso del cliente ─────────────────────────────────────────────────────
  async login(username: string, password: string, rateKey: string): Promise<{ token: string; expiresAt: string; name: string }> {
    const key = `${rateKey}|${username.toLowerCase()}`;
    if (!this.globalLimiter.consume("all") || !this.limiter.consume(key)) throw new HttpError("portal_too_many_attempts", 429);
    const found = await this.pool.query<{
      account_id: string; company_id: string; password_hash: string; is_active: boolean; locked_until: Date | null; contact_name: string;
    }>("select * from portal_lookup_account($1)", [username.toLowerCase()]);
    const account = found.rows[0];
    if (!account) {
      // Tiempo parecido al de una cuenta real, para no revelar qué usuarios existen.
      this.dummyHash ??= hashPassword(randomBytes(16).toString("hex"));
      await verifyPassword(await this.dummyHash, password);
      throw new HttpError("portal_invalid_credentials", 401);
    }
    if (account.locked_until && account.locked_until.getTime() > this.now().getTime()) throw new HttpError("portal_account_locked", 429);
    const ok = account.is_active && (await verifyPassword(account.password_hash, password));
    await this.pool.query("select portal_record_login($1, $2)", [account.account_id, ok]);
    if (!ok) throw new HttpError("portal_invalid_credentials", 401);
    this.limiter.reset(key);
    const token = `pt_${randomBytes(32).toString("base64url")}`;
    const expiresAt = new Date(this.now().getTime() + SESSION_DAYS * 86_400_000);
    await withTenantTransaction(this.pool, { companyId: account.company_id, userId: account.account_id }, async (client) => {
      await client.query("delete from portal_sessions where account_id = $1 and expires_at < now()", [account.account_id]);
      await client.query(
        "insert into portal_sessions(company_id, account_id, token_hash, expires_at) values ($1, $2, $3, $4)",
        [account.company_id, account.account_id, sha256(token), expiresAt],
      );
    });
    return { token, expiresAt: expiresAt.toISOString(), name: account.contact_name };
  }

  async authenticate(token: string): Promise<PortalIdentity> {
    if (!token.startsWith("pt_") || token.length > 100) throw new HttpError("portal_unauthorized", 401);
    const result = await this.pool.query<{
      account_id: string; company_id: string; contact_id: string; contact_name: string; cutoff_time: string;
    }>("select * from portal_resolve_session($1)", [sha256(token)]);
    const row = result.rows[0];
    if (!row) throw new HttpError("portal_unauthorized", 401);
    return { accountId: row.account_id, companyId: row.company_id, contactId: row.contact_id, contactName: row.contact_name, cutoffTime: row.cutoff_time };
  }

  async logout(identity: PortalIdentity, token: string): Promise<void> {
    await withTenantTransaction(this.pool, this.tenant(identity), (client) =>
      client.query("delete from portal_sessions where token_hash = $1", [sha256(token)]));
  }

  async me(identity: PortalIdentity) {
    const window = orderWindow(this.now(), identity.cutoffTime);
    const account = await withTenantTransaction(this.pool, this.tenant(identity), (client) =>
      client.query<{ username: string; changed: boolean; minOrder: string }>(
        "select username, credentials_changed_at is not null changed, min_order::text \"minOrder\" from portal_accounts where id = $1",
        [identity.accountId],
      ));
    return {
      name: identity.contactName,
      username: account.rows[0]?.username ?? "",
      credentialsChanged: account.rows[0]?.changed ?? false,
      minOrder: account.rows[0]?.minOrder ?? "0.00",
      cutoffTime: identity.cutoffTime.slice(0, 5),
      minDate: window.minDate,
      maxDate: window.maxDate,
      afterCutoff: window.afterCutoff,
      /** Primer día posible según la antelación del pedido (1 = mañana, 2 = 48 h). */
      minDateByLead: {
        "1": orderWindow(this.now(), identity.cutoffTime, 1).minDate,
        "2": orderWindow(this.now(), identity.cutoffTime, 2).minDate,
      },
    };
  }

  /** El cliente cambia su usuario y/o contraseña. Exige la contraseña actual y cierra el resto de sesiones. */
  async changeCredentials(identity: PortalIdentity, token: string, input: CredentialsInput): Promise<{ username: string }> {
    const key = `change|${identity.accountId}`;
    if (!this.limiter.consume(key)) throw new HttpError("portal_too_many_attempts", 429);
    const username = await withTenantTransaction(this.pool, this.tenant(identity), async (client) => {
      const found = await client.query<{ password_hash: string; username: string }>(
        "select password_hash, username from portal_accounts where id = $1 for update", [identity.accountId]);
      const account = found.rows[0];
      if (!account || !(await verifyPassword(account.password_hash, input.currentPassword))) throw new HttpError("portal_wrong_password", 403);
      const nextUsername = input.newUsername ?? account.username;
      const nextHash = input.newPassword ? await hashPassword(input.newPassword) : account.password_hash;
      try {
        await client.query(
          "update portal_accounts set username = $2, password_hash = $3, credentials_changed_at = now() where id = $1",
          [identity.accountId, nextUsername, nextHash],
        );
      } catch (error) {
        if (isPostgresUniqueViolation(error)) throw new HttpError("portal_username_taken", 409);
        throw error;
      }
      if (input.newPassword) await client.query("delete from portal_sessions where account_id = $1 and token_hash <> $2", [identity.accountId, sha256(token)]);
      return nextUsername;
    });
    this.limiter.reset(key);
    return { username };
  }

  // ── Catálogo y pedidos ─────────────────────────────────────────────────────
  private async catalogRows(client: PoolClient, contactId: string, productIds?: string[]): Promise<CatalogRow[]> {
    return visibleProducts<CatalogRow>(client, contactId,
      `p.id, p.name, p.unit, p.package_kind "packageKind", p.units_per_package::text "unitsPerPackage",
              cpp.price::text price, p.tax_rate::text "taxRate",
              exists(select 1 from portal_unavailable u where u.company_id = p.company_id and u.product_id = p.id) unavailable,
              (select extract(epoch from i.updated_at)::bigint::text from product_images i where i.company_id = p.company_id and i.product_id = p.id) "imageVersion"`,
      productIds);
  }

  private catalogItem(row: CatalogRow): CatalogItem {
    const { orderUnit, factor, label, kgPerUnit } = orderUnitOf(row.unit, row.packageKind, row.unitsPerPackage);
    const rules = productRules(row.name);
    return {
      productId: row.id,
      name: row.name,
      orderUnit,
      unitLabel: label,
      pricePerKg: rules.priceOnRequest || kgPerUnit === null || row.price === null ? null : trimPrice(Number(row.price)),
      kgPerUnit,
      price: rules.priceOnRequest || row.price === null ? null : trimPrice(Number(row.price) * factor),
      priceOnRequest: rules.priceOnRequest,
      unavailable: row.unavailable,
      imageVersion: row.imageVersion ? Number(row.imageVersion) : null,
      leadDays: rules.leadDays,
      taxRate: String(Number(row.taxRate)),
    };
  }

  async catalog(identity: PortalIdentity): Promise<CatalogItem[]> {
    return withTenantTransaction(this.pool, this.tenant(identity), async (client) =>
      (await this.catalogRows(client, identity.contactId)).map((row) => this.catalogItem(row)));
  }

  async createOrder(identity: PortalIdentity, input: PortalOrderInput, options: { system?: boolean } = {}): Promise<PortalOrderView> {
    const view = await withTenantTransaction(this.pool, this.tenant(identity), async (client) => {
      const recent = await client.query<{ n: number }>(
        "select count(*)::int n from portal_orders where account_id = $1 and created_at > now() - interval '24 hours'",
        [identity.accountId],
      );
      if (!options.system && (recent.rows[0]?.n ?? 0) >= MAX_ORDERS_PER_DAY) throw new HttpError("portal_too_many_orders", 429);
      const rows = await this.catalogRows(client, identity.contactId, input.lines.map((line) => line.productId));
      const byId = new Map(rows.map((row) => [row.id, row]));
      // Antelación: la del producto que más pide (p. ej. ajo/cebolla pelados: 48 h).
      const lead = Math.max(1, ...rows.map((row) => productRules(row.name).leadDays));
      const window = orderWindow(this.now(), identity.cutoffTime, lead);
      if (input.deliveryDate < window.minDate || input.deliveryDate > window.maxDate) throw new HttpError("portal_date_not_allowed", 409);
      let subtotal = 0;
      let tax = 0;
      const priced = input.lines.map((line) => {
        const row = byId.get(line.productId);
        if (!row || row.unavailable) throw new HttpError("portal_product_unavailable", 422);
        const item = this.catalogItem(row);
        // Verdura "a consultar": se pide sin precio y no suma al total.
        const lineCents = item.price === null ? 0 : cents(Number(line.quantity) * Number(item.price) * 100);
        subtotal += lineCents;
        tax += cents((lineCents * Number(item.taxRate)) / 100);
        return { row, item, quantity: line.quantity, lineCents };
      });
      // Pedido mínimo: sobre lo que ya tiene precio; si lleva verdura «a consultar» no se puede saber el total, así que no se exige.
      const minimum = Number((await client.query<{ m: string }>("select min_order::text m from portal_accounts where id = $1", [identity.accountId])).rows[0]?.m ?? 0);
      if (minimum > 0 && !priced.some((line) => line.item.priceOnRequest) && subtotal < Math.round(minimum * 100)) throw new HttpError("portal_below_minimum", 422);
      const created = await client.query<{ id: string }>(
        `insert into portal_orders(company_id, contact_id, account_id, delivery_date, delivery_from, delivery_to, wants_invoice, notes, subtotal, tax_total, total)
         values ($1, $2, $3, $4, $5::time, $6::time, $7, $8, $9, $10, $11) returning id`,
        [identity.companyId, identity.contactId, identity.accountId, input.deliveryDate, input.deliveryFrom, input.deliveryTo, input.wantsInvoice, input.notes,
          money(subtotal), money(tax), money(subtotal + tax)],
      );
      const id = created.rows[0]!.id;
      let position = 1;
      for (const line of priced) {
        await client.query(
          `insert into portal_order_lines(company_id, order_id, position, product_id, description, unit, quantity, unit_price, tax_rate, line_subtotal, price_on_request, price_per_kg, kg_per_unit)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [identity.companyId, id, position++, line.row.id, line.item.name.slice(0, 200), line.item.orderUnit, line.quantity,
            line.item.price ?? "0", line.item.taxRate, money(line.lineCents), line.item.priceOnRequest, line.item.pricePerKg, line.item.kgPerUnit],
        );
      }
      return this.loadOrder(client, id);
    });
    void this.notifier?.newOrder({
      contactName: identity.contactName,
      deliveryDate: view.deliveryDate,
      slots: view.timeText,
      wantsInvoice: view.wantsInvoice,
      lines: view.lines.length,
      total: view.total,
    }).catch(() => undefined);
    return view;
  }

  private async loadOrder(client: PoolClient, id: string): Promise<PortalOrderView> {
    return (await this.loadOrders(client, "o.id = $1", [id]))[0]!;
  }

  private async loadOrders(client: PoolClient, where: string, params: unknown[], limit = 100): Promise<AdminPortalOrder[]> {
    const orders = await client.query<{
      id: string; contactId: string; contactName: string; status: AdminPortalOrder["status"]; deliveryDate: string; deliveryFrom: string | null; deliveryTo: string | null; slots: string[];
      wantsInvoice: boolean; notes: string | null; rejectReason: string | null; subtotal: string; taxTotal: string; total: string;
      createdAt: string; confirmedOrderId: string | null; decidedByName: string | null; realStatus: string | null; deliveredAt: string | null;
    }>(
      `select o.id, o.contact_id "contactId", coalesce(c.trade_name, c.legal_name) "contactName", o.status, o.delivery_date::text "deliveryDate",
              to_char(o.delivery_from, 'HH24:MI') "deliveryFrom", to_char(o.delivery_to, 'HH24:MI') "deliveryTo", o.slots, o.wants_invoice "wantsInvoice", o.notes, o.reject_reason "rejectReason", o.subtotal::text subtotal,
              o.tax_total::text "taxTotal", o.total::text total, o.created_at::text "createdAt", o.confirmed_order_id "confirmedOrderId",
              o.decided_by_name "decidedByName", co.status "realStatus", co.delivered_at::text "deliveredAt"
         from portal_orders o
         join contacts c on c.company_id = o.company_id and c.id = o.contact_id
         left join customer_orders co on co.company_id = o.company_id and co.id = o.confirmed_order_id
        where ${where}
        order by o.created_at desc
        limit ${Math.min(limit, 200)}`,
      params,
    );
    if (!orders.rowCount) return [];
    const lines = await client.query<{ orderId: string; productId: string; description: string; unit: string; quantity: string; unitPrice: string; lineSubtotal: string; priceOnRequest: boolean; pricePerKg: string | null; kgPerUnit: string | null }>(
      `select order_id "orderId", product_id "productId", description, unit, quantity::text quantity, unit_price::text "unitPrice", line_subtotal::text "lineSubtotal",
              price_on_request "priceOnRequest", price_per_kg::text "pricePerKg", kg_per_unit::text "kgPerUnit"
         from portal_order_lines where order_id = any($1::uuid[]) order by position`,
      [orders.rows.map((row) => row.id)],
    );
    return orders.rows.map((row) => {
      let state: PortalOrderView["state"] = "received";
      if (row.status === "rejected") state = "rejected";
      else if (row.status === "cancelled") state = "cancelled";
      else if (row.status === "confirmed") {
        state = row.deliveredAt ? "delivered" : row.realStatus === "completed" ? "prepared" : "confirmed";
      }
      return {
        id: row.id, state, status: row.status, contactId: row.contactId, contactName: row.contactName, deliveryDate: row.deliveryDate,
        deliveryFrom: row.deliveryFrom, deliveryTo: row.deliveryTo, timeText: windowText(row.deliveryFrom, row.deliveryTo) || slotsText(row.slots), wantsInvoice: row.wantsInvoice, notes: row.notes, rejectReason: row.rejectReason, subtotal: row.subtotal,
        taxTotal: row.taxTotal, total: row.total, createdAt: row.createdAt, confirmedOrderId: row.confirmedOrderId,
        decidedByName: row.decidedByName,
        lines: lines.rows.filter((line) => line.orderId === row.id).map(({ orderId: _orderId, ...line }) => line),
      };
    });
  }

  async listOrders(identity: PortalIdentity): Promise<PortalOrderView[]> {
    return withTenantTransaction(this.pool, this.tenant(identity), (client) =>
      this.loadOrders(client, "o.account_id = $1", [identity.accountId], 100));
  }

  async cancelOrder(identity: PortalIdentity, id: string): Promise<PortalOrderView> {
    return withTenantTransaction(this.pool, this.tenant(identity), async (client) => {
      const result = await client.query(
        "update portal_orders set status = 'cancelled' where id = $1 and account_id = $2 and status = 'pending'",
        [id, identity.accountId],
      );
      if (!result.rowCount) throw new HttpError("conflict", 409);
      return this.loadOrder(client, id);
    });
  }

  // ── Gestión desde la app (equipo) ──────────────────────────────────────────
  async getAccount(identity: SessionIdentity, contactId: string): Promise<PortalAccountView | null> {
    return withTenantTransaction(this.pool, identity, async (client) => {
      const result = await client.query<PortalAccountView>(
        `select contact_id "contactId", username, is_active "isActive", to_char(cutoff_time, 'HH24:MI') "cutoffTime", min_order::text "minOrder", last_login_at::text "lastLoginAt"
           from portal_accounts where contact_id = $1`,
        [contactId],
      );
      return result.rows[0] ?? null;
    });
  }

  /** Crea el acceso (devuelve usuario y contraseña UNA vez) o actualiza hora límite / estado. */
  async saveAccount(
    identity: SessionIdentity,
    contactId: string,
    patch: { cutoffTime?: string; isActive?: boolean; resetPassword?: boolean; minOrder?: string },
  ): Promise<PortalAccountView & { password?: string }> {
    const password = generatePassword();
    const passwordHash = await hashPassword(password);
    return withTenantTransaction(this.pool, identity, async (client) => {
      const contact = await client.query<{ name: string; isSupplier: boolean }>(
        "select coalesce(trade_name, legal_name) name, false \"isSupplier\" from contacts where id = $1",
        [contactId],
      );
      if (!contact.rowCount) throw new HttpError("not_found", 404);
      const existing = await client.query<{ id: string }>("select id from portal_accounts where contact_id = $1 for update", [contactId]);
      let revealed: string | undefined;
      if (!existing.rowCount) {
        const base = usernameBase(contact.rows[0]!.name);
        let username = base;
        for (let attempt = 0; attempt < 20; attempt++) {
          const taken = await client.query("select 1 from portal_lookup_account($1)", [username]);
          if (!taken.rowCount) break;
          username = `${base}${randomInt(10, 99)}`;
        }
        await client.query(
          `insert into portal_accounts(company_id, contact_id, username, password_hash, cutoff_time)
           values ($1, $2, $3, $4, coalesce($5::time, '18:00'))`,
          [identity.companyId, contactId, username, passwordHash, patch.cutoffTime ?? null],
        );
        revealed = password;
      } else {
        if (patch.cutoffTime !== undefined) await client.query("update portal_accounts set cutoff_time = $2::time where contact_id = $1", [contactId, patch.cutoffTime]);
        if (patch.minOrder !== undefined) await client.query("update portal_accounts set min_order = $2::numeric where contact_id = $1", [contactId, patch.minOrder]);
        if (patch.isActive !== undefined) await client.query("update portal_accounts set is_active = $2 where contact_id = $1", [contactId, patch.isActive]);
        if (patch.resetPassword) {
          await client.query(
            "update portal_accounts set password_hash = $2, failed_attempts = 0, locked_until = null, credentials_changed_at = null where contact_id = $1",
            [contactId, passwordHash],
          );
          await client.query("delete from portal_sessions where account_id = (select id from portal_accounts where contact_id = $1)", [contactId]);
          revealed = password;
        }
      }
      const view = await client.query<PortalAccountView>(
        `select contact_id "contactId", username, is_active "isActive", to_char(cutoff_time, 'HH24:MI') "cutoffTime", min_order::text "minOrder", last_login_at::text "lastLoginAt"
           from portal_accounts where contact_id = $1`,
        [contactId],
      );
      return { ...view.rows[0]!, ...(revealed ? { password: revealed } : {}) };
    });
  }

  /** Productos que se ofrecen en el portal (tienen precio para algún cliente) y si están marcados como agotados. */
  async availability(identity: SessionIdentity): Promise<Array<{ productId: string; name: string; unavailable: boolean; hidden: boolean; hasImage: boolean }>> {
    return withTenantTransaction(this.pool, identity, async (client) => (await client.query<{ productId: string; name: string; unavailable: boolean; hidden: boolean; hasImage: boolean; priced: boolean }>(
      `select p.id "productId", p.name,
              exists(select 1 from portal_unavailable u where u.company_id = p.company_id and u.product_id = p.id) unavailable,
              exists(select 1 from portal_hidden_products h where h.company_id = p.company_id and h.product_id = p.id) hidden,
              exists(select 1 from product_images i where i.company_id = p.company_id and i.product_id = p.id) "hasImage",
              exists(select 1 from contact_product_prices cpp where cpp.company_id = p.company_id and cpp.product_id = p.id and cpp.is_active = true) priced
         from products p
        where p.is_active = true
        order by lower(p.name)`,
    )).rows
      // Se listan los que algún cliente puede ver: las patatas con precio asignado y todo lo «a consultar».
      .filter((row) => row.priced || productRules(row.name).priceOnRequest)
      .map(({ priced: _priced, ...row }) => row));
  }

  async setVisibility(identity: SessionIdentity, productId: string, visible: boolean): Promise<void> {
    await withTenantTransaction(this.pool, identity, async (client) => {
      if (!(await client.query("select 1 from products where id = $1", [productId])).rowCount) throw new HttpError("not_found", 404);
      if (visible) await client.query("delete from portal_hidden_products where product_id = $1", [productId]);
      else await client.query("insert into portal_hidden_products(company_id, product_id) values ($1, $2) on conflict do nothing", [identity.companyId, productId]);
    });
  }

  async setAvailability(identity: SessionIdentity, productId: string, available: boolean): Promise<void> {
    await withTenantTransaction(this.pool, identity, async (client) => {
      const exists = await client.query("select 1 from products where id = $1", [productId]);
      if (!exists.rowCount) throw new HttpError("not_found", 404);
      if (available) await client.query("delete from portal_unavailable where product_id = $1", [productId]);
      else await client.query("insert into portal_unavailable(company_id, product_id) values ($1, $2) on conflict do nothing", [identity.companyId, productId]);
    });
  }

  async adminOrders(identity: SessionIdentity, status: string): Promise<AdminPortalOrder[]> {
    const allowed = ["pending", "confirmed", "rejected", "cancelled"];
    return withTenantTransaction(this.pool, identity, (client) =>
      status === "all" ? this.loadOrders(client, "true", [], 100) : this.loadOrders(client, "o.status = $1", [allowed.includes(status) ? status : "pending"], 100));
  }

  async pendingCount(identity: SessionIdentity): Promise<{ pending: number }> {
    return withTenantTransaction(this.pool, identity, async (client) => ({
      pending: (await client.query<{ n: number }>("select count(*)::int n from portal_orders where status = 'pending'")).rows[0]?.n ?? 0,
    }));
  }

  /** Acepta el pedido: crea el pedido real (producción/reparto) y lo deja enlazado. */
  async confirm(identity: SessionIdentity, id: string, deliverer: unknown, orders: OrdersService): Promise<AdminPortalOrder> {
    const chosen = optionalDeliverer(deliverer);
    return withTenantTransaction(this.pool, identity, async (client) => {
      const order = (await this.loadOrders(client, "o.id = $1", [id], 1))[0];
      if (!order) throw new HttpError("not_found", 404);
      if (order.status !== "pending") throw new HttpError("conflict", 409);
      const lock = await client.query("select 1 from portal_orders where id = $1 and status = 'pending' for update", [id]);
      if (!lock.rowCount) throw new HttpError("conflict", 409);
      const slots = order.timeText;
      const notes = [
        "Pedido del portal del cliente.",
        slots ? `Reparto pedido (orientativo): ${slots}.` : "",
        order.wantsInvoice ? "Quiere factura." : "Prefiere solo albarán (sin factura).",
        order.notes ? `Nota del cliente: ${order.notes}` : "",
      ].filter(Boolean).join(" ");
      const input: OrderCreate = {
        contactId: order.contactId,
        dueDate: order.deliveryDate,
        notes,
        ...(chosen !== undefined ? { deliverer: chosen } : {}),
        lines: [],
      };
      const lineRows = await client.query<{ product_id: string; description: string; unit: "kg" | "bolsa" | "unidad"; quantity: string }>(
        "select product_id, description || case when price_on_request then ' (precio a consultar)' else '' end description, unit, quantity::text quantity from portal_order_lines where order_id = $1 order by position",
        [id],
      );
      input.lines = lineRows.rows.map((line) => ({ productId: line.product_id, description: line.description, unit: line.unit, quantity: line.quantity }));
      const created = await orders.createInTransaction(client, identity, input);
      await client.query(
        "update portal_orders set status = 'confirmed', confirmed_order_id = $2, decided_at = now(), decided_by_name = $3 where id = $1",
        [id, created.id, actorName(identity)],
      );
      return (await this.loadOrders(client, "o.id = $1", [id], 1))[0]!;
    });
  }

  async reject(identity: SessionIdentity, id: string, reason: unknown): Promise<AdminPortalOrder> {
    const text = optionalTextValue(reason, 500) ?? null;
    return withTenantTransaction(this.pool, identity, async (client) => {
      const result = await client.query(
        "update portal_orders set status = 'rejected', reject_reason = $2, decided_at = now(), decided_by_name = $3 where id = $1 and status = 'pending'",
        [id, text, actorName(identity)],
      );
      if (!result.rowCount) throw new HttpError("conflict", 409);
      return (await this.loadOrders(client, "o.id = $1", [id], 1))[0]!;
    });
  }
}
