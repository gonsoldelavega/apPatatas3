import { packagesToQuantity } from "../src/utils/packaging";
import { describe, expect, it } from "vitest";
import {
  amountInput,
  annualInvoiceSeries,
  decimalInput,
  displayTotals,
  formatDocumentNumber,
  formatMoney,
  formatQuantity,
  formatTaxRate,
  formatUnitPrice,
  parseDecimalInput,
} from "../src/utils/format";
import { csvBody, safeCsvCell } from "../src/utils/csv";

describe("formato comercial español", () => {
  it("oculta precisión técnica sin perder el valor recibido", () => {
    expect(formatQuantity("10.0000")).toBe("10");
    expect(formatQuantity("10.2500")).toBe("10,25");
    expect(formatUnitPrice("1.6000")).toBe("1,60 €");
    expect(formatUnitPrice("1.6250")).toBe("1,625 €");
    expect(formatMoney("16.6400")).toBe("16,64 €");
    expect(formatTaxRate("4.000")).toBe("4 %");
  });

  it("representa la serie anual sin ceros de relleno", () => {
    expect(annualInvoiceSeries("fac", "2026-07-18")).toBe("FAC_2026");
    expect(formatDocumentNumber("FAC_2026", 100)).toBe("FAC-100/2026");
    expect(formatDocumentNumber("F", 1)).toBe("F-1");
  });
});

describe("CSV para gestoría", () => {
  it("escapa separadores y neutraliza fórmulas de Excel", () => {
    expect(safeCsvCell("Proveedor; Uno")).toBe('"Proveedor; Uno"');
    expect(safeCsvCell('="dato"')).toBe('"\'=\"\"dato\"\""');
    expect(csvBody([["Número", "Total"], ["FAC-1", "10,40"]])).toBe(
      "Número;Total\r\nFAC-1;10,40",
    );
  });
});

describe("campos editables de cantidades e importes", () => {
  it("no pone puntos de miles: 1000 € no se convierten en 1 €", () => {
    expect(amountInput("1000.0000")).toBe("1000");
    expect(amountInput("1131.3700")).toBe("1131,37");
    expect(decimalInput("1000.0000")).toBe("1000");
    expect(decimalInput("1.6250")).toBe("1,625");
  });
  it("redondea el pendiente a céntimos para que el cobro se acepte", () => {
    expect(amountInput("11.3125")).toBe("11,31");
  });
  it("entiende lo que escribe la persona con o sin miles", () => {
    expect(Number(parseDecimalInput("1.131,37"))).toBe(1131.37);
    expect(Number(parseDecimalInput("1131,37 €"))).toBe(1131.37);
    expect(Number(parseDecimalInput("1131.37"))).toBe(1131.37);
    expect(Number(parseDecimalInput("1.000"))).toBe(1000);
  });
  it("base + IVA suman siempre el total mostrado", () => {
    expect(displayTotals([{ taxRate: "4", lineSubtotal: "3.6250" }], "3.6250", "3.7700")).toEqual({ base: "3.63", tax: "0.14" });
    expect(displayTotals([], "0", "0")).toEqual({ base: "0.00", tax: "0.00" });
  });
  it("7 envases de 2,2 kg son 15,4 kg exactos", () => {
    expect(packagesToQuantity("7", "2.2")).toBe("15.4");
  });
});
