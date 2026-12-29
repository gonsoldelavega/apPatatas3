import assert from "node:assert/strict";
import { test } from "node:test";
import { effectiveTaxRate, periodColumns, planRowWrite } from "../src/integrations/sheet-rows.js";

const header = ["Fecha", "Registro", "Tipo", "Doc", "Número"];

test("una fila nueva va justo después de la última, nunca en la cabecera ni con append", () => {
  assert.equal(planRowWrite([], { idColumn: 21, id: "a" }), 2, "hoja vacía: la fila 2");
  assert.equal(planRowWrite([header], { idColumn: 21, id: "a" }), 2);
  assert.equal(planRowWrite([header, ["x"], ["y"]], { idColumn: 21, id: "a" }), 4);
});

test("reconoce la fila de la factura por su id y no toca la cabecera aunque coincida", () => {
  const rows: unknown[][] = [header, ["a"], ["b"]];
  rows[2]![21] = "id-b";
  assert.equal(planRowWrite(rows, { idColumn: 21, id: "id-b" }), 3);
  const weird: unknown[][] = [];
  weird[0] = [];
  weird[0]![21] = "id-z"; // la fila 1 no se reutiliza jamás
  assert.equal(planRowWrite(weird, { idColumn: 21, id: "id-z" }), 2);
});

test("una fila antigua sin id se reutiliza por número de factura, y una con id de otra factura no", () => {
  const rows: unknown[][] = [header, ["2026-09-01", "", "Venta", "Factura", "FAC-10/2026"], ["2026-09-02", "", "Venta", "Factura", "FAC-11/2026"]];
  rows[2]![21] = "otro-id";
  assert.equal(planRowWrite(rows, { idColumn: 21, id: "n1", numberColumn: 4, number: "FAC-10/2026" }), 2);
  assert.equal(planRowWrite(rows, { idColumn: 21, id: "n2", numberColumn: 4, number: "FAC-11/2026" }), 4, "es de otra factura: fila nueva");
});

test("IVA efectivo en fracción", () => {
  assert.equal(effectiveTaxRate("120", "4.8"), 0.04);
  assert.equal(effectiveTaxRate("0", "0"), 0);
  assert.equal(effectiveTaxRate("105", "4.2"), 0.04);
});

test("mes, trimestre y año salen de la fecha de la factura", () => {
  assert.deepEqual(periodColumns("2026-12-09"), ["12_DICIEMBRE", "T4", "2026"]);
  assert.deepEqual(periodColumns("2027-01-02"), ["01_ENERO", "T1", "2027"]);
  assert.deepEqual(periodColumns(null), ["", "", ""]);
});
