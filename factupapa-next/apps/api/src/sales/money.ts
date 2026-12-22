import { HttpError } from "../http/errors.js";

const SCALE = 10_000n;

export function decimalToScaled(value: string): bigint {
  if (!/^\d{1,12}(?:\.\d{1,4})?$/.test(value))
    throw new HttpError("invalid_request", 400);
  const [integer, fraction = ""] = value.split(".");
  return BigInt(integer!) * SCALE + BigInt(fraction.padEnd(4, "0"));
}

export function scaledToDecimal(value: bigint): string {
  const integer = value / SCALE;
  const fraction = (value % SCALE).toString().padStart(4, "0");
  return `${integer}.${fraction}`;
}

function roundedDivide(value: bigint, divisor: bigint): bigint {
  return (value + divisor / 2n) / divisor;
}

/** Producto exacto de dos cantidades con hasta 4 decimales (7 × 2,2 = 15,4; en coma flotante daba 15,400000000000002). */
export function multiplyDecimals(a: string, b: string): string {
  return scaledToDecimal(roundedDivide(decimalToScaled(a) * decimalToScaled(b), SCALE));
}

export interface TaxBreakdownRow {
  rate: string;
  base: string;
  tax: string;
}

/**
 * Base e impuestos en céntimos exactos, por tipo de IVA, para enseñarlos en un documento. Los importes se guardan con
 * 4 decimales: redondeando cada uno por su lado, base + IVA podía diferir un céntimo del total (3,63 + 0,15 ≠ 3,77).
 * El total a pagar NO cambia: se redondea como siempre y la diferencia se ajusta en la cuota.
 */
export function documentTotals(
  lines: Array<{ taxRate: string; lineSubtotal: string; lineTotal: string }>,
  total: string,
): { base: string; tax: string; total: string; rows: TaxBreakdownRow[] } {
  const CENT = SCALE / 100n;
  const cents = (value: bigint) => roundedDivide(value, CENT);
  const text = (value: bigint) => {
    const absolute = value < 0n ? -value : value;
    return `${value < 0n ? "-" : ""}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, "0")}`;
  };
  const groups = new Map<bigint, { base: bigint; total: bigint }>();
  for (const line of lines) {
    const rate = decimalToScaled(line.taxRate);
    const group = groups.get(rate) ?? { base: 0n, total: 0n };
    group.base += decimalToScaled(line.lineSubtotal);
    group.total += decimalToScaled(line.lineTotal);
    groups.set(rate, group);
  }
  const totalCents = cents(decimalToScaled(total));
  const rows = [...groups]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([rate, group]) => {
      const base = cents(group.base);
      return { rate, base, tax: rate === 0n ? 0n : cents(group.total) - base };
    });
  // Resto de céntimos (varios tipos de IVA, o todo exento): al grupo de mayor importe.
  const rest = totalCents - rows.reduce((sum, row) => sum + row.base + row.tax, 0n);
  if (rest !== 0n && rows.length) {
    const largest = rows.reduce((a, b) => (b.base > a.base ? b : a));
    if (largest.rate === 0n) largest.base += rest;
    else largest.tax += rest;
  }
  const base = rows.reduce((sum, row) => sum + row.base, 0n);
  return {
    base: text(base),
    tax: text(totalCents - base),
    total: text(totalCents),
    rows: rows.map((row) => ({ rate: scaledToDecimal(row.rate), base: text(row.base), tax: text(row.tax) })),
  };
}

export function lineAmounts(
  quantity: string,
  unitPrice: string,
  taxRate: string,
) {
  const subtotal = roundedDivide(
    decimalToScaled(quantity) * decimalToScaled(unitPrice),
    SCALE,
  );
  const rate = decimalToScaled(taxRate);
  const tax = roundedDivide(subtotal * rate, 100n * SCALE);
  return {
    subtotal: scaledToDecimal(subtotal),
    tax: scaledToDecimal(tax),
    total: scaledToDecimal(subtotal + tax),
  };
}

export function sumAmounts(
  lines: Array<{ lineSubtotal: string; lineTax: string; lineTotal: string }>,
) {
  const sum = (key: "lineSubtotal" | "lineTax" | "lineTotal") =>
    scaledToDecimal(
      lines.reduce((total, line) => total + decimalToScaled(line[key]), 0n),
    );
  return {
    subtotal: sum("lineSubtotal"),
    taxTotal: sum("lineTax"),
    total: sum("lineTotal"),
  };
}
