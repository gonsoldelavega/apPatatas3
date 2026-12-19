import type { Invoice } from "../api/types";

export interface OverdueClient {
  contactId: string;
  name: string;
  /** Importe vencido pendiente (suma de lo que falta por cobrar de cada factura). */
  total: number;
  oldestDueDate: string;
  daysLate: number;
  invoices: Invoice[];
}

const dayNumber = (iso: string) => {
  const [year, month, day] = iso.split("-").map(Number);
  return Date.UTC(year!, (month ?? 1) - 1, day ?? 1) / 86_400_000;
};

/** Agrupa las facturas vencidas por cliente; los que más deben, primero. */
export function groupOverdueByClient(invoices: Invoice[], today: string): OverdueClient[] {
  const groups = new Map<string, OverdueClient>();
  for (const invoice of invoices) {
    const balance = Number(invoice.balanceDue ?? invoice.total);
    if (!invoice.dueDate || !(balance > 0.005)) continue;
    const group = groups.get(invoice.contactId) ?? {
      contactId: invoice.contactId,
      name: invoice.contactLegalName,
      total: 0,
      oldestDueDate: invoice.dueDate,
      daysLate: 0,
      invoices: [],
    };
    group.total += balance;
    if (invoice.dueDate < group.oldestDueDate) group.oldestDueDate = invoice.dueDate;
    group.invoices.push(invoice);
    groups.set(invoice.contactId, group);
  }
  return [...groups.values()]
    .map((group) => ({
      ...group,
      total: Math.round(group.total * 100) / 100,
      daysLate: Math.max(0, dayNumber(today) - dayNumber(group.oldestDueDate)),
      invoices: [...group.invoices].sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? "")),
    }))
    .sort((a, b) => b.total - a.total);
}
