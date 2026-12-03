import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, buildWeeklyStats, mondayOf, weekStarts, type SaleRow } from "../src/finance/weekly-stats.js";

test("las semanas van de lunes a domingo y se numeran hasta la actual", () => {
  assert.equal(mondayOf("2026-12-03"), "2026-11-30"); // jueves
  assert.equal(mondayOf("2026-11-30"), "2026-11-30"); // lunes
  assert.equal(mondayOf("2026-12-06"), "2026-11-30"); // domingo
  assert.equal(addDays("2026-12-30", 3), "2027-01-02");
  assert.deepEqual(weekStarts("2026-12-03", 3), ["2026-11-16", "2026-11-23", "2026-11-30"]);
});

test("junta pedidos y ventas por semana y calcula el margen solo con el coste conocido", () => {
  const starts = ["2026-11-23", "2026-11-30"];
  const sale = (patch: Partial<SaleRow>): SaleRow => ({
    weekStart: "2026-11-23",
    key: "p1",
    productId: "p1",
    name: "Agria panadera",
    unit: "kg",
    unitsPerPackage: 2.5,
    qty: 100,
    base: 150,
    cost: 0.6,
    ...patch,
  });
  const stats = buildWeeklyStats(
    starts,
    [
      sale({}),
      sale({ weekStart: "2026-11-30", qty: 50, base: 80 }),
      // Producto sin coste conocido: cuenta en ventas pero no en el margen.
      sale({ key: "p2", productId: "p2", name: "Ajo pelado", unitsPerPackage: null, qty: 10, base: 65, cost: null }),
      // Línea suelta sin producto (sin cantidad normalizada).
      sale({ key: "x:Portes", productId: null, name: "Portes", unit: null, unitsPerPackage: null, qty: null, base: 12, cost: null }),
      // Fuera del rango: se ignora.
      sale({ weekStart: "2026-01-05", base: 999 }),
    ],
    [
      { weekStart: "2026-11-30", orders: 2, kg: 30, bags: 20 },
      { weekStart: "2026-11-30", orders: 1, kg: 10, bags: 0 },
    ],
  );
  const [first, second] = stats.weeks;
  assert.equal(first!.salesBase, 150 + 65 + 12);
  assert.equal(first!.salesKg, 110);
  assert.equal(first!.margin, 90, "solo el producto con coste: 150 - 100 x 0,60");
  assert.equal(first!.marginBase, 150);
  assert.equal(second!.orders, 3);
  assert.equal(second!.ordersKg, 40);
  assert.equal(second!.ordersBags, 20);
  assert.equal(stats.products[0]!.name, "Agria panadera", "ordenados por ventas");
  assert.equal(stats.products[0]!.bagKg, 2.5);
  assert.deepEqual(stats.products[0]!.weeks.map((week) => week.qty), [100, 50]);
  const ajo = stats.products.find((product) => product.name === "Ajo pelado")!;
  assert.equal(ajo.weeks[0]!.margin, null);
});
