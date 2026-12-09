import type { ProductUnit } from "../products/types.js";
export type DeliveryNoteStatus = "draft" | "issued" | "invoiced" | "cancelled";
export interface DeliveryLine {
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
}
/** Factura en la que se incluyó un albarán (si ya se facturó). */
export interface DeliveryNoteInvoiceRef {
  id: string;
  series: string;
  number: number | null;
  status: "draft" | "issued" | "cancelled";
}
export interface DeliveryNote {
  id: string;
  /** Solo en el detalle de un albarán facturado. */
  invoice?: DeliveryNoteInvoiceRef | null;
  /** Quién creó el albarán. Solo se muestra en la app, nunca en el PDF. */
  createdByName?: string | null;
  /** Cobrado en el acto (sin factura): cuándo y quién lo marcó. */
  paidAt?: Date | null;
  paidByName?: string | null;
  contactId: string;
  number: number | null;
  series: string;
  issueDate: string;
  status: DeliveryNoteStatus;
  notes: string | null;
  subtotal: string;
  taxTotal: string;
  total: string;
  createdAt: Date;
  updatedAt: Date;
  issuedAt: Date | null;
  cancelledAt: Date | null;
  lines: DeliveryLine[];
}
export interface DeliveryCreate {
  contactId: string;
  series: string;
  issueDate: string;
  notes?: string | null | undefined;
}
export interface DeliveryPatch {
  contactId?: string;
  series?: string;
  issueDate?: string;
  notes?: string | null | undefined;
}
export interface DeliveryLineInput {
  productId?: string | null;
  description?: string;
  quantity: string;
  unit?: ProductUnit;
  unitPrice?: string;
  taxRate?: string;
  position?: number;
}
export interface DeliveryPdfData {
  note: DeliveryNote;
  /** La factura que incluye este albarán está cobrada por completo: se imprime el sello PAGADO. */
  paid?: boolean;
  issuer: {
    name: string;
    taxId: string | null;
    address: Record<string, string>;
    email?: string | null;
    website?: string | null;
  };
  customer: {
    name: string;
    tradeName: string | null;
    taxId: string | null;
    address: Record<string, string>;
  };
}
