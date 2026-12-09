import assert from "node:assert/strict";
import test from "node:test";
import { documentLabel } from "../src/invoices/document-names.js";

test("abrevia cortes conocidos solo para el documento", () => {
  assert.equal(documentLabel("Agria panadera"), "Agria PN");
  assert.equal(documentLabel("Patata bastón"), "Patata BS");
  assert.equal(documentLabel("Patata brava"), "Patata BR");
  assert.equal(documentLabel("Patata entera"), "Patata entera");
});

test("el nombre de documento del producto manda", () => {
  assert.equal(documentLabel("Agria panadera", "Agria pn"), "Agria pn");
  assert.equal(documentLabel("Agria panadera", "  "), "Agria PN");
});
