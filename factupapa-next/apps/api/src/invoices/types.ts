import type { ProductUnit } from "../products/types.js";
/** Tipo de factura según su periodo: única, semanal, quincenal o mensual. */
export type InvoicePeriodKind = "single" | "weekly" | "fortnightly" | "monthly";
export type InvoiceState = "draft" | "issued" | "cancelled";
export interface InvoiceLine {
  id: string;
  productId: string | null;
  description: string;
  documentName?: string | null;
  quantity: string;
  unit: ProductUnit;
  unitPrice: string;
  taxRate: string;
  lineSubtotal: string;
  lineTax: string;
  lineTotal: string;
  position: number;
  deliveryDate: string | null;
  packageKind: "bag" | "box" | "sack" | "tray" | "custom" | null;
  packageLabel: string | null;
  packageQuantity: string | null;
  unitsPerPackage: string | null;
}
export interface Invoice {
  id: string;
  /** Quién creó la factura. Solo se muestra en la app, nunca en el PDF. */
  createdByName?: string | null;
  contactId: string;
  number: number | null;
  series: string;
  issueDate: string;
  dueDate: string | null;
  /** null en facturas antiguas: se deduce de las fechas de periodo (antes todo periodo era «quincenal»). */
  periodKind?: InvoicePeriodKind | null;
  operationStartDate?: string | null;
  operationEndDate?: string | null;
  deliveryDates?: string[];
  paymentTerms?: string | null;
  generalInformation?: string | null;
  status: InvoiceState;
  notes: string | null;
  subtotal: string;
  taxTotal: string;
  total: string;
  sourceType: "manual" | "delivery_notes";
  contactLegalName: string;
  contactTaxId: string | null;
  contactEmail?: string | null;
  contactAddress: Record<string, string>;
  issuerLegalName: string;
  issuerTaxId: string | null;
  issuerAddress: Record<string, string>;
  issuedAt: Date | null;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  lines: InvoiceLine[];
  deliveryNoteIds: string[];
  paidTotal: string;
  balanceDue: string;
  paymentStatus: "unpaid" | "partial" | "paid" | "overdue";
}
export interface InvoiceCreate {
  contactId: string;
  series: string;
  number?: number | null;
  issueDate: string;
  dueDate?: string | null | undefined;
  notes?: string | null | undefined;
  periodKind?: InvoicePeriodKind | null;
  operationStartDate?: string | null;
  operationEndDate?: string | null;
  deliveryDates?: string[];
  paymentTerms?: string | null;
  generalInformation?: string | null;
  applyContactDefaults?: boolean;
}
export type InvoicePatch = Partial<Omit<InvoiceCreate, "applyContactDefaults">>;
export interface InvoiceLineInput {
  productId?: string | null;
  description?: string;
  quantity: string;
  unit?: ProductUnit;
  unitPrice?: string;
  taxRate?: string;
  position?: number;
  packageQuantity?: string;
  deliveryDate?: string | null;
}
