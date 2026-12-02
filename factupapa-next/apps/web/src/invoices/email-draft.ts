import { formatDocumentNumber } from "../utils/format";

export interface InvoiceEmailSource {
  series: string;
  number: number | null;
  contactLegalName?: string;
  contactEmail?: string | null;
  issuerLegalName?: string;
}

export interface InvoiceEmailDraft {
  to: string;
  subject: string;
  body: string;
  filename: string;
}

/** Borrador del correo de una factura: mismo texto que el envío directo desde la app. */
export function invoiceEmailDraft(invoice: InvoiceEmailSource): InvoiceEmailDraft {
  const documentNumber = invoice.number ? formatDocumentNumber(invoice.series, invoice.number) : "factura";
  return {
    to: invoice.contactEmail?.trim() ?? "",
    subject: invoice.issuerLegalName ? `Factura ${documentNumber} · ${invoice.issuerLegalName}` : `Factura ${documentNumber}`,
    body: `Hola${invoice.contactLegalName ? ` ${invoice.contactLegalName}` : ""},\n\nAdjuntamos la factura ${documentNumber} en PDF.\n\nUn saludo${invoice.issuerLegalName ? `,\n${invoice.issuerLegalName}` : "."}`,
    filename: `Factura_${documentNumber.replace(/[^a-z0-9_-]+/gi, "_")}.pdf`,
  };
}

/** Enlace mailto con destinatario, asunto y texto (no puede llevar el PDF adjunto). */
export function mailtoLink(draft: InvoiceEmailDraft): string {
  return `mailto:${encodeURIComponent(draft.to)}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`;
}
