import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp } from "../../src/app.js";
import { bootstrapInitialAccount } from "../../src/auth/bootstrap.js";
import { AuthRepository, type SessionIdentity } from "../../src/auth/repository.js";
import { AuthService } from "../../src/auth/service.js";
import { createDocumentLookup } from "../../src/authz/guard.js";
import { ContactService } from "../../src/contacts/service.js";
import { createContactRoutes } from "../../src/contacts/routes.js";
import { createDatabaseProbe, withTenantTransaction, type Database } from "../../src/database/client.js";
import { DeliveryNoteService } from "../../src/delivery-notes/service.js";
import { AccountsService } from "../../src/accounts/service.js";
import { createAccountsRoutes } from "../../src/accounts/routes.js";
import { createDeliveryNoteRoutes } from "../../src/delivery-notes/routes.js";
import { createFinanceRoutes } from "../../src/finance/routes.js";
import { createFridgeLinesRoutes } from "../../src/stock/fridge-lines-routes.js";
import { FridgeLinesService } from "../../src/stock/fridge-lines.js";
import { FinanceService } from "../../src/finance/service.js";
import { InvoiceService } from "../../src/invoices/service.js";
import { createInvoiceRoutes } from "../../src/invoices/routes.js";
import { ProductService } from "../../src/products/service.js";
import { createProductRoutes } from "../../src/products/routes.js";
import { createTeamRoutes } from "../../src/team/routes.js";
import { TeamService } from "../../src/team/service.js";

const databaseUrl = process.env.DATABASE_URL;
const adminUrl = process.env.DATABASE_ADMIN_URL;
const MASTER = "master@example.test";
const PARTNERS = ["socio1@example.test", "socio2@example.test", "socio3@example.test"];

let api: Database;
let admin: Database;
let server: Server;
let baseUrl: string;
let auth: AuthService;
let master: SessionIdentity;
let masterToken: string;
let customerId: string;
let productId: string;
let oldInvoiceId: string;
let newInvoiceId: string;
let oldNoteId: string;
let newNoteId: string;
let partnerAccessIds: string[] = [];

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

async function json<T = Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

before(async () => {
  assert.ok(databaseUrl && adminUrl, "DATABASE_URL y DATABASE_ADMIN_URL son obligatorias");
  admin = createDatabaseProbe(adminUrl);
  api = createDatabaseProbe(databaseUrl);
  await admin.pool.query("truncate table audit_events, users, companies cascade");
  await bootstrapInitialAccount(admin.pool, {
    companyName: "Empresa del maestro",
    email: MASTER,
    displayName: "Maestro",
    password: "master-integration-password-1",
  });
  auth = await AuthService.create({
    repository: new AuthRepository(api.pool),
    jwtSecret: "team-integration-jwt-secret-at-least-32-bytes",
    accessTokenTtlSeconds: 900,
    refreshTokenTtlDays: 30,
    loginRateLimitMax: 50,
    loginRateLimitWindowMs: 60_000,
  });
  const row = await admin.pool.query<{ companyId: string; userId: string }>(
    `select m.company_id "companyId", m.user_id "userId" from memberships m join users u on u.id = m.user_id where u.email = $1`,
    [MASTER],
  );
  master = {
    ...row.rows[0]!,
    familyId: "00000000-0000-4000-8000-0000000000aa",
    email: MASTER,
    displayName: "Maestro",
    companyName: "Empresa del maestro",
    role: "owner",
  };

  // Datos de prueba: un cliente, un producto, facturas y albaranes de octubre (antiguos) y noviembre (visibles).
  ({ customerId, productId } = await withTenantTransaction(api.pool, master, async (client) => {
    const c = await client.query<{ id: string }>(
      `insert into contacts(company_id,kind,legal_name,tax_id,address) values($1,'customer','Cliente Ficticio','TEST-TEAM-C','{"city":"Ficticia"}') returning id`,
      [master.companyId],
    );
    const p = await client.query<{ id: string }>(
      `insert into products(company_id,name,sku,unit,sale_price,tax_rate) values($1,'Patata ficticia','TEST-TEAM-P','kg',1.45,4) returning id`,
      [master.companyId],
    );
    return { customerId: c.rows[0]!.id, productId: p.rows[0]!.id };
  }));
  const delivery = new DeliveryNoteService(api.pool);
  const invoices = new InvoiceService(api.pool);
  async function note(issueDate: string): Promise<string> {
    const created = await delivery.create(master, { contactId: customerId, series: "A", issueDate });
    await delivery.addLine(master, created!.id, { productId, quantity: "10" });
    return (await delivery.issue(master, created!.id))!.id;
  }
  oldNoteId = await note("2026-10-10");
  newNoteId = await note("2026-11-10");
  const oldInvoice = await invoices.fromDeliveryNotes(master, { deliveryNoteIds: [await note("2026-10-12")], series: "F", issueDate: "2026-10-15" });
  oldInvoiceId = (await invoices.issue(master, oldInvoice!.id))!.id;
  const newInvoice = await invoices.fromDeliveryNotes(master, { deliveryNoteIds: [await note("2026-11-12")], series: "F", issueDate: "2026-11-15" });
  newInvoiceId = (await invoices.issue(master, newInvoice!.id))!.id;

  const financeService = new FinanceService(api.pool);
  server = createApp({
    database: api,
    auth,
    version: "team-integration",
    corsAllowedOrigins: ["http://integration.test"],
    documents: createDocumentLookup(api.pool),
    partnerHistoryFrom: "2026-11-01",
    now: () => new Date("2026-11-20T10:00:00Z"),
    routes: [
      createTeamRoutes(auth, new TeamService(api.pool)),
      createInvoiceRoutes(auth, invoices),
      createDeliveryNoteRoutes(auth, delivery),
      createAccountsRoutes(auth, new AccountsService(api.pool)),
      createFinanceRoutes(auth, financeService),
      createFridgeLinesRoutes(auth, new FridgeLinesService(api.pool, financeService)),
      createContactRoutes(auth, new ContactService(api.pool)),
      createProductRoutes(auth, new ProductService(api.pool)),
    ],
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  masterToken = (await auth.googleLogin(MASTER, "Maestro")).accessToken;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await api.pool.end();
  await admin.pool.end();
});

test("una cuenta de Google nueva y no autorizada se rechaza y NO crea empresa", async () => {
  const before = await admin.pool.query("select count(*)::int n from companies");
  await assert.rejects(
    () => auth.googleLogin("intruso@example.test", "Intruso"),
    (error: unknown) => (error as { code?: string }).code === "google_account_not_authorized",
  );
  const after = await admin.pool.query("select count(*)::int n from companies");
  assert.equal(after.rows[0].n, before.rows[0].n);
  const users = await admin.pool.query("select count(*)::int n from users where email = 'intruso@example.test'");
  assert.equal(users.rows[0].n, 0);
});

test("el maestro sigue entrando con Google y conserva el rol owner", async () => {
  const me = await json<{ membership: { role: string } }>(await call("GET", "/me", masterToken));
  assert.equal(me.membership.role, "owner");
});

test("solo el maestro gestiona socios; máximo 3; sin duplicados", async () => {
  for (const email of PARTNERS) {
    const response = await call("POST", "/team/members", masterToken, { email: email.toUpperCase() });
    assert.equal(response.status, 201, email);
    partnerAccessIds.push((await json<{ id: string }>(response)).id);
  }
  assert.equal((await call("POST", "/team/members", masterToken, { email: "cuarto@example.test" })).status, 409);
  assert.equal((await call("POST", "/team/members", masterToken, { email: PARTNERS[0]! })).status, 409);
  assert.equal((await call("POST", "/team/members", masterToken, { email: MASTER })).status, 409);
  assert.equal((await call("POST", "/team/members", masterToken, { email: "no-es-un-correo" })).status, 400);
  const list = await json<{ items: Array<{ email: string; registered: boolean }>; limit: number }>(
    await call("GET", "/team/members", masterToken),
  );
  assert.equal(list.items.length, 3);
  assert.equal(list.limit, 3);
  assert.ok(list.items.every((item) => item.registered === false));
  assert.ok(list.items.every((item) => PARTNERS.includes(item.email)));
});

let partnerToken = "";

test("un socio autorizado entra en la empresa del maestro con rol partner", async () => {
  partnerToken = (await auth.googleLogin(PARTNERS[0]!, "Socio Uno")).accessToken;
  const me = await json<{ membership: { role: string }; company: { id: string } }>(
    await call("GET", "/me", partnerToken),
  );
  assert.equal(me.membership.role, "partner");
  assert.equal(me.company.id, master.companyId);
  const companies = await admin.pool.query("select count(*)::int n from companies");
  assert.equal(companies.rows[0].n, 1, "el socio no crea una empresa propia");
});

test("cada socio ve el mensaje de bienvenida que escribió el maestro", async () => {
  const set = await call("PATCH", `/team/members/${partnerAccessIds[0]}`, masterToken, { welcomeMessage: "¡Bienvenida, Irene!" });
  assert.equal(set.status, 204);
  const mine = await json<{ message: string | null }>(await call("GET", "/team/welcome", partnerToken));
  assert.equal(mine.message, "¡Bienvenida, Irene!");
  const listed = await json<{ items: Array<{ id: string; welcomeMessage: string | null }> }>(
    await call("GET", "/team/members", masterToken),
  );
  assert.equal(listed.items.find((item) => item.id === partnerAccessIds[0])?.welcomeMessage, "¡Bienvenida, Irene!");
  assert.equal((await json<{ message: string | null }>(await call("GET", "/team/welcome", masterToken))).message, null);
  // El socio no puede cambiarlo, y un mensaje demasiado largo se rechaza.
  assert.equal((await call("PATCH", `/team/members/${partnerAccessIds[0]}`, partnerToken, { welcomeMessage: "x" })).status, 403);
  assert.equal((await call("PATCH", `/team/members/${partnerAccessIds[0]}`, masterToken, { welcomeMessage: "x".repeat(81) })).status, 400);
});

test("el socio rellena el stock de patata y la nevera sin ver costes ni el resto del stock", async () => {
  const overview=async()=>json<{ potatoKg: string; fridgeKg: string; items: Array<Record<string, unknown>> }>(await call("GET", "/stock/potato", partnerToken));
  const first=await overview();
  assert.ok(first.items.some((item)=>item.productId===productId), "la patata del catálogo entra en el grupo");
  assert.ok(first.items.every((item)=>!("stockValue" in item) && !("averagePurchaseCost" in item) && !("salePrice" in item)), "sin costes ni precios");
  assert.equal((await call("POST", "/stock/potato/level", partnerToken, { kg: "150" })).status, 200);
  assert.equal(Number((await overview()).potatoKg), 150);
  assert.equal((await call("POST", "/stock/potato/fridge", partnerToken, { productId, quantity: "30", mode: "add" })).status, 200);
  assert.equal((await call("POST", "/stock/potato/fridge", partnerToken, { productId, quantity: "12.5", mode: "add" })).status, 200);
  assert.equal(Number((await overview()).fridgeKg), 42.5);
  assert.equal((await call("POST", "/stock/potato/fridge", partnerToken, { productId, quantity: "10", mode: "set" })).status, 200);
  const after=await overview();
  assert.equal(Number(after.fridgeKg), 10);
  assert.equal(Number(after.potatoKg), 150, "la nevera no cambia el total");
  assert.equal((await call("POST", "/stock/potato/fridge", partnerToken, { productId, quantity: "1", mode: "otro" })).status, 400);
  assert.equal((await call("POST", "/stock/potato/level", partnerToken, { kg: "-5" })).status, 400);
  // El resto del stock y los costes siguen siendo del maestro.
  assert.equal((await call("GET", "/stock", partnerToken)).status, 403);
  assert.equal((await call("POST", "/stock/fridge", partnerToken, { productId, quantity: "1" })).status, 403);
});

test("el socio apunta bolsas hechas por tipo y para un cliente; la nevera sube y baja con ellas", async () => {
  const fridge = async () => Number((await json<{ fridgeKg: string }>(await call("GET", "/stock/potato", partnerToken))).fridgeKg);
  const lines = async () => (await json<{ items: Array<{ id: string; variety: string; contactName: string | null; deliveredAt: string | null; bags: string | null }> }>(await call("GET", "/stock/fridge-lines", partnerToken))).items;
  const before = await fridge();
  const created = await call("POST", "/stock/fridge-lines", partnerToken, { variety: "Bastón 12 mm con piel", productId, quantity: "25", bags: "10", contactId: customerId, note: "Para el viernes" });
  assert.equal(created.status, 201);
  const line = await json<{ id: string; variety: string; contactName: string | null }>(created);
  assert.equal(line.variety, "Bastón 12 mm con piel");
  assert.equal(line.contactName, "Cliente Ficticio");
  assert.equal(await fridge(), before + 25, "la tirada suma a la nevera");
  // Sin cliente también vale: bolsas sin dueño.
  const loose = await json<{ id: string }>(await call("POST", "/stock/fridge-lines", partnerToken, { variety: "Brava", productId, quantity: "5" }));
  assert.equal(await fridge(), before + 30);
  assert.equal((await lines()).filter((item) => item.deliveredAt === null).length, 2);
  // Entregada: sale de pendientes y no toca la nevera.
  assert.equal((await call("POST", `/stock/fridge-lines/${line.id}/deliver`, partnerToken)).status, 200);
  assert.equal(await fridge(), before + 30);
  assert.ok((await lines()).find((item) => item.id === line.id)?.deliveredAt);
  assert.equal((await call("POST", `/stock/fridge-lines/${line.id}/deliver`, partnerToken)).status, 404);
  // Deshacer una pendiente resta sus kilos; una entregada solo se borra.
  assert.equal((await call("DELETE", `/stock/fridge-lines/${loose.id}`, partnerToken)).status, 204);
  assert.equal(await fridge(), before + 25);
  assert.equal((await call("DELETE", `/stock/fridge-lines/${line.id}`, partnerToken)).status, 204);
  assert.equal(await fridge(), before + 25);
  // Validaciones: cantidad, tipo vacío, campo extra, cliente o producto inexistentes.
  assert.equal((await call("POST", "/stock/fridge-lines", partnerToken, { variety: "Gajo", productId, quantity: "0" })).status, 400);
  assert.equal((await call("POST", "/stock/fridge-lines", partnerToken, { variety: "", productId, quantity: "1" })).status, 400);
  assert.equal((await call("POST", "/stock/fridge-lines", partnerToken, { variety: "Gajo", productId, quantity: "1", extra: 1 })).status, 400);
  assert.equal((await call("POST", "/stock/fridge-lines", partnerToken, { variety: "Gajo", productId, quantity: "1", contactId: "3f2b8c1e-5d4a-4b7e-9c11-0a1b2c3d4e5f" })).status, 404);
  assert.equal((await call("POST", "/stock/fridge-lines", partnerToken, { variety: "Gajo", productId: "3f2b8c1e-5d4a-4b7e-9c11-0a1b2c3d4e5f", quantity: "1" })).status, 404);
  assert.equal(await fridge(), before + 25, "los intentos fallidos no tocan la nevera");
});

test("la pizarra por preparar no toca la nevera hasta que se marca como hecha", async () => {
  const fridge = async () => Number((await json<{ fridgeKg: string }>(await call("GET", "/stock/potato", partnerToken))).fridgeKg);
  const lines = async () => (await json<{ items: Array<{ id: string; madeAt: string | null; deliveredAt: string | null }> }>(await call("GET", "/stock/fridge-lines", partnerToken))).items;
  const before = await fridge();
  const planned = await json<{ id: string; madeAt: string | null }>(
    await call("POST", "/stock/fridge-lines", partnerToken, { variety: "Panadera", productId, quantity: "15", bags: "6", contactId: customerId, toPrepare: true }),
  );
  assert.equal(planned.madeAt, null);
  assert.equal(await fridge(), before, "apuntar no suma a la nevera");
  // Una línea por preparar no se puede entregar todavía.
  assert.equal((await call("POST", `/stock/fridge-lines/${planned.id}/deliver`, partnerToken)).status, 404);
  const made = await call("POST", `/stock/fridge-lines/${planned.id}/made`, partnerToken);
  assert.equal(made.status, 200);
  assert.ok((await json<{ madeAt: string | null }>(made)).madeAt);
  assert.equal(await fridge(), before + 15, "hecha suma a la nevera");
  assert.equal((await call("POST", `/stock/fridge-lines/${planned.id}/made`, partnerToken)).status, 404, "no se suma dos veces");
  assert.equal(await fridge(), before + 15);
  // Una por preparar se borra sin tocar la nevera; una hecha la resta.
  const other = await json<{ id: string }>(await call("POST", "/stock/fridge-lines", partnerToken, { variety: "Gajo", productId, quantity: "5", toPrepare: true }));
  assert.equal((await call("DELETE", `/stock/fridge-lines/${other.id}`, partnerToken)).status, 204);
  assert.equal(await fridge(), before + 15);
  assert.equal((await call("DELETE", `/stock/fridge-lines/${planned.id}`, partnerToken)).status, 204);
  assert.equal(await fridge(), before);
  assert.ok(!(await lines()).some((item) => item.id === planned.id || item.id === other.id));
  assert.equal((await call("POST", "/stock/fridge-lines", partnerToken, { variety: "Gajo", productId, quantity: "1", toPrepare: "si" })).status, 400);
});

test("el socio NO puede gestionar el equipo ni ver compras, gastos, stock, importaciones o integraciones", async () => {
  for (const [method, path] of [
    ["GET", "/team/members"],
    ["GET", "/purchases"],
    ["GET", "/recurring-expenses"],
    ["GET", "/stock"],
    ["GET", "/imports"],
    ["GET", "/integrations/gmail"],
  ] as const) {
    assert.equal((await call(method, path, partnerToken)).status, 403, `${method} ${path}`);
  }
  assert.equal((await call("POST", "/team/members", partnerToken, { email: "otro@example.test" })).status, 403);
});

test("el socio puede dar de alta clientes, proveedores y productos, pero no editarlos ni darlos de baja", async () => {
  assert.equal((await call("GET", "/contacts", partnerToken)).status, 200);
  assert.equal((await call("GET", "/products", partnerToken)).status, 200);
  const customer = await call("POST", "/contacts", partnerToken, { type: "customer", legalName: "Bar Nuevo Socio", taxId: "TEST-SOCIO-C" });
  assert.equal(customer.status, 201);
  const supplier = await call("POST", "/contacts", partnerToken, { type: "supplier", legalName: "Proveedor Nuevo Socio", taxId: "TEST-SOCIO-S" });
  assert.equal(supplier.status, 201);
  const product = await call("POST", "/products", partnerToken, { name: "Patata nueva socio", unit: "kg", salePrice: "1.50", taxRate: "4" });
  assert.equal(product.status, 201);
  const createdId = (await json<{ id: string }>(customer)).id;
  assert.equal((await call("PATCH", `/contacts/${createdId}`, partnerToken, { legalName: "Cambiado" })).status, 403);
  assert.equal((await call("DELETE", `/contacts/${createdId}`, partnerToken)).status, 403);
  assert.equal((await call("PATCH", `/contacts/${customerId}`, partnerToken, { legalName: "Cambiado" })).status, 403);
  assert.equal((await call("PATCH", `/products/${productId}`, partnerToken, { salePrice: "99" })).status, 403);
  assert.equal((await call("DELETE", `/products/${productId}`, partnerToken)).status, 403);
  assert.equal((await call("PUT", `/contacts/${customerId}/products/${productId}/price`, partnerToken, { price: "1" })).status, 403);
});

test("el socio solo ve facturas y albaranes desde el 1 de noviembre", async () => {
  const invoices = await json<{ items: Array<{ id: string; issueDate: string }> }>(await call("GET", "/invoices?pageSize=100", partnerToken));
  assert.ok(invoices.items.length >= 1);
  assert.ok(invoices.items.every((item) => item.issueDate >= "2026-11-01"));
  assert.ok(invoices.items.some((item) => item.id === newInvoiceId));
  assert.ok(!invoices.items.some((item) => item.id === oldInvoiceId));
  // Intentar saltarse el recorte
  for (const query of ["from=2020-01-01", "from=2026-9-1", "from=2026-10-01&to=2026-10-31", "from=abc"]) {
    const response = await call("GET", `/invoices?${query}&pageSize=100`, partnerToken);
    if (response.status === 200) {
      const body = await json<{ items: Array<{ issueDate: string }> }>(response);
      assert.ok(body.items.every((item) => item.issueDate >= "2026-11-01"), query);
    }
  }
  assert.equal((await call("GET", `/invoices/${oldInvoiceId}`, partnerToken)).status, 404);
  assert.equal((await call("GET", `/invoices/${oldInvoiceId}/pdf`, partnerToken)).status, 404);
  assert.equal((await call("GET", `/invoices/${newInvoiceId}`, partnerToken)).status, 200);

  const notes = await json<{ items: Array<{ id: string; issueDate: string }> }>(await call("GET", "/delivery-notes?pageSize=100", partnerToken));
  assert.ok(notes.items.every((item) => item.issueDate >= "2026-11-01"));
  assert.ok(notes.items.some((item) => item.id === newNoteId));
  assert.ok(!notes.items.some((item) => item.id === oldNoteId));
  assert.equal((await call("GET", `/delivery-notes/${oldNoteId}`, partnerToken)).status, 404);
  assert.equal((await call("GET", `/delivery-notes/${newNoteId}`, partnerToken)).status, 200);
});

test("el resumen del socio no incluye octubre ni pendientes anteriores", async () => {
  const masterSummary = await json<{ sales: string; receivables: string }>(
    await call("GET", "/finance/summary?from=2026-10-01&to=2026-11-30", masterToken),
  );
  const partnerSummary = await json<{ sales: string; receivables: string }>(
    await call("GET", "/finance/summary?from=2026-10-01&to=2026-11-30", partnerToken),
  );
  assert.ok(Number(masterSummary.sales) > Number(partnerSummary.sales), "el maestro ve octubre, el socio no");
  assert.ok(Number(masterSummary.receivables) > Number(partnerSummary.receivables), "pendiente de cobro: solo desde noviembre");
  assert.equal((await call("GET", "/finance/summary?from=2026-10-01&to=2026-10-31", partnerToken)).status, 403);
  const monthly = await json<Array<{ month: string }>>(await call("GET", "/finance/monthly?months=24", partnerToken));
  // La app de prueba fija "hoy" en 2026-11-20 (así el socio ve 1 mes) pero la base de datos usa la fecha real:
  // se espera ese único mes, el actual de la base, y nunca octubre ni anteriores.
  assert.deepEqual(monthly.map((row) => row.month), [new Date().toISOString().slice(0, 7)]);
  assert.ok(monthly.every((row) => row.month >= "2026-11"));
  const masterMonthly = await json<Array<{ month: string }>>(await call("GET", "/finance/monthly?months=24", masterToken));
  assert.ok(masterMonthly.length > 1);
});

test("el socio puede crear y emitir albaranes y facturas, pero con fecha dentro del periodo", async () => {
  const noteResponse = await call("POST", "/delivery-notes", partnerToken, { contactId: customerId, series: "A", issueDate: "2026-11-18" });
  assert.equal(noteResponse.status, 201);
  const note = await json<{ id: string }>(noteResponse);
  assert.equal((await call("POST", `/delivery-notes/${note.id}/lines`, partnerToken, { productId, quantity: "5" })).status, 201);
  assert.equal((await call("POST", `/delivery-notes/${note.id}/issue`, partnerToken)).status, 200);

  assert.equal((await call("POST", "/delivery-notes", partnerToken, { contactId: customerId, series: "A", issueDate: "2026-10-30" })).status, 403);
  assert.equal((await call("POST", "/invoices", partnerToken, { contactId: customerId, series: "F", issueDate: "2026-10-30" })).status, 403);

  const invoiceResponse = await call("POST", "/invoices", partnerToken, { contactId: customerId, series: "F", issueDate: "2026-11-18" });
  assert.equal(invoiceResponse.status, 201);
  const invoice = await json<{ id: string }>(invoiceResponse);
  assert.equal((await call("POST", `/invoices/${invoice.id}/lines`, partnerToken, { productId, quantity: "3" })).status, 201);
  assert.equal((await call("POST", `/invoices/${invoice.id}/issue`, partnerToken)).status, 200);
});

test("el socio NO puede anular, borrar, editar emitidos ni facturar albaranes antiguos", async () => {
  assert.equal((await call("POST", `/invoices/${newInvoiceId}/cancel`, partnerToken)).status, 403);
  assert.equal((await call("PATCH", `/invoices/${newInvoiceId}`, partnerToken, { notes: "cambio" })).status, 403, "factura emitida: no editable");
  // Regla acordada: un socio SÍ puede añadir y quitar líneas de una factura emitida, pero no editar sus datos ni sus líneas, ni borrarla.
  assert.notEqual((await call("POST", `/invoices/${newInvoiceId}/lines`, partnerToken, { productId, quantity: "1" })).status, 403, "añadir líneas está permitido");
  assert.equal((await call("PATCH", `/invoices/${newInvoiceId}/lines/00000000-0000-4000-8000-000000000001`, partnerToken, { quantity: "2" })).status, 403, "editar una línea emitida: no");
  assert.equal((await call("DELETE", `/invoices/${newInvoiceId}`, partnerToken)).status, 403, "borrar la factura: nunca");
  assert.equal((await call("DELETE", `/delivery-notes/${newNoteId}`, partnerToken)).status, 403);
  assert.equal((await call("POST", `/delivery-notes/${newNoteId}/cancel`, partnerToken)).status, 403);
  assert.equal((await call("POST", "/delivery-notes/from-last", partnerToken, { contactId: customerId })).status, 403);
  assert.equal((await call("POST", "/invoices/from-delivery-notes", partnerToken, { deliveryNoteIds: [oldNoteId], series: "F", issueDate: "2026-11-20" })).status, 404);
});

test("el socio puede registrar el cobro de una factura emitida, pero no borrarlo", async () => {
  const paid = await call("POST", `/invoices/${newInvoiceId}/payments`, partnerToken, { amount: "1", paidAt: "2026-11-20T10:00:00Z", method: "cash" });
  assert.equal(paid.status, 201, "marcar pagada: permitido al socio");
  const payment = await json<{ id: string }>(paid);
  assert.equal((await call("GET", `/invoices/${newInvoiceId}/payments`, partnerToken)).status, 200);
  assert.equal((await call("DELETE", `/payments/${payment.id}`, partnerToken)).status, 403, "borrar un cobro: solo el maestro");
  assert.equal((await call("DELETE", `/payments/${payment.id}`, masterToken)).status, 204, "el maestro sí");
});

test("albaranes: el filtro de cobro separa sin cobrar y cobrados", async () => {
  const ids = async (paid: string) => (await json<{ items: Array<{ id: string }> }>(await call("GET", `/delivery-notes?paid=${paid}&pageSize=100`, masterToken))).items.map((n) => n.id);
  assert.ok((await ids("false")).includes(newNoteId), "emitido y sin cobrar");
  assert.ok(!(await ids("true")).includes(newNoteId));
  const marked = await call("POST", `/delivery-notes/${newNoteId}/paid`, masterToken, { paid: true, side: "side_a" });
  assert.equal(marked.status, 200);
  assert.ok((await ids("true")).includes(newNoteId), "ya cobrado");
  assert.ok(!(await ids("false")).includes(newNoteId));
  const all = (await json<{ items: Array<{ id: string }> }>(await call("GET", "/delivery-notes?pageSize=100", masterToken))).items.map((n) => n.id);
  assert.ok(all.includes(newNoteId), "sin filtro salen todos");
  // Un socio también puede filtrar (solo ve desde noviembre).
  assert.equal((await call("GET", "/delivery-notes?paid=false", partnerToken)).status, 200);
  await call("POST", `/delivery-notes/${newNoteId}/paid`, masterToken, { paid: false });
});

test("el maestro sigue viéndolo todo y modificándolo todo", async () => {
  const invoices = await json<{ items: Array<{ id: string }> }>(await call("GET", "/invoices?pageSize=100", masterToken));
  assert.ok(invoices.items.some((item) => item.id === oldInvoiceId));
  assert.equal((await call("GET", `/invoices/${oldInvoiceId}`, masterToken)).status, 200);
  assert.equal((await call("GET", "/purchases", masterToken)).status, 200);
  assert.equal((await call("PATCH", `/products/${productId}`, masterToken, { salePrice: "1.5000" })).status, 200);
});

test("al dar de baja a un socio pierde el acceso de inmediato y no puede volver a entrar", async () => {
  assert.equal((await call("GET", "/invoices", partnerToken)).status, 200);
  assert.equal((await call("DELETE", `/team/members/${partnerAccessIds[0]}`, masterToken)).status, 204);
  assert.equal((await call("GET", "/invoices", partnerToken)).status, 401, "el token existente deja de valer");
  await assert.rejects(
    () => auth.googleLogin(PARTNERS[0]!, "Socio Uno"),
    (error: unknown) => (error as { code?: string }).code === "google_account_not_authorized",
  );
  assert.equal((await call("DELETE", `/team/members/${partnerAccessIds[0]}`, masterToken)).status, 404, "ya estaba dado de baja");
  // Se libera una plaza para otro socio.
  assert.equal((await call("POST", "/team/members", masterToken, { email: "nuevo@example.test" })).status, 201);
});

test("la nevera tiene dos sitios: local y garaje; el total es la suma y cada uno se cuenta por separado", async () => {
  const overview = async () =>
    json<{ fridgeKg: string; fridgeLocalKg: string; fridgeGarageKg: string; items: Array<{ productId: string; fridgeQuantity: string | null; fridgeLocalQuantity: string | null; fridgeGarageQuantity: string | null }> }>(
      await call("GET", "/stock/potato", masterToken),
    );
  assert.equal((await call("POST", "/stock/potato/fridge", masterToken, { productId, quantity: "10", mode: "set", location: "local" })).status, 200);
  assert.equal((await call("POST", "/stock/potato/fridge", masterToken, { productId, quantity: "20", mode: "set", location: "garage" })).status, 200);
  let state = await overview();
  assert.equal(Number(state.fridgeLocalKg), 10);
  assert.equal(Number(state.fridgeGarageKg), 20);
  assert.equal(Number(state.fridgeKg), 30, "el total es local + garaje");
  const item = state.items.find((entry) => entry.productId === productId)!;
  assert.equal(Number(item.fridgeQuantity), 30);
  assert.equal(Number(item.fridgeLocalQuantity), 10);
  assert.equal(Number(item.fridgeGarageQuantity), 20);
  // Sumar una tirada al garaje no toca el local; sin ubicación es el local.
  assert.equal((await call("POST", "/stock/potato/fridge", masterToken, { productId, quantity: "5", mode: "add", location: "garage" })).status, 200);
  assert.equal((await call("POST", "/stock/potato/fridge", masterToken, { productId, quantity: "2", mode: "add" })).status, 200);
  state = await overview();
  assert.equal(Number(state.fridgeLocalKg), 12);
  assert.equal(Number(state.fridgeGarageKg), 25);
  assert.equal(Number(state.fridgeKg), 37);
  assert.equal((await call("POST", "/stock/potato/fridge", masterToken, { productId, quantity: "1", mode: "set", location: "sotano" })).status, 400);
  // El maestro también puede contarlas desde Stock.
  assert.equal((await call("POST", "/stock/fridge", masterToken, { productId, quantity: "3", location: "garage" })).status, 200);
  state = await overview();
  assert.equal(Number(state.fridgeGarageKg), 3);
  assert.equal(Number(state.fridgeLocalKg), 12, "contar el garaje no cambia el local");

  // Son las mismas patatas: lo que se entrega después sale del total, primero del garaje y lo que falte del local.
  const sale = await json<{ id: string }>(await call("POST", "/delivery-notes", masterToken, { contactId: customerId, series: "A", issueDate: "2026-11-25" }));
  assert.equal((await call("POST", `/delivery-notes/${sale.id}/lines`, masterToken, { productId, quantity: "5" })).status, 201);
  assert.equal((await call("POST", `/delivery-notes/${sale.id}/issue`, masterToken)).status, 200);
  state = await overview();
  assert.equal(Number(state.fridgeKg), 10, "15 - 5");
  assert.equal(Number(state.fridgeGarageKg), 0, "el garaje se vacía primero");
  assert.equal(Number(state.fridgeLocalKg), 10, "y los 2 kg que faltaban salen del local");
  // Después de contar una nevera, la otra conserva su cantidad actual.
  assert.equal((await call("POST", "/stock/potato/fridge", masterToken, { productId, quantity: "4", mode: "add", location: "garage" })).status, 200);
  state = await overview();
  assert.equal(Number(state.fridgeGarageKg), 4);
  assert.equal(Number(state.fridgeLocalKg), 10);
});
