import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCustomerInsights, buildForecast, previousMonthStart, samePointPreviousMonth, salesWindow } from "../src/finance/customer-insights.js";
import type { SaleDayRow } from "../src/finance/live-stats.js";

const sale = (patch: Partial<SaleDayRow>): SaleDayRow => ({
  date: "2026-12-01", key: "p1", productId: "p1", name: "Agria", unit: "kg", unitsPerPackage: 2.5, qty: 100, base: 150, cost: 0.6, ...patch,
});

test("fechas del mes anterior y a la misma altura", () => {
  assert.equal(previousMonthStart("2026-12-09"), "2026-11-01");
  assert.equal(previousMonthStart("2026-01-15"), "2025-12-01");
  assert.equal(samePointPreviousMonth("2026-12-09"), "2026-11-09");
  assert.equal(samePointPreviousMonth("2026-03-31"), "2026-02-28", "se recorta si el mes anterior es más corto");
  assert.equal(salesWindow("2026-12-09").from, "2026-09-10", "los 90 días llegan más atrás que el mes anterior");
});

test("ventas y margen del mes frente al anterior (entero y a la misma altura) y productos", () => {
  const stats = buildCustomerInsights(
    "2026-12-09",
    [
      sale({ date: "2026-12-02", qty: 50, base: 80 }), // este mes
      sale({ date: "2026-12-08", qty: 20, base: 32 }),
      sale({ date: "2026-11-05", qty: 100, base: 150 }), // mes anterior, antes del día 9
      sale({ date: "2026-11-20", qty: 40, base: 64 }), // mes anterior, después del día 9
      sale({ key: "p2", productId: "p2", name: "Ajo", date: "2026-12-03", qty: 10, base: 65, cost: null }),
    ],
    [],
  );
  assert.equal(stats.thisMonth.base, 80 + 32 + 65);
  assert.equal(stats.thisMonth.kg, 80, "el ajo cuenta en kg porque su unidad es kg");
  assert.equal(stats.thisMonth.margin, 50 + 20, "50 kg a 1,60 - coste 0,60 + 20 kg: 32 - 12; el ajo sin coste no entra");
  assert.equal(stats.previousMonth.base, 214);
  assert.equal(stats.previousMonthSamePoint.base, 150, "hasta el día 9 del mes anterior");
  assert.equal(stats.products[0]!.name, "Agria");
});

test("estimación de pedidos: media de 4 semanas, fiabilidad y aviso de retraso", () => {
  // Hoy miércoles 9 dic. Semanas completas: ... 16 nov, 23 nov, 30 nov (la actual empieza el 7 dic).
  const orders = [
    { date: "2026-11-03", kg: 100 }, { date: "2026-11-10", kg: 110 }, { date: "2026-11-17", kg: 90 },
    { date: "2026-11-24", kg: 100 }, { date: "2026-12-01", kg: 100 }, { date: "2026-12-08", kg: 40 },
  ];
  const forecast = buildForecast("2026-12-09", orders);
  assert.equal(forecast.weeks.length, 8);
  assert.equal(forecast.estimatedKgNextWeek, 100, "media de 16, 23 y 30 nov y 9 nov ≈ (90+100+100+110)/4");
  assert.equal(forecast.confidence, "alta");
  assert.equal(forecast.thisWeekKg, 40);
  assert.equal(forecast.usualGapDays, 7);
  assert.equal(forecast.lateToOrder, false);
  assert.equal(forecast.daysSinceLastOrder, 1);

  const late = buildForecast("2026-12-20", orders);
  assert.equal(late.lateToOrder, true, "12 días sin pedir y suele pedir cada 7");

  const empty = buildForecast("2026-12-09", []);
  assert.equal(empty.confidence, "baja");
  assert.equal(empty.estimatedKgNextWeek, 0);
  assert.equal(empty.lastOrderDate, null);
  assert.equal(empty.lateToOrder, false);
});
