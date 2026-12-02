import { describe, expect, it } from "vitest";
import { invoiceEmailDraft, mailtoLink } from "../src/invoices/email-draft";

const invoice = { series: "FAC_2026", number: 169, contactLegalName: "LH Hostelería SL", contactEmail: " bar@example.com ", issuerLegalName: "Origen Patatas" };

describe("borrador del correo de una factura", () => {
  it("lleva destinatario, asunto, texto y nombre del PDF", () => {
    const draft = invoiceEmailDraft(invoice);
    expect(draft.to).toBe("bar@example.com");
    expect(draft.subject).toBe("Factura FAC-169/2026 · Origen Patatas");
    expect(draft.body).toContain("Hola LH Hostelería SL");
    expect(draft.body).toContain("la factura FAC-169/2026");
    expect(draft.filename).toBe("Factura_FAC-169_2026.pdf");
  });
  it("si el cliente no tiene correo deja el destinatario vacío", () => {
    expect(invoiceEmailDraft({ ...invoice, contactEmail: null }).to).toBe("");
  });
  it("el enlace mailto codifica los textos", () => {
    const link = mailtoLink(invoiceEmailDraft(invoice));
    expect(link.startsWith("mailto:bar%40example.com?subject=")).toBe(true);
    expect(link).toContain("&body=Hola%20LH%20Hosteler%C3%ADa%20SL");
  });
});
