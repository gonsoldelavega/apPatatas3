import type { Payment } from "../api/types";

/** Texto que ve quien marca una factura como pagada, según lo que pasó con el envío automático al cliente. */
export function paidInvoiceMessage(payment: Pick<Payment, "autoEmail"> | undefined): string {
  const result = payment?.autoEmail;
  if (!result) return "Factura marcada como pagada.";
  if (result.status === "sent") return `Factura marcada como pagada y enviada a ${result.email ?? "su cliente"}.`;
  if (result.status === "failed") {
    const reason =
      result.reason === "gmail_not_connected"
        ? "Gmail no está conectado (Más → Gmail)."
        : result.reason === "gmail_reauthorization_required"
          ? "La autorización de Gmail ha caducado."
          : "Gmail no pudo enviarla.";
    return `Factura marcada como pagada, pero NO se envió el correo: ${reason} Puedes enviarla a mano desde la factura.`;
  }
  return result.reason === "ya_enviada"
    ? "Factura marcada como pagada. Ya se le había enviado antes."
    : "Factura marcada como pagada. No se envió correo: el cliente no tiene email guardado.";
}
