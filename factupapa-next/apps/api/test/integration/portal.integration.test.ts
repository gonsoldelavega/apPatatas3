import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp } from "../../src/app.js";
import { bootstrapInitialAccount } from "../../src/auth/bootstrap.js";
import { hashPassword } from "../../src/auth/password.js";
import { AuthRepository, type SessionIdentity } from "../../src/auth/repository.js";
import { AuthService } from "../../src/auth/service.js";
import { createDocumentLookup } from "../../src/authz/guard.js";
import { createDatabaseProbe, withTenantTransaction, type Database } from "../../src/database/client.js";
import { LedgerService } from "../../src/workspace/ledger.js";
import { NotesService } from "../../src/workspace/notes.js";
import { NoteAttachmentsService, type AttachmentStore } from "../../src/workspace/attachments.js";
import { OrdersService } from "../../src/workspace/orders.js";
import { createWorkspaceRoutes } from "../../src/workspace/routes.js";
import { createPortalAdminRoutes, createPortalRoutes } from "../../src/portal/routes.js";
import { PortalDocumentsService } from "../../src/portal/documents.js";
import { ProductImagesService } from "../../src/portal/images.js";
import { isoWeekday, PortalStandingService } from "../../src/portal/standing.js";
import { PortalIncidentsService } from "../../src/portal/incidents.js";
import { PortalPaymentInfoService } from "../../src/portal/payment-info.js";
import { DeliveryNoteService } from "../../src/delivery-notes/service.js";
import { InvoiceService } from "../../src/invoices/service.js";
import { PortalService } from "../../src/portal/service.js";
import { TasksService } from "../../src/workspace/tasks.js";

const databaseUrl = process.env.DATABASE_URL;
const adminUrl = process.env.DATABASE_ADMIN_URL;
const memoryFiles = new Map<string, { body: Buffer; mimeType: string }>();
const memoryStore: AttachmentStore = {
  async put(key, body, mimeType) { memoryFiles.set(key, { body, mimeType }); },
  async get(key) { const file = memoryFiles.get(key); if (!file) throw new Error("missing"); return file.body; },
  async delete(key) { memoryFiles.delete(key); },
};
let api: Database;
let admin: Database;
let server: Server;
let baseUrl = "";
let ownerToken = "";
let partnerToken = "";
let otherToken = "";
let customerId = "";
let productId = "";
let unpricedId = "";
let ownerIdentity: SessionIdentity;
let standingService: PortalStandingService;
const incidentAlerts: Array<{ contactName: string; deliveryNote: string }> = [];
const deliveryNotes = () => new DeliveryNoteService(api.pool);
let carrotId = "";
let garlicId = "";

async function call(method: string, path: string, token?: string, body?: unknown): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json", origin: "http://integration.test" }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const read = async <T = any>(response: Response): Promise<T> => (await response.json()) as T;

before(async () => {
  assert.ok(databaseUrl && adminUrl);
  admin = createDatabaseProbe(adminUrl);
  api = createDatabaseProbe(databaseUrl);
  await admin.pool.query("truncate table audit_events, users, companies cascade");
  await bootstrapInitialAccount(admin.pool, {
    companyName: "Espacio A",
    email: "pt-owner@example.test",
    displayName: "Irene Maestra",
    password: "ws-integration-password-a",
  });
  const hash = await hashPassword("ws-integration-password-b");
  await admin.pool.query(
    `with c as (insert into companies(name) values ('Espacio B') returning id),
          u as (insert into users(email, display_name, password_hash) values ('pt-other@example.test','Otra Empresa',$1) returning id)
     insert into memberships(company_id, user_id, role) select c.id, u.id, 'owner' from c cross join u`,
    [hash],
  );
  const auth = await AuthService.create({
    repository: new AuthRepository(api.pool),
    jwtSecret: "workspace-integration-jwt-secret-at-least-32",
    accessTokenTtlSeconds: 900,
    refreshTokenTtlDays: 30,
    loginRateLimitMax: 50,
    loginRateLimitWindowMs: 60_000,
  });
  const row = await admin.pool.query<{ companyId: string; userId: string }>(
    `select m.company_id "companyId", m.user_id "userId" from memberships m join users u on u.id=m.user_id where u.email='pt-owner@example.test'`,
  );
  const owner: SessionIdentity = {
    ...row.rows[0]!,
    familyId: "00000000-0000-4000-8000-0000000000cc",
    email: "pt-owner@example.test",
    displayName: "Irene Maestra",
    companyName: "Espacio A",
    role: "owner",
  };
  ownerIdentity = owner;
  ({ customerId, productId } = await withTenantTransaction(api.pool, owner, async (client) => {
    const c = await client.query<{ id: string }>(
      `insert into contacts(company_id,kind,legal_name,trade_name,tax_id,address) values($1,'customer','Bar Royal SL','Bar Royal','TEST-PT-C','{}') returning id`,
      [owner.companyId],
    );
    const p = await client.query<{ id: string }>(
      `insert into products(company_id,name,sku,unit,sale_price,tax_rate) values($1,'Patata agria','TEST-PT-P','kg',1.45,4) returning id`,
      [owner.companyId],
    );
    await client.query(
      "insert into contact_product_prices(company_id,contact_id,product_id,price) values($1,$2,$3,1.45)",
      [owner.companyId, c.rows[0]!.id, p.rows[0]!.id],
    );
    const unpriced = await client.query<{ id: string }>(
      `insert into products(company_id,name,sku,unit,sale_price,tax_rate) values($1,'Patata sin precio asignado','TEST-PT-U','kg',9,4) returning id`,
      [owner.companyId],
    );
    unpricedId = unpriced.rows[0]!.id;
    const carrot = await client.query<{ id: string }>(
      `insert into products(company_id,name,sku,unit,sale_price,tax_rate) values($1,'Zanahoria','TEST-PT-Z','kg',0.9,4) returning id`,
      [owner.companyId],
    );
    const garlic = await client.query<{ id: string }>(
      `insert into products(company_id,name,sku,unit,sale_price,tax_rate) values($1,'Ajo pelado','TEST-PT-A','kg',6,4) returning id`,
      [owner.companyId],
    );
    carrotId = carrot.rows[0]!.id;
    garlicId = garlic.rows[0]!.id;
    await client.query("insert into contact_product_prices(company_id,contact_id,product_id,price) values($1,$2,$3,0.9),($1,$2,$4,6)", [owner.companyId, c.rows[0]!.id, carrotId, garlicId]);
    return { customerId: c.rows[0]!.id, productId: p.rows[0]!.id };
  }));
  await admin.pool.query("select * from team_add_partner($1,$2,$3)", [owner.companyId, owner.userId, "pt-socio@example.test"]);

  const orders = new OrdersService(api.pool);
  const sent: unknown[] = [];
  const portal = new PortalService(api.pool, { newOrder: async (summary) => { sent.push(summary); } });
  Reflect.set(globalThis, "portalSent", sent);
  standingService = new PortalStandingService(api.pool, portal);
  const incidents = new PortalIncidentsService(api.pool, { newIncident: async (summary) => { incidentAlerts.push(summary); } });
  server = createApp({
    database: api,
    auth,
    version: "workspace-integration",
    corsAllowedOrigins: ["http://integration.test"],
    documents: createDocumentLookup(api.pool),
    routes: [
      createWorkspaceRoutes(auth, {
        notes: new NotesService(api.pool),
        attachments: new NoteAttachmentsService(api.pool, memoryStore),
        tasks: new TasksService(api.pool),
        orders,
        ledger: new LedgerService(api.pool),
      }),
      createPortalRoutes(portal, new PortalDocumentsService(api.pool, new DeliveryNoteService(api.pool), new InvoiceService(api.pool)), new ProductImagesService(api.pool), standingService, incidents, new PortalPaymentInfoService(api.pool)),
      createPortalAdminRoutes(auth, portal, orders, new ProductImagesService(api.pool), incidents, new PortalPaymentInfoService(api.pool)),
    ],
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  ownerToken = (await auth.googleLogin("pt-owner@example.test", "Irene Maestra")).accessToken;
  partnerToken = (await auth.googleLogin("pt-socio@example.test", "Gemma Socia")).accessToken;
  otherToken = (await auth.googleLogin("pt-other@example.test", "Otra Empresa")).accessToken;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await api.pool.end();
  await admin.pool.end();
});

// ── Portal de pedidos ───────────────────────────────────────────────────────────
let username = "";
let password = "";
let portalToken = "";
let firstOrder = "";
const futureDate = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

const portalCall = (method: string, path: string, token?: string, body?: unknown) => call(method, path, token, body);

test("el maestro crea el acceso del cliente y ve usuario y contraseña una sola vez", async () => {
  const created = await call("PUT", `/portal-admin/contacts/${customerId}/account`, ownerToken, { cutoffTime: "18:00" });
  assert.equal(created.status, 200);
  const account = await read(created);
  username = account.username;
  password = account.password;
  assert.match(username, /^[a-z0-9]{3,40}/);
  assert.ok(password.length >= 14);
  const again = await read(await call("GET", `/portal-admin/contacts/${customerId}/account`, ownerToken));
  assert.equal(again.account.username, username);
  assert.equal(again.account.password, undefined, "la contraseña no se vuelve a mostrar");
});

test("un socio no gestiona accesos de clientes", async () => {
  assert.equal((await call("PUT", `/portal-admin/contacts/${customerId}/account`, partnerToken, {})).status, 403);
  assert.equal((await call("GET", `/portal-admin/contacts/${customerId}/account`, partnerToken)).status, 403);
});

test("login: contraseña incorrecta no entra; la correcta da una sesión propia", async () => {
  assert.equal((await portalCall("POST", "/portal/login", undefined, { username, password: "mala-contraseña-1234" })).status, 401);
  assert.equal((await portalCall("POST", "/portal/login", undefined, { username: "noexiste", password: "mala-contraseña-1234" })).status, 401);
  const ok = await portalCall("POST", "/portal/login", undefined, { username, password });
  assert.equal(ok.status, 200);
  portalToken = (await read(ok)).token;
  assert.match(portalToken, /^pt_/);
  assert.equal((await portalCall("GET", "/portal/me", "token-falso")).status, 401);
  assert.equal((await portalCall("GET", "/portal/me")).status, 401);
});

test("la sesión del portal no sirve para la app del equipo, ni al revés", async () => {
  assert.equal((await call("GET", "/orders", portalToken)).status, 401);
  assert.equal((await call("GET", "/portal-admin/orders", portalToken)).status, 401);
  assert.equal((await portalCall("GET", "/portal/me", ownerToken)).status, 401);
});

test("el catálogo solo trae los productos con precio para ese cliente; todo lo que no es patata va 'a consultar'", async () => {
  const catalog = await read(await portalCall("GET", "/portal/catalog", portalToken));
  assert.equal(catalog.items.length, 3, "la patata sin precio asignado no sale");
  const patata = catalog.items.find((item: { productId: string }) => item.productId === productId);
  assert.equal(Number(patata.price), 1.45);
  assert.equal(Number(patata.pricePerKg), 1.45);
  assert.equal(patata.priceOnRequest, false);
  assert.equal(patata.leadDays, 1);
  const zanahoria = catalog.items.find((item: { productId: string }) => item.productId === carrotId);
  assert.equal(zanahoria.priceOnRequest, true);
  assert.equal(zanahoria.price, null, "el precio de la verdura no se manda al cliente");
  assert.equal(zanahoria.pricePerKg, null);
  const ajo = catalog.items.find((item: { productId: string }) => item.productId === garlicId);
  assert.equal(ajo.leadDays, 2, "ajo pelado: 48 h");
  assert.equal(ajo.priceOnRequest, true, "el ajo también se pide a consultar");
  assert.equal(ajo.price, null);
  const me = await read(await portalCall("GET", "/portal/me", portalToken));
  assert.equal(me.cutoffTime, "18:00");
  assert.equal(me.credentialsChanged, false);
  assert.ok(me.minDateByLead["2"] > me.minDateByLead["1"]);
});

test("un pedido válido calcula el total en el servidor y avisa al equipo", async () => {
  const bad = (body: unknown) => portalCall("POST", "/portal/orders", portalToken, body);
  const line = { productId, quantity: "10" };
  const base = { deliveryDate: futureDate(3), deliveryFrom: "09:30", deliveryTo: "10:00", wantsInvoice: true, lines: [line] };
  assert.equal((await bad({ ...base, lines: [{ ...line, unitPrice: "0.01" }] })).status, 400, "el cliente no puede mandar precios");
  assert.equal((await bad({ ...base, deliveryFrom: undefined })).status, 400, "hay que indicar el horario");
  assert.equal((await bad({ ...base, deliveryFrom: "10:00", deliveryTo: "09:30" })).status, 400, "el fin va después del inicio");
  assert.equal((await bad({ ...base, deliveryFrom: "03:00", deliveryTo: "04:00" })).status, 400, "fuera del horario de reparto");
  assert.equal((await bad({ ...base, slots: ["09-11"] })).status, 400, "las franjas fijas ya no existen");
  assert.equal((await bad({ ...base, wantsInvoice: undefined })).status, 400);
  assert.equal((await bad({ ...base, deliveryDate: futureDate(0) })).status, 409, "no se puede pedir para hoy");
  assert.equal((await bad({ ...base, deliveryDate: futureDate(60) })).status, 409);
  assert.equal((await bad({ ...base, lines: [{ productId: unpricedId, quantity: "1" }] })).status, 422, "producto sin precio para el cliente");
  assert.equal((await bad({ ...base, lines: [{ productId, quantity: "999999" }] })).status, 400);
  const response = await bad({ ...base, notes: "Por la puerta de atrás" });
  assert.equal(response.status, 201);
  const order = await read(response);
  firstOrder = order.id;
  assert.equal(order.state, "received");
  assert.equal(Number(order.subtotal), 14.5);
  assert.equal(Number(order.taxTotal), 0.58);
  assert.equal(Number(order.total), 15.08);
  assert.equal(order.lines.length, 1);
  assert.equal(order.timeText, "09:30 – 10:00");
  const sent = Reflect.get(globalThis, "portalSent") as Array<{ contactName: string; total: string }>;
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.contactName, "Bar Royal");
});

test("el equipo ve el pedido pendiente y el contador", async () => {
  const count = await read(await call("GET", "/portal-admin/orders/count", partnerToken));
  assert.equal(count.pending, 1);
  const list = await read(await call("GET", "/portal-admin/orders?status=pending", partnerToken));
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].contactName, "Bar Royal");
  assert.equal(list.items[0].wantsInvoice, true);
  const empty = await read(await call("GET", "/portal-admin/orders?status=pending", otherToken));
  assert.equal(empty.items.length, 0, "otra empresa no ve pedidos ajenos");
  const production = await read(await call("GET", "/orders?status=open", ownerToken));
  assert.equal(production.items.length, 0, "un pedido sin confirmar no entra en producción");
});

test("al confirmar se crea el pedido real con el horario orientativo y el cliente ve el estado", async () => {
  const confirmed = await call("POST", `/portal-admin/orders/${firstOrder}/confirm`, partnerToken, { deliverer: "Roberto" });
  assert.equal(confirmed.status, 200);
  const detail = await read(confirmed);
  assert.equal(detail.status, "confirmed");
  assert.ok(detail.confirmedOrderId);
  assert.equal((await call("POST", `/portal-admin/orders/${firstOrder}/confirm`, partnerToken, {})).status, 409, "no se confirma dos veces");
  const real = await read(await call("GET", `/orders/${detail.confirmedOrderId}`, ownerToken));
  assert.equal(real.contactName, "Bar Royal");
  assert.equal(real.deliverer, "Roberto");
  assert.match(real.notes, /orientativo/);
  assert.match(real.notes, /Quiere factura/);
  assert.equal(real.lines[0].quantityOrdered, "10");
  const mine = await read(await portalCall("GET", "/portal/orders", portalToken));
  assert.equal(mine.items[0].state, "confirmed");
  assert.equal((await portalCall("POST", `/portal/orders/${firstOrder}/cancel`, portalToken)).status, 409, "ya confirmado: no se cancela");
});

test("rechazar con motivo y cancelar un pedido pendiente", async () => {
  const make = async () =>
    (await read(await portalCall("POST", "/portal/orders", portalToken, {
      deliveryDate: futureDate(4), deliveryFrom: "07:00", deliveryTo: "09:00", wantsInvoice: false, lines: [{ productId, quantity: "2.5" }],
    }))).id as string;
  const toReject = await make();
  const rejected = await read(await call("POST", `/portal-admin/orders/${toReject}/reject`, ownerToken, { reason: "Sin stock ese día" }));
  assert.equal(rejected.status, "rejected");
  const mine = await read(await portalCall("GET", "/portal/orders", portalToken));
  const view = mine.items.find((item: { id: string }) => item.id === toReject);
  assert.equal(view.state, "rejected");
  assert.equal(view.rejectReason, "Sin stock ese día");
  const toCancel = await make();
  const cancelled = await read(await portalCall("POST", `/portal/orders/${toCancel}/cancel`, portalToken));
  assert.equal(cancelled.state, "cancelled");
});

test("desactivar el acceso corta la sesión; cinco fallos bloquean la cuenta", async () => {
  assert.equal((await call("PUT", `/portal-admin/contacts/${customerId}/account`, ownerToken, { isActive: false })).status, 200);
  assert.equal((await portalCall("GET", "/portal/me", portalToken)).status, 401);
  assert.equal((await portalCall("POST", "/portal/login", undefined, { username, password })).status, 401);
  assert.equal((await call("PUT", `/portal-admin/contacts/${customerId}/account`, ownerToken, { isActive: true })).status, 200);
  for (let i = 0; i < 5; i++) await portalCall("POST", "/portal/login", undefined, { username, password: "mala-contraseña-1234" });
  assert.equal((await portalCall("POST", "/portal/login", undefined, { username, password })).status, 429, "cuenta bloqueada aunque la contraseña sea buena");
  const reset = await read(await call("PUT", `/portal-admin/contacts/${customerId}/account`, ownerToken, { resetPassword: true }));
  assert.ok(reset.password && reset.password !== password);
  password = reset.password;
  assert.equal((await portalCall("POST", "/portal/login", undefined, { username, password: reset.password })).status, 200, "restablecer desbloquea");
});

test("verdura a consultar: se pide sin precio, no suma al total y avisa en el pedido real", async () => {
  const token = (await read(await portalCall("POST", "/portal/login", undefined, { username, password }))).token as string;
  portalToken = token;
  const response = await portalCall("POST", "/portal/orders", token, {
    deliveryDate: futureDate(4), deliveryFrom: "12:00", deliveryTo: "14:00", wantsInvoice: true,
    lines: [{ productId, quantity: "10" }, { productId: carrotId, quantity: "5" }],
  });
  assert.equal(response.status, 201);
  const order = await read(response);
  assert.equal(Number(order.subtotal), 14.5, "la zanahoria no suma");
  const carrotLine = order.lines.find((line: { productId: string }) => line.productId === carrotId);
  assert.equal(carrotLine.priceOnRequest, true);
  assert.equal(Number(carrotLine.lineSubtotal), 0);
  const confirmed = await read(await call("POST", `/portal-admin/orders/${order.id}/confirm`, ownerToken, {}));
  const real = await read(await call("GET", `/orders/${confirmed.confirmedOrderId}`, ownerToken));
  assert.ok(real.lines.some((line: { description: string }) => /Zanahoria \(precio a consultar\)/.test(line.description)));
});

test("ajo y cebolla pelados exigen 48 h de antelación", async () => {
  const lines = [{ productId: garlicId, quantity: "2" }];
  const base = { deliveryFrom: "09:00", deliveryTo: "11:00", wantsInvoice: true, lines };
  const me = await read(await portalCall("GET", "/portal/me", portalToken));
  const tooSoon = await portalCall("POST", "/portal/orders", portalToken, { ...base, deliveryDate: me.minDateByLead["1"] });
  assert.equal(tooSoon.status, 409, "para mañana no vale con ajo pelado");
  const ok = await portalCall("POST", "/portal/orders", portalToken, { ...base, deliveryDate: me.minDateByLead["2"] });
  assert.equal(ok.status, 201);
});

test("el cliente cambia usuario y contraseña con su contraseña actual", async () => {
  const change = (body: unknown) => portalCall("POST", "/portal/account/credentials", portalToken, body);
  assert.equal((await change({ currentPassword: "no-es-esta", newPassword: "nueva-clave-segura" })).status, 403);
  assert.equal((await change({ currentPassword: password })).status, 400, "hay que cambiar algo");
  assert.equal((await change({ currentPassword: password, newPassword: "corta" })).status, 400);
  assert.equal((await change({ currentPassword: password, newUsername: "Con Espacios" })).status, 400);
  const second = (await read(await portalCall("POST", "/portal/login", undefined, { username, password }))).token as string;
  const changed = await change({ currentPassword: password, newUsername: "BarRoyal.Test", newPassword: "nueva-clave-segura" });
  assert.equal(changed.status, 200);
  assert.equal((await read(changed)).username, "barroyal.test");
  assert.equal((await portalCall("GET", "/portal/me", second)).status, 401, "las otras sesiones se cierran");
  assert.equal((await portalCall("GET", "/portal/me", portalToken)).status, 200, "la sesión actual sigue");
  const me = await read(await portalCall("GET", "/portal/me", portalToken));
  assert.equal(me.credentialsChanged, true);
  assert.equal(me.username, "barroyal.test");
  assert.equal((await portalCall("POST", "/portal/login", undefined, { username, password })).status, 401, "los datos antiguos ya no valen");
  assert.equal((await portalCall("POST", "/portal/login", undefined, { username: "barroyal.test", password: "nueva-clave-segura" })).status, 200);
});

test("producto agotado: se ve en el catálogo pero no se puede pedir; los socios lo gestionan", async () => {
  const list = await read(await call("GET", "/portal-admin/availability", partnerToken));
  assert.ok(list.items.some((item: { productId: string }) => item.productId === productId));
  assert.equal((await call("PUT", `/portal-admin/products/${productId}/availability`, partnerToken, { available: false })).status, 200);
  const catalog = await read(await portalCall("GET", "/portal/catalog", portalToken));
  assert.equal(catalog.items.find((item: { productId: string }) => item.productId === productId).unavailable, true);
  const blocked = await portalCall("POST", "/portal/orders", portalToken, {
    deliveryDate: futureDate(5), deliveryFrom: "09:00", deliveryTo: "11:00", wantsInvoice: true, lines: [{ productId, quantity: "10" }],
  });
  assert.equal(blocked.status, 422);
  assert.equal((await call("PUT", `/portal-admin/products/${productId}/availability`, otherToken, { available: true })).status, 404, "otra empresa no toca productos ajenos");
  assert.equal((await call("PUT", `/portal-admin/products/${productId}/availability`, ownerToken, { available: true })).status, 200);
  assert.equal((await read(await portalCall("GET", "/portal/catalog", portalToken))).items.find((item: { productId: string }) => item.productId === productId).unavailable, false);
});

test("pedido mínimo por cliente: bloquea por debajo, no se exige si hay verdura a consultar", async () => {
  assert.equal((await call("PUT", `/portal-admin/contacts/${customerId}/account`, ownerToken, { minOrder: 50 })).status, 200);
  assert.equal((await call("PUT", `/portal-admin/contacts/${customerId}/account`, partnerToken, { minOrder: 1 })).status, 403, "solo el maestro fija mínimos");
  assert.equal((await read(await portalCall("GET", "/portal/me", portalToken))).minOrder, "50.00");
  const order = (lines: unknown[]) => portalCall("POST", "/portal/orders", portalToken, {
    deliveryDate: futureDate(5), deliveryFrom: "09:00", deliveryTo: "11:00", wantsInvoice: true, lines,
  });
  assert.equal((await order([{ productId, quantity: "10" }])).status, 422, "14,50 € < 50 €");
  assert.equal((await order([{ productId, quantity: "40" }])).status, 201, "58 € ≥ 50 €");
  assert.equal((await order([{ productId, quantity: "10" }, { productId: carrotId, quantity: "5" }])).status, 201, "con verdura a consultar no se exige");
});

test("documentos: el cliente descarga SUS albaranes y facturas emitidos, nunca los de otro contacto ni borradores", async () => {
  const notes = deliveryNotes();
  const invoices = new InvoiceService(api.pool);
  const other = await withTenantTransaction(api.pool, ownerIdentity, async (client) => (await client.query<{ id: string }>(
    `insert into contacts(company_id,kind,legal_name,trade_name,tax_id,address) values($1,'customer','Otro Bar SL','Otro Bar','TEST-PT-O','{}') returning id`,
    [ownerIdentity.companyId],
  )).rows[0]!.id);
  const issuedNote = async (contactId: string, issue: boolean) => {
    const note = await notes.create(ownerIdentity, { contactId, series: "ALB", issueDate: "2026-07-15" });
    await notes.addLine(ownerIdentity, note!.id, { productId, quantity: "2" });
    return issue ? (await notes.issue(ownerIdentity, note!.id))!.id : note!.id;
  };
  const mine = await issuedNote(customerId, true);
  const draft = await issuedNote(customerId, false);
  const foreign = await issuedNote(other, true);
  const invoice = await invoices.create(ownerIdentity, { contactId: customerId, series: "PTF", issueDate: "2026-07-15" });
  await invoices.line(ownerIdentity, invoice.id, undefined, { productId, quantity: "3" });
  const issuedInvoice = (await invoices.issue(ownerIdentity, invoice.id))!;
  const list = await read(await portalCall("GET", "/portal/documents", portalToken));
  assert.deepEqual(list.deliveryNotes.map((n: { id: string }) => n.id), [mine], "solo su albarán emitido");
  assert.deepEqual(list.invoices.map((n: { id: string }) => n.id), [issuedInvoice.id]);
  assert.equal(list.balance.pendingCount, 1);
  assert.equal(Number(list.balance.pending).toFixed(2), Number(issuedInvoice.total).toFixed(2), "sin cobros, todo está pendiente");
  assert.equal(list.invoices[0].paid, false);
  assert.ok(list.months.includes("2026-07"));
  assert.equal(list.deliveryNotes[0].state, "uninvoiced");
  assert.ok(Number(list.balance.uninvoicedNotes) > 0);
  const pdf = await portalCall("GET", `/portal/documents/delivery-notes/${mine}/pdf`, portalToken);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString(), "%PDF");
  assert.equal((await portalCall("GET", `/portal/documents/invoices/${issuedInvoice.id}/pdf`, portalToken)).status, 200);
  assert.equal((await portalCall("GET", `/portal/documents/delivery-notes/${foreign}/pdf`, portalToken)).status, 404, "albarán de otro cliente");
  assert.equal((await portalCall("GET", `/portal/documents/delivery-notes/${draft}/pdf`, portalToken)).status, 404, "borrador");
  assert.equal((await portalCall("GET", `/portal/documents/delivery-notes/${mine}/pdf`)).status, 401);
});

test("fotos de producto: se validan los bytes, las sube el equipo y solo las ve el cliente que tiene ese producto", async () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 7)]).toString("base64");
  const put = (token: string, body: unknown) => call("PUT", `/portal-admin/products/${productId}/image`, token, body);
  assert.equal((await put(partnerToken, { contentType: "image/jpeg", data: Buffer.from("no soy una imagen, soy texto largo largo largo").toString("base64") })).status, 400, "bytes no válidos");
  assert.equal((await put(partnerToken, { contentType: "image/png", data: jpeg })).status, 400, "el tipo debe coincidir con los bytes");
  assert.equal((await put(otherToken, { contentType: "image/jpeg", data: jpeg })).status, 404, "otra empresa");
  assert.equal((await put(partnerToken, { contentType: "image/jpeg", data: jpeg })).status, 200);
  const catalog = await read(await portalCall("GET", "/portal/catalog", portalToken));
  assert.ok(catalog.items.find((item: { productId: string }) => item.productId === productId).imageVersion > 0);
  const image = await portalCall("GET", `/portal/products/${productId}/image`, portalToken);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/jpeg");
  assert.equal((await portalCall("GET", `/portal/products/${carrotId}/image`, portalToken)).status, 404, "sin foto");
  assert.equal((await portalCall("GET", `/portal/products/${productId}/image`)).status, 401);
  const avail = await read(await call("GET", "/portal-admin/availability", ownerToken));
  assert.equal(avail.items.find((item: { productId: string }) => item.productId === productId).hasImage, true);
  assert.ok(avail.items.some((item: { name: string }) => item.name === "Patata sin precio asignado"), "el equipo ve también las patatas sin precio de cliente para poder ponerles foto");
  assert.equal((await call("DELETE", `/portal-admin/products/${productId}/image`, ownerToken)).status, 200);
  assert.equal((await portalCall("GET", `/portal/products/${productId}/image`, portalToken)).status, 404);
});

test("pedido fijo semanal: se crea una plantilla y cada semana aparece un pedido por confirmar, sin duplicados", async () => {
  const weekday = isoWeekday(futureDate(2));
  const body = { weekday, deliveryFrom: "09:00", deliveryTo: "11:00", wantsInvoice: false, notes: "Los de siempre", lines: [{ productId, quantity: "40" }] };
  const create = (payload: unknown) => portalCall("POST", "/portal/standing", portalToken, payload);
  assert.equal((await create({ ...body, weekday: 9 })).status, 400);
  assert.equal((await create({ ...body, lines: [{ productId: unpricedId, quantity: "1" }] })).status, 422, "solo productos de su catálogo");
  assert.equal((await create({ ...body, price: 1 })).status, 400);
  const created = await create(body);
  assert.equal(created.status, 201);
  const list = (await read(created)).items;
  assert.equal(list.length, 1);
  assert.equal(list[0].lines[0].name, "Patata agria");
  assert.equal(list[0].nextDate, futureDate(2));
  const pendingBefore = (await read(await call("GET", "/portal-admin/orders/count", ownerToken))).pending;
  assert.equal(await standingService.generateDue(), 1);
  assert.equal((await read(await call("GET", "/portal-admin/orders/count", ownerToken))).pending, pendingBefore + 1);
  const pending = (await read(await call("GET", "/portal-admin/orders?status=pending", ownerToken))).items;
  const generated = pending.find((order: { notes: string | null }) => order.notes?.includes("Pedido fijo semanal"));
  assert.ok(generated);
  assert.equal(generated.deliveryDate, futureDate(2));
  assert.equal(generated.wantsInvoice, false);
  assert.equal(await standingService.generateDue(), 0, "no se duplica en la misma semana");
  const id = list[0].id as string;
  assert.equal((await portalCall("PATCH", `/portal/standing/${id}`, portalToken, { isActive: false })).status, 200);
  assert.equal((await portalCall("DELETE", `/portal/standing/${id}`, portalToken)).status, 200);
  assert.equal((await read(await portalCall("GET", "/portal/standing", portalToken))).items.length, 0);
  assert.equal((await portalCall("DELETE", `/portal/standing/${id}`, portalToken)).status, 404);
  assert.equal((await portalCall("GET", "/portal/standing")).status, 401);
});

test("extracto mensual en PDF: solo con mes válido y con sesión", async () => {
  const ok = await portalCall("GET", "/portal/documents/statement/2026-07/pdf", portalToken);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("content-type"), "application/pdf");
  assert.equal(Buffer.from(await ok.arrayBuffer()).subarray(0, 4).toString(), "%PDF");
  assert.equal((await portalCall("GET", "/portal/documents/statement/2026-13/pdf", portalToken)).status, 400);
  assert.equal((await portalCall("GET", "/portal/documents/statement/2026-07/pdf")).status, 401);
  assert.equal((await portalCall("GET", "/portal/documents/statement/2020-01/pdf", portalToken)).status, 200, "un mes sin documentos sale vacío, no falla");
});

test("incidencias: el cliente avisa de un problema en SU albarán, el equipo la ve, responde y el cliente lo ve", async () => {
  const notes = deliveryNotes();
  const note = await notes.create(ownerIdentity, { contactId: customerId, series: "ALB", issueDate: "2026-07-20" });
  await notes.addLine(ownerIdentity, note!.id, { productId, quantity: "5" });
  const issued = (await notes.issue(ownerIdentity, note!.id))!.id;
  const foreignContact = await withTenantTransaction(api.pool, ownerIdentity, async (client) => (await client.query<{ id: string }>(
    `insert into contacts(company_id,kind,legal_name,trade_name,tax_id,address) values($1,'customer','Tercero SL','Tercero','TEST-PT-T','{}') returning id`, [ownerIdentity.companyId])).rows[0]!.id);
  const foreignNote = await notes.create(ownerIdentity, { contactId: foreignContact, series: "ALB", issueDate: "2026-07-20" });
  await notes.addLine(ownerIdentity, foreignNote!.id, { productId, quantity: "1" });
  const foreignIssued = (await notes.issue(ownerIdentity, foreignNote!.id))!.id;
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 9)]).toString("base64");
  const send = (body: unknown) => portalCall("POST", "/portal/incidents", portalToken, body);
  assert.equal((await send({ deliveryNoteId: issued, kind: "robo", note: "x" })).status, 400, "tipo desconocido");
  assert.equal((await send({ deliveryNoteId: issued, kind: "missing", note: "" })).status, 400, "hay que explicar el problema");
  assert.equal((await send({ deliveryNoteId: issued, kind: "missing", note: "Faltan 2 bolsas", photo: { contentType: "image/jpeg", data: "AAAA" } })).status, 400, "foto no válida");
  assert.equal((await send({ deliveryNoteId: foreignIssued, kind: "missing", note: "Faltan 2 bolsas" })).status, 404, "albarán de otro cliente");
  const created = await send({ deliveryNoteId: issued, kind: "missing", note: "Faltan 2 bolsas", photo: { contentType: "image/jpeg", data: jpeg } });
  assert.equal(created.status, 201);
  const incident = await read(created);
  assert.equal(incident.status, "open");
  assert.equal(incident.hasPhoto, true);
  assert.equal(incidentAlerts.at(-1)?.contactName, "Bar Royal", "avisa al equipo");
  assert.equal((await read(await call("GET", "/portal-admin/incidents/count", partnerToken))).open, 1);
  const open = (await read(await call("GET", "/portal-admin/incidents", partnerToken))).items;
  assert.equal(open.length, 1);
  assert.equal(open[0].contactName, "Bar Royal");
  assert.equal((await read(await call("GET", "/portal-admin/incidents", otherToken))).items.length, 0, "otra empresa no las ve");
  assert.equal((await call("GET", `/portal-admin/incidents/${incident.id}/photo`, partnerToken)).status, 200);
  assert.equal((await portalCall("GET", `/portal/incidents/${incident.id}/photo`, portalToken)).status, 200);
  const resolved = await call("POST", `/portal-admin/incidents/${incident.id}/resolve`, partnerToken, { response: "Te las llevamos mañana" });
  assert.equal(resolved.status, 200);
  assert.equal((await call("POST", `/portal-admin/incidents/${incident.id}/resolve`, partnerToken, {})).status, 409, "no se resuelve dos veces");
  const mine = (await read(await portalCall("GET", "/portal/incidents", portalToken))).items;
  assert.equal(mine[0].status, "resolved");
  assert.equal(mine[0].response, "Te las llevamos mañana");
  assert.equal((await read(await call("GET", "/portal-admin/incidents/count", ownerToken))).open, 0);
});

test("datos de pago: solo el maestro los guarda, el IBAN se valida y el cliente los ve", async () => {
  assert.equal((await read(await portalCall("GET", "/portal/payment-info", portalToken))).info, null);
  const good = { holder: "Gonsol de la Vega", iban: "ES91 2100 0418 4502 0005 1332", bizumPhone: "600 000 000", instructions: "Pon el número de factura en el concepto" };
  assert.equal((await call("PUT", "/portal-admin/payment-info", ownerToken, { ...good, iban: "ES91 2100 0418 4502 0005 1333" })).status, 400, "dígitos de control mal");
  assert.equal((await call("PUT", "/portal-admin/payment-info", ownerToken, { ...good, holder: "" })).status, 400);
  assert.equal((await call("PUT", "/portal-admin/payment-info", partnerToken, good)).status, 403, "un socio no cambia el IBAN");
  assert.equal((await call("PUT", "/portal-admin/payment-info", ownerToken, good)).status, 200);
  const info = (await read(await portalCall("GET", "/portal/payment-info", portalToken))).info;
  assert.equal(info.iban, "ES9121000418450200051332");
  assert.equal(info.ibanFormatted, "ES91 2100 0418 4502 0005 1332");
  assert.equal(info.bizumPhone, "600 000 000");
  assert.equal((await portalCall("GET", "/portal/payment-info")).status, 401);
  assert.equal((await read(await call("GET", "/portal-admin/payment-info", otherToken))).info, null, "otra empresa no ve nada");
});

test("catálogo: lo que no es patata sale sin precio asignado y el equipo puede ocultar productos", async () => {
  const lechuga = await withTenantTransaction(api.pool, ownerIdentity, async (client) => (await client.query<{ id: string }>(
    `insert into products(company_id,name,sku,unit,sale_price,tax_rate) values($1,'Lechuga romana','TEST-PT-L','unit',1,4) returning id`, [ownerIdentity.companyId])).rows[0]!.id);
  const names = async () => (await read(await portalCall("GET", "/portal/catalog", portalToken))).items.map((i: { name: string }) => i.name);
  assert.ok((await names()).includes("Lechuga romana"), "sin precio asignado, pero a consultar");
  const item = (await read(await portalCall("GET", "/portal/catalog", portalToken))).items.find((i: { name: string }) => i.name === "Lechuga romana");
  assert.equal(item.priceOnRequest, true);
  assert.equal(item.price, null);
  // Se puede pedir (sin precio) y entra en el pedido.
  const date = (await read(await portalCall("GET", "/portal/me", portalToken))).minDateByLead["1"];
  const ordered = await portalCall("POST", "/portal/orders", portalToken, { deliveryDate: date, deliveryFrom: "09:00", deliveryTo: "11:00", wantsInvoice: true, lines: [{ productId: lechuga, quantity: "2" }] });
  assert.equal(ordered.status, 201);
  // Ocultar: un socio puede; el producto desaparece del catálogo y ya no se puede pedir.
  assert.equal((await call("PUT", `/portal-admin/products/${lechuga}/visibility`, partnerToken, { visible: false })).status, 200);
  assert.ok(!(await names()).includes("Lechuga romana"));
  assert.equal((await portalCall("POST", "/portal/orders", portalToken, { deliveryDate: date, deliveryFrom: "09:00", deliveryTo: "11:00", wantsInvoice: true, lines: [{ productId: lechuga, quantity: "1" }] })).status, 422);
  const listed = (await read(await call("GET", "/portal-admin/availability", partnerToken))).items.find((i: { name: string }) => i.name === "Lechuga romana");
  assert.equal(listed.hidden, true);
  assert.equal((await call("PUT", `/portal-admin/products/${lechuga}/visibility`, partnerToken, { visible: true })).status, 200);
  assert.ok((await names()).includes("Lechuga romana"));
});
