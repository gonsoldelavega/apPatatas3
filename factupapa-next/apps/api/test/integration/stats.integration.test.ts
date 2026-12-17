import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { bootstrapInitialAccount } from "../../src/auth/bootstrap.js";
import type { SessionIdentity } from "../../src/auth/repository.js";
import { createDatabaseProbe, withTenantTransaction, type Database } from "../../src/database/client.js";
import { DeliveryNoteService } from "../../src/delivery-notes/service.js";
import { FinanceService } from "../../src/finance/service.js";
import { addDays, dayIndexOf, mondayOf } from "../../src/finance/live-stats.js";
import { OrdersService } from "../../src/workspace/orders.js";

const databaseUrl = process.env.DATABASE_URL;
const adminUrl = process.env.DATABASE_ADMIN_URL;
let api: Database;
let admin: Database;
let owner: SessionIdentity;
let finance: FinanceService;
let today = "";
let previousMonday = "";
let currentMonday = "";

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

  today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });
  currentMonday = mondayOf(today);
  previousMonday = addDays(currentMonday, -7);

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
    issueDate: previousMonday,
    category: "mercancia",
    status: "draft",
    lines: [{ productId, description: "Agria panadera", quantity: "100", unit: "kg", unitCost: "0.6", taxRate: "4" }],
  } as unknown as Parameters<FinanceService["createPurchase"]>[1])) as { id: string };
  await finance.transitionPurchase(owner, purchase.id, "confirmed");

  // Ventas como albaranes emitidos: el martes de la semana pasada 100 kg a 1,50 (150 €) y el lunes de esta 50 kg a 1,60 (80 €).
  const delivery = new DeliveryNoteService(api.pool);
  for (const [issueDate, quantity, unitPrice] of [[addDays(previousMonday, 1), "100", "1.5"], [currentMonday, "50", "1.6"]] as const) {
    const note = await delivery.create(owner, { contactId: customerId, series: "ST", issueDate });
    await delivery.addLine(owner, note!.id, { productId, quantity, unitPrice });
    await delivery.issue(owner, note!.id);
  }
  // Un albarán sin emitir no cuenta.
  const draft = await delivery.create(owner, { contactId: customerId, series: "ST", issueDate: currentMonday });
  await delivery.addLine(owner, draft!.id, { productId, quantity: "999", unitPrice: "1.5" });

  // Pedidos de hoy: uno con 20 bolsas y 30 kg y otro cancelado (no cuenta).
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

test("estadísticas en directo: esta semana día a día frente a la anterior, con pedidos, ventas por producto y margen", async () => {
  const stats = await finance.liveStats(owner);
  assert.equal(stats.today, today);
  assert.equal(stats.dayIndex, dayIndexOf(today));
  assert.deepEqual(stats.weekStarts, [previousMonday, currentMonday]);
  const [previous, current] = stats.days;
  assert.equal(previous.length, 7);
  assert.equal(current.length, 7);

  assert.equal(previous[1]!.salesKg, 100, "martes de la semana anterior");
  assert.equal(previous[1]!.salesBase, 150);
  assert.equal(previous[1]!.margin, 90, "150 € menos 100 kg a 0,60 €");
  assert.equal(current[0]!.salesKg, 50, "lunes de esta semana");
  assert.equal(current[0]!.salesBase, 80);
  assert.equal(current[0]!.margin, 50);

  const todayCell = current[stats.dayIndex]!;
  assert.equal(todayCell.orders, 1, "el pedido cancelado no cuenta");
  assert.equal(todayCell.ordersBags, 20);
  assert.equal(todayCell.ordersKg, 30);

  const product = stats.products.find((item) => item.name === "Agria panadera");
  assert.ok(product);
  assert.equal(product.bagKg, 2.5);
  assert.equal(product.costPerUnit, 0.6);
  assert.equal(product.days[0][1]!.qty, 100);
  assert.equal(product.days[1][0]!.qty, 50);
});

test("explorador de estadísticas: datos por día con cliente y producto, pedidos y compras", async () => {
  const data = await finance.exploreStats(owner);
  assert.equal(data.to, today);
  assert.ok(data.from < today);
  const tuesday = data.sales.find((row) => row.date === addDays(previousMonday, 1));
  assert.ok(tuesday);
  assert.equal(tuesday.client, "Bar Estadistica");
  assert.equal(tuesday.product, "Agria panadera");
  assert.equal(tuesday.unit, "kg");
  assert.equal(tuesday.qty, 100);
  assert.equal(tuesday.base, 150);
  assert.equal(tuesday.cost, 0.6);
  assert.ok(data.orders.some((row) => row.date === today && row.orders === 1 && row.client === "Bar Estadistica"));
  assert.ok(data.purchases.every((row) => typeof row.base === "number" && row.supplier.length > 0));
});

test("consumo semanal: kilos por cliente, producto y día, con los kilos por bolsa y sin importes ni costes", async () => {
  const data = await finance.weeklyVolume(owner);
  assert.equal(data.to, today);
  const tuesday = data.sales.find((row) => row.date === addDays(previousMonday, 1));
  assert.ok(tuesday);
  assert.equal(tuesday.client, "Bar Estadistica");
  assert.equal(tuesday.product, "Agria panadera");
  assert.equal(tuesday.unit, "kg");
  assert.equal(tuesday.qty, 100);
  assert.equal(tuesday.perBag, 2.5);
  assert.ok(!("base" in tuesday) && !("cost" in tuesday), "no expone importes ni costes");
});

test("el resumen de Inicio suma facturas (con IVA) y albaranes (sin IVA) y resta compras y gastos fijos", async () => {
  const summary = (await finance.summary(owner, { from: previousMonday, to: today })) as Record<string, string>;
  // Albaranes emitidos sin facturar: 100 kg x 1,50 + 50 kg x 1,60 = 230, SIN IVA (el IVA solo llega si pasan a factura).
  // Compra: 100 kg x 0,60 + 4 % de IVA.
  assert.equal(Number(summary.deliveryNotes), 230);
  assert.equal(Number(summary.sales), 0);
  assert.equal(Number(summary.purchases), 62.4);
  assert.equal(Number(summary.recurring), 0);
  assert.equal(Number(summary.balance), -62.4, "legal, sin albaranes");
  assert.equal(Number(summary.balanceWithDeliveryNotes), 167.6, "230 - 62,40");
});

test("el balance de Inicio y el gráfico mensual usan las mismas reglas y los borradores se avisan como «sin contar»", async () => {
  const monthStart = `${today.slice(0, 7)}-01`;
  const monthEnd = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).toISOString().slice(0, 10);

  // Un gasto fijo dado de baja este mes sigue contando este mes (también en el gráfico).
  const recurring = (await finance.createRecurring(owner, {
    supplierId: null,
    name: "Gestoría de prueba",
    category: "gestoria",
    amount: "40",
    taxRate: "0",
    chargeDay: 1,
    startsOn: monthStart,
    endsOn: null,
    notes: null,
  } as unknown as Parameters<FinanceService["createRecurring"]>[1])) as { id: string };
  await finance.deactivateRecurring(owner, recurring.id);

  // Una compra apuntada pero sin confirmar no cuenta, y se avisa.
  const supplier = await withTenantTransaction(api.pool, owner, async (client) =>
    (await client.query<{ id: string }>(`select id from contacts where kind='supplier' limit 1`)).rows[0]!.id,
  );
  await finance.createPurchase(owner, {
    supplierId: supplier,
    supplierInvoiceNumber: "ST-BORRADOR",
    issueDate: today,
    category: "mercancia",
    status: "draft",
    lines: [{ description: "Borrador", quantity: "1", unit: "kg", unitCost: "50", taxRate: "0" }],
  } as unknown as Parameters<FinanceService["createPurchase"]>[1]);

  const summary = (await finance.summary(owner, { from: monthStart, to: monthEnd })) as Record<string, any>;
  const monthly = (await finance.monthlySummary(owner, 1)) as Array<Record<string, string>>;
  const current = monthly.at(-1)!;
  assert.equal(Number(current.recurring), Number(summary.recurring), "mismo gasto fijo en Inicio y en el gráfico");
  assert.ok(Number(summary.recurring) >= 40);
  assert.equal(Number(current.balanceWithDeliveryNotes), Number(summary.balanceWithDeliveryNotes), "mismo resultado en Inicio y en el gráfico");
  assert.equal(Number(current.deliveryNotes), Number(summary.deliveryNotes));
  assert.equal(summary.notCounted.purchaseDrafts.count, 1);
  assert.equal(Number(summary.notCounted.purchaseDrafts.total), 50);
});

test("análisis de un cliente: ventas, margen y pedidos solo de ese cliente, y cliente inexistente da 404", async () => {
  const customerId = await withTenantTransaction(api.pool, owner, async (client) =>
    (await client.query<{ id: string }>(`select id from contacts where tax_id='TEST-ST-C'`)).rows[0]!.id,
  );
  const insights = await finance.customerInsights(owner, customerId);
  assert.equal(insights.name, "Bar Estadistica");
  // Los dos albaranes de prueba caen este mes o el anterior según el día en que se ejecute el test: la suma no cambia.
  assert.equal(Math.round((insights.thisMonth.base + insights.previousMonth.base) * 100) / 100, 230);
  assert.equal(Math.round((insights.thisMonth.margin + insights.previousMonth.margin) * 100) / 100, 140, "90 + 50");
  assert.equal(insights.forecast.thisWeekOrders, 1, "el pedido cancelado no cuenta");
  assert.equal(insights.forecast.thisWeekKg, 80, "20 bolsas de 2,5 kg + 30 kg");
  assert.equal(insights.forecast.confidence, "baja");
  assert.equal(insights.products[0]!.name, "Agria panadera");

  await assert.rejects(finance.customerInsights(owner, "00000000-0000-4000-8000-00000000dead"), (error: { code?: string; message?: string }) => /not_found/.test(String(error.code ?? error.message)));
});
