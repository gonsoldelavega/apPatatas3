import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFParse } from "pdf-parse";
import { createInvoicePdf } from "../src/invoices/pdf.js";
import type { Invoice } from "../src/invoices/types.js";
import { documentTotals, lineAmounts, multiplyDecimals, sumAmounts } from "../src/sales/money.js";
import { todayIso } from "../src/workspace/common.js";

const line = (quantity: string, price: string, taxRate: string) => {
  const a = lineAmounts(quantity, price, taxRate);
  return { taxRate, lineSubtotal: a.subtotal, lineTax: a.tax, lineTotal: a.total };
};
const cents = (value: string) => Math.round(Number(value) * 100);

test("base + IVA suman el total al céntimo y el total a pagar no cambia", () => {
  for (let bags = 1; bags <= 80; bags += 1)
    for (const price of ["1.45", "1.50", "1.55", "1.60", "1.455"])
      for (const second of [null, "10", "21", "0"]) {
        const lines = [line(String(bags * 2.5), price, "4"), ...(second ? [line("1.3", "2.35", second)] : [])];
        const stored = sumAmounts(lines).total;
        const shown = documentTotals(lines, stored);
        assert.equal(cents(shown.base) + cents(shown.tax), cents(shown.total));
        assert.equal(shown.rows.reduce((sum, row) => sum + cents(row.base) + cents(row.tax), 0), cents(shown.total));
        assert.ok(Math.abs(Number(shown.total) - Number(stored)) <= 0.005 + 1e-9);
      }
});

test("exento de IVA: la cuota es 0 y la base es el total", () => {
  const lines = [line("2.5", "1.45", "0"), line("2.5", "1.45", "0")];
  assert.deepEqual(documentTotals(lines, sumAmounts(lines).total).tax, "0.00");
});

test("multiplica envases sin restos de coma flotante", () => {
  assert.equal(multiplyDecimals("7", "2.2"), "15.4000");
  assert.equal(multiplyDecimals("3", "2.5"), "7.5000");
});

test("hoy es la fecha de España también de madrugada", () => {
  assert.equal(todayIso(new Date("2026-07-01T22:30:00Z")), "2026-07-02");
  assert.equal(todayIso(new Date("2026-12-31T23:30:00Z")), "2027-01-01");
});

const invoice = (count: number, extra: Partial<Invoice> = {}): Invoice => {
  const lines = Array.from({ length: count }, (_, index) => ({
    ...line("2.5", "1.45", "4"), id: String(index), productId: null, description: `Producto ${index + 1}`, quantity: "2.5", unit: "kg" as const,
    unitPrice: "1.455", position: index + 1, deliveryDate: "2026-12-01", packageKind: null, packageLabel: null, packageQuantity: null, unitsPerPackage: null,
  }));
  return {
    series: "FAC_2026", number: 150, issueDate: "2026-12-22", status: "issued", paymentStatus: "unpaid", contactLegalName: "Bar Ficticio",
    contactTaxId: "TEST", contactAddress: { street: "Calle Ficticia 1" }, generalInformation: "Información de prueba", paymentTerms: "Condiciones de prueba",
    ...sumAmounts(lines), lines, ...extra,
  } as unknown as Invoice;
};
const read = async (value: Invoice) => {
  const parser = new PDFParse({ data: new Uint8Array(await createInvoicePdf(value, { name: "Emisor", taxId: "TEST", address: {} })) });
  try { return await parser.getText(); } finally { await parser.destroy(); }
};

test("la factura no genera hojas de más y lleva total, cabecera y pie numerado sea cual sea su longitud", async () => {
  for (let count = 1; count <= 48; count += 1) {
    const result = await read(invoice(count));
    const expected = count <= 10 ? 1 : count <= 34 ? 2 : 3;
    assert.ok(result.total <= expected, `${count} líneas → ${result.total} hojas`);
    assert.equal(result.text.match(/TOTAL\s+[\d,]+ EUR/g)?.length, 1, `${count} líneas: un único total`);
    if (result.total > 1) {
      for (const page of result.pages) assert.match(page.text, new RegExp(`Página ${page.num} de ${result.total}`));
      assert.match(result.pages[1]!.text, /FAC-150\/2026/);
    }
  }
});

test("la factura de una bolsa imprime 3,63 + 0,14 = 3,77 y el precio completo", async () => {
  const { text } = await read(invoice(1));
  assert.match(text, /3,63 EUR/); assert.match(text, /0,14 EUR/); assert.match(text, /3,77 EUR/); assert.match(text, /1,455 EUR/);
});

test("con varios tipos de IVA se desglosa base y cuota de cada uno", async () => {
  const value = invoice(1);
  value.lines.push({ ...value.lines[0]!, ...line("1", "10", "21"), id: "b", position: 2 });
  Object.assign(value, sumAmounts(value.lines));
  const { text } = await read(value);
  assert.match(text, /Base al 4 %/); assert.match(text, /IVA 21 %/); assert.match(text, /2,10 EUR/);
});
