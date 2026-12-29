import { describe, expect, it } from "vitest";
import { paidInvoiceMessage } from "../src/invoices/paid-email";

describe("paidInvoiceMessage", () => {
  it("sin envío automático solo confirma el cobro", () => {
    expect(paidInvoiceMessage(undefined)).toBe("Factura marcada como pagada.");
    expect(paidInvoiceMessage({})).toBe("Factura marcada como pagada.");
  });
  it("avisa del envío correcto con el correo", () => {
    expect(paidInvoiceMessage({ autoEmail: { status: "sent", email: "a@b.es" } })).toContain("enviada a a@b.es");
  });
  it("avisa claramente cuando el correo falla", () => {
    const text = paidInvoiceMessage({ autoEmail: { status: "failed", reason: "gmail_not_connected" } });
    expect(text).toContain("NO se envió");
    expect(text).toContain("Gmail no está conectado");
  });
  it("explica por qué no se envió", () => {
    expect(paidInvoiceMessage({ autoEmail: { status: "skipped", reason: "sin_correo" } })).toContain("no tiene email");
    expect(paidInvoiceMessage({ autoEmail: { status: "skipped", reason: "ya_enviada" } })).toContain("Ya se le había enviado");
  });
});
