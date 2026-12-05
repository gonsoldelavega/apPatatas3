import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { bootstrapInitialAccount } from "../../src/auth/bootstrap.js";
import type { SessionIdentity } from "../../src/auth/repository.js";
import { createDatabaseProbe, withTenantTransaction, type Database } from "../../src/database/client.js";
import { DeliveryNoteService } from "../../src/delivery-notes/service.js";
import { FinanceService } from "../../src/finance/service.js";
import { addDays, weekStarts } from "../../src/finance/weekly-stats.js";
import { OrdersService } from "../../src/workspace/orders.js";

const databaseUrl = process.env.DATABASE_URL;
const adminUrl = process.env.DATABASE_ADMIN_URL;
let api: Database;
let admin: Database;
let owner: SessionIdentity;
let finance: FinanceService;
let starts: string[] = [];

before(async () => {
  assert.ok(databaseUrl && adminUrl);
  admin = createDatabaseProbe(adminUrl);
  api = createDatabaseProbe(databaseUrl);
  await admin.pool.query("truncate table audit_events, users, companies cascade");
  await bootstrapInitialAccount(admin.pool, {
    companyName: "Estadisticas",
    email: "stats@example.test",
    displayName: "Owner Stats",
    password: "stats-integration-password",
  });
  const row = await admin.pool.query<{ companyId: string; userId: string }>(
    `select m.company_id "companyId", m.user_id "userId" from memberships m join users u on u.id=m.user_id where u.email='stats@example.test'`,
  );
  owner = { ...row.rows[0]!, familyId: "00000000-0000-4000-8000-0000000000cc", email: "stats@example.test", displayName: "Owner Stats", companyName: "Estadisticas", role: "owner" };
  finance = new FinanceService(api.pool);

  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });
  starts = weekStarts(today, 3);

  const { customerId, productId, supplierId } = await withTenantTransaction(api.pool, owner, async (client) => {
    const customer = await client.query<{ id: string }>(
      `insert into contacts(company_id,kind,legal_name,tax_id,address) values($1,'customer','Bar Estadistica','TEST-ST-C','{}') returning id`,
      [owner.companyId],
    );
    const supplier = await client.query<{ id: string }>(
      `insert into contacts(company_id,kind,legal_name,tax_id,address) values($1,'supplier','Proveedor Estadistica','TEST-ST-S','{}') returning id`,
      [owner.companyId],
    );
    const product = await client.query<{ id: string }>(
      `insert into products(company_id,name,sku,unit,sale_price,tax_rate,package_kind,package_label,units_per_package)
       values($1,'Agria panadera','TEST-ST-P','kg',1.5,4,'bag','Bolsa 2,5 kg',2.5) returning id`,
      [owner.companyId],
    );
    return { customerId: customer.rows[0]!.id, productId: product.rows[0]!.id, supplierId: supplier.rows[0]!.id };
  });

  // Coste: 100 kg a 0,60 €/kg confirmados.
  const purchase = (await finance.createPurchase(owner, {
    supplierId,
    supplierInvoiceNumber: "ST-1",
    issueDate: starts[0]!,
    category: "mercancia",
    status: "draft",
    lines: [{ productId, description: "Agria panadera", quantity: "100", unit: "kg", unitCost: "0.6", taxRate: "4" }],
  } as unknown as Parameters<FinanceService["createPurchase"]>[1])) as { id: string };
  await finance.transitionPurchase(owner, purchase.id, "confirmed");

  // Ventas: la semana pasada 100 kg a 1,50 (150 €) y esta semana 50 kg a 1,60 (80 €), como albaranes emitidos.
  const delivery = new DeliveryNoteService(api.pool);
  for (const [issueDate, quantity, unitPrice] of [[addDays(starts[1]!, 1), "100", "1.5"], [starts[2]!, "50", "1.6"]] as const) {
    const note = await delivery.create(owner, { contactId: customerId, series: "ST", issueDate });
    await delivery.addLine(owner, note!.id, { productId, quantity, unitPrice });
    await delivery.issue(owner, note!.id);
  }
  // Un albarán sin emitir no cuenta.
  const draft = await delivery.create(owner, { contactId: customerId, series: "ST", issueDate: starts[2]! });
  await delivery.addLine(owner, draft!.id, { productId, quantity: "999", unitPrice: "1.5" });

  // Pedidos de esta semana: uno con 20 bolsas y 30 kg y otro cancelado (no cuenta).
  const orders = new OrdersService(api.pool);
  await orders.create(owner, {
    contactId: customerId,
    lines: [
      { productId, unit: "bolsa", quantity: "20" },
      { productId, unit: "kg", quantity: "30" },
    ],
  });
  const cancelled = await orders.create(owner, { contactId: customerId, lines: [{ productId, unit: "kg", quantity: "500" }] });
  await orders.cancel(owner, cancelled.id);
});

after(async () => {
  await api.pool.end();
  await admin.pool.end();
});

test("estadísticas semanales: pedidos, ventas por producto y margen estimado con el coste de las compras", async () => {
  const stats = await finance.weeklyStats(owner, 3);
  assert.deepEqual(stats.weeks.map((week) => week.weekStart), starts);
  const [older, last, current] = stats.weeks as [typeof stats.weeks[number], typeof stats.weeks[number], typeof stats.weeks[number]];

  assert.equal(older.salesBase, 0);
  assert.equal(last.salesKg, 100);
  assert.equal(last.salesBase, 150);
  assert.equal(last.margin, 90, "150 € de venta menos 100 kg a 0,60 €");
  assert.equal(current.salesKg, 50);
  assert.equal(current.salesBase, 80);
  assert.equal(current.margin, 50, "80 € menos 50 kg a 0,60 €");
  assert.equal(current.marginBase, 80);

  assert.equal(current.orders, 1, "el pedido cancelado no cuenta");
  assert.equal(current.ordersBags, 20);
  assert.equal(current.ordersKg, 30);
  assert.equal(last.orders, 0);

  const product = stats.products.find((item) => item.name === "Agria panadera");
  assert.ok(product);
  assert.equal(product.bagKg, 2.5);
  assert.equal(product.costPerUnit, 0.6);
  assert.deepEqual(product.weeks.map((week) => week.qty), [0, 100, 50]);
  assert.deepEqual(product.weeks.map((week) => week.base), [0, 150, 80]);
  assert.equal(product.weeks[1]!.margin, 90);
});

test("el resumen de Inicio suma facturas (con IVA) y albaranes (sin IVA) y resta compras y gastos fijos", async () => {
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });
  const summary = (await finance.summary(owner, { from: starts[0]!, to: today })) as Record<string, string>;
  // Albaranes emitidos sin facturar: 100 kg x 1,50 + 50 kg x 1,60 = 230, SIN IVA (el IVA solo llega si pasan a factura).
  // Compra: 100 kg x 0,60 + 4 % de IVA.
  assert.equal(Number(summary.deliveryNotes), 230);
  assert.equal(Number(summary.sales), 0);
  assert.equal(Number(summary.purchases), 62.4);
  assert.equal(Number(summary.recurring), 0);
  assert.equal(Number(summary.balance), -62.4, "legal, sin albaranes");
  assert.equal(Number(summary.balanceWithDeliveryNotes), 167.6, "230 - 62,40");
});
