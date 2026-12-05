import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, buildLiveStats, dayIndexOf, liveWindow, mondayOf, type SaleDayRow } from "../src/finance/live-stats.js";

test("las semanas van de lunes a domingo y la ventana pedida empieza el lunes de la semana anterior", () => {
  assert.equal(mondayOf("2026-12-09"), "2026-12-07"); // miércoles
  assert.equal(dayIndexOf("2026-12-09"), 2);
  assert.equal(dayIndexOf("2026-12-07"), 0);
  assert.equal(dayIndexOf("2026-12-13"), 6);
  assert.deepEqual(liveWindow("2026-12-09"), { from: "2026-11-30", to: "2026-12-09" });
  assert.equal(addDays("2026-12-30", 3), "2027-01-02");
});

test("reparte pedidos y ventas por día en las dos semanas y calcula el margen solo con el coste conocido", () => {
  const sale = (patch: Partial<SaleDayRow>): SaleDayRow => ({
    date: "2026-12-01",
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
  // Hoy es miércoles 9 dic: la semana anterior es 30 nov - 6 dic y esta, 7 - 13 dic.
  const stats = buildLiveStats(
    "2026-12-09",
    [
      sale({}), // martes de la semana anterior
      sale({ date: "2026-12-07", qty: 50, base: 80 }), // lunes de esta semana
      sale({ date: "2026-12-09", qty: 20, base: 32 }), // hoy
      sale({ key: "p2", productId: "p2", name: "Ajo pelado", unitsPerPackage: null, date: "2026-12-07", qty: 10, base: 65, cost: null }),
      sale({ key: "x:Portes", productId: null, name: "Portes", unit: null, unitsPerPackage: null, date: "2026-12-08", qty: null, base: 12, cost: null }),
      sale({ date: "2026-11-20", base: 999 }), // fuera de las dos semanas: se ignora
    ],
    [
      { date: "2026-12-01", orders: 2, kg: 30, bags: 20 },
      { date: "2026-12-09", orders: 1, kg: 10, bags: 0 },
    ],
  );
  assert.deepEqual(stats.weekStarts, ["2026-11-30", "2026-12-07"]);
  assert.equal(stats.dayIndex, 2);
  assert.equal(stats.days[0].length, 7);
  assert.equal(stats.days[1].length, 7);
  assert.equal(stats.days[0][1]!.date, "2026-12-01");
  assert.equal(stats.days[0][1]!.salesBase, 150);
  assert.equal(stats.days[0][1]!.margin, 90, "150 - 100 x 0,60");
  assert.equal(stats.days[0][1]!.orders, 2);
  assert.equal(stats.days[1][0]!.salesBase, 80 + 65, "el lunes: agria + ajo (el ajo sin coste cuenta en ventas, no en margen)");
  assert.equal(stats.days[1][0]!.margin, 50);
  assert.equal(stats.days[1][0]!.marginBase, 80);
  assert.equal(stats.days[1][1]!.salesBase, 12, "línea suelta sin producto");
  assert.equal(stats.days[1][2]!.orders, 1);
  assert.equal(stats.days[1][3]!.salesBase, 0, "los días que faltan salen a cero");
  const agria = stats.products.find((product) => product.name === "Agria panadera")!;
  assert.equal(agria.bagKg, 2.5);
  assert.deepEqual(agria.days[0].map((day) => day.qty), [0, 100, 0, 0, 0, 0, 0]);
  assert.deepEqual(agria.days[1].map((day) => day.qty), [50, 0, 20, 0, 0, 0, 0]);
  assert.equal(stats.products[0]!.name, "Agria panadera", "ordenados por ventas");
});
