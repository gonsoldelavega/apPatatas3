import { describe, expect, it } from "vitest";
import { invoiceSentMessage } from "../src/invoices/send-message";

describe("aviso de factura enviada", () => {
  it("dice desde qué correo salió", () => {
    expect(invoiceSentMessage({ email: "bar@x.es", from: "contacto@origenpatatas.com" })).toBe(
      "Factura enviada correctamente a bar@x.es desde contacto@origenpatatas.com.",
    );
  });
  it("avisa cuando Gmail no deja usar el correo de la empresa", () => {
    const text = invoiceSentMessage({ email: "bar@x.es", from: "cuenta@gmail.com", fromFallback: true }, "contacto@origenpatatas.com");
    expect(text).toContain("desde cuenta@gmail.com");
    expect(text).toContain("contacto@origenpatatas.com no está como dirección de envío");
    expect(text).toContain("Enviar como");
  });
  it("avisa cuando no se pudo comprobar", () => {
    expect(invoiceSentMessage({ email: "bar@x.es", from: "contacto@origenpatatas.com", fromUnverified: true })).toContain("No se pudo comprobar");
  });
  it("sin dato de remitente mantiene el aviso de siempre", () => {
    expect(invoiceSentMessage({ email: "bar@x.es" })).toBe("Factura enviada correctamente a bar@x.es.");
  });
});
