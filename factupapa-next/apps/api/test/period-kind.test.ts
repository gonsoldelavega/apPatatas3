import assert from "node:assert/strict";
import { test } from "node:test";
import { inferPeriodKind, invoiceTypeLabel, showPeriod } from "../src/invoices/period-kind.js";

test("el tipo se deduce de los albaranes: uno solo es única; hasta 7 días semanal; hasta 16 quincenal; más mensual", () => {
  assert.equal(inferPeriodKind("2026-12-02", "2026-12-02", 1), "single");
  assert.equal(inferPeriodKind("2026-11-25", "2026-12-02", 3), "weekly");
  assert.equal(inferPeriodKind("2026-12-01", "2026-12-15", 4), "fortnightly");
  assert.equal(inferPeriodKind("2026-12-01", "2026-12-31", 9), "monthly");
});

test("el PDF dice el tipo elegido y respeta las facturas antiguas sin tipo", () => {
  assert.equal(invoiceTypeLabel({ periodKind: "single" }), "Tipo: Factura única");
  assert.equal(invoiceTypeLabel({ periodKind: "weekly" }), "Tipo: Factura semanal");
  assert.equal(invoiceTypeLabel({ periodKind: "fortnightly" }), "Tipo: Factura quincenal");
  assert.equal(invoiceTypeLabel({ periodKind: "monthly" }), "Tipo: Factura mensual");
  // Antes del selector: con periodo = quincenal, sin periodo = puntual.
  assert.equal(invoiceTypeLabel({ periodKind: null, operationStartDate: "2026-07-01", operationEndDate: "2026-07-15" }), "Tipo: Factura quincenal");
  assert.equal(invoiceTypeLabel({ periodKind: null }), "Tipo: Factura puntual");
});

test("el periodo no se repite en una factura única de un solo día", () => {
  assert.equal(showPeriod({ periodKind: "single", operationStartDate: "2026-12-02", operationEndDate: "2026-12-02" }), false);
  assert.equal(showPeriod({ periodKind: "weekly", operationStartDate: "2026-11-30", operationEndDate: "2026-12-06" }), true);
  assert.equal(showPeriod({ periodKind: null, operationStartDate: "2026-07-01", operationEndDate: "2026-07-15" }), true);
  assert.equal(showPeriod({ periodKind: "weekly" }), false);
});
