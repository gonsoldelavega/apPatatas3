import assert from "node:assert/strict";
import test from "node:test";
import { ledgerNumber } from "../src/sales/ledger-number.js";

test("el número en Cuentas es xx/año para series anuales", () => {
  assert.equal(ledgerNumber("ALB_2026", 12), "12/2026");
  assert.equal(ledgerNumber("FAC_2026", 169), "169/2026");
  assert.equal(ledgerNumber("ALB", 13), "ALB-13");
});
