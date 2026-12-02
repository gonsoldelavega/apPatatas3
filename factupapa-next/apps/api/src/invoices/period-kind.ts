import type { InvoicePeriodKind } from "./types.js";

const DAY_MS = 86_400_000;
const days = (start: string, end: string) => Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY_MS);

/** Tipo de factura más probable según los albaranes que agrupa: uno solo = única; hasta 7 días = semanal; hasta 16 = quincenal; más = mensual. */
export function inferPeriodKind(start: string, end: string, documentCount: number): InvoicePeriodKind {
  if (documentCount <= 1) return "single";
  const span = days(start, end);
  if (span <= 7) return "weekly";
  if (span <= 16) return "fortnightly";
  return "monthly";
}

const LABELS: Record<InvoicePeriodKind, string> = {
  single: "Tipo: Factura única",
  weekly: "Tipo: Factura semanal",
  fortnightly: "Tipo: Factura quincenal",
  monthly: "Tipo: Factura mensual",
};

/**
 * Texto «Tipo: …» del PDF. Las facturas anteriores al selector no tienen tipo guardado:
 * con fechas de periodo se mostraban como quincenales y sin ellas como puntuales; se respeta.
 */
export function invoiceTypeLabel(invoice: { periodKind?: InvoicePeriodKind | null; operationStartDate?: string | null; operationEndDate?: string | null }): string {
  if (invoice.periodKind) return LABELS[invoice.periodKind];
  return invoice.operationStartDate && invoice.operationEndDate ? LABELS.fortnightly : "Tipo: Factura puntual";
}

/** El periodo se muestra salvo en una factura única de un solo día (ahí basta con la fecha de entrega). */
export function showPeriod(invoice: { periodKind?: InvoicePeriodKind | null; operationStartDate?: string | null; operationEndDate?: string | null }): boolean {
  if (!invoice.operationStartDate) return false;
  if (invoice.periodKind === "single" && (!invoice.operationEndDate || invoice.operationEndDate === invoice.operationStartDate)) return false;
  return true;
}
