import { describe, expect, it } from "vitest";
import { clientReminderMessage, paymentReminderMessage } from "../src/utils/payment-reminder";

const base = { series: "FAC_2026", number: 100, total: "145.00", balanceDue: "145.00", today: "2026-11-12" };

describe("recordatorio de cobro", () => {
  it("factura vencida: dice cuándo venció", () => {
    const text = paymentReminderMessage({ ...base, dueDate: "2026-11-05", recipientName: "Manolo García" });
    expect(text).toContain("Hola Manolo,");
    expect(text).toContain("FAC-100/2026");
    expect(text).toContain("venció el 05/11/2026");
    expect(text).toContain("145,00");
  });
  it("factura no vencida: dice cuándo vence", () => {
    expect(paymentReminderMessage({ ...base, dueDate: "2026-11-30" })).toContain("vence el 30/11/2026");
  });
  it("pago parcial: indica lo que queda", () => {
    const text = paymentReminderMessage({ ...base, balanceDue: "45.00", dueDate: null });
    expect(text).toContain("quedan");
    expect(text).toContain("45,00");
    expect(text.startsWith("Hola,")).toBe(true);
  });
});

describe("recordatorio por cliente", () => {
  const inv = (number: number, balanceDue: string, dueDate: string) => ({ series: "FAC_2026", number, balanceDue, dueDate });
  it("junta todas las facturas en un solo mensaje con el total", () => {
    const text = clientReminderMessage({
      recipientName: "Manolo García",
      invoices: [inv(100, "145.00", "2026-11-05"), inv(101, "55.50", "2026-11-20")],
      today: "2026-12-19",
    }).replace(/\u00a0/g, " ");
    expect(text).toContain("Hola Manolo,");
    expect(text).toContain("- FAC-100/2026: 145,00 € (venció el 05/11/2026)");
    expect(text).toContain("- FAC-101/2026: 55,50 € (venció el 20/11/2026)");
    expect(text).toContain("Total pendiente: 200,50 €");
  });
  it("con una sola factura usa el mensaje de siempre", () => {
    const text = clientReminderMessage({ invoices: [inv(100, "145.00", "2026-11-05")], today: "2026-12-19" });
    expect(text).toContain("Te recuerdo la factura FAC-100/2026");
    expect(text).not.toContain("Total pendiente");
  });
});
