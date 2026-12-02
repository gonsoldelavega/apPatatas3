export interface InvoiceSendResult {
  email: string;
  from?: string;
  fromFallback?: boolean;
  fromUnverified?: boolean;
  messageId?: string;
}

const HELP = "En Gmail: Ajustes > Cuentas > «Enviar como» > añadir esa dirección.";

/** Aviso tras enviar una factura por correo: a quién y desde qué dirección salió. */
export function invoiceSentMessage(result: InvoiceSendResult, companyEmail?: string | null): string {
  const base = `Factura enviada correctamente a ${result.email}`;
  if (!result.from) return `${base}.`;
  if (result.fromFallback)
    return `${base}, pero desde ${result.from}: ${companyEmail ?? "el correo de la empresa"} no está como dirección de envío en esa cuenta de Gmail. Las respuestas irán a ${companyEmail ?? "tu correo de empresa"}. ${HELP}`;
  if (result.fromUnverified)
    return `${base} desde ${result.from}. No se pudo comprobar que Gmail permita ese remitente; si el cliente lo ve de otra cuenta, ${HELP.charAt(0).toLowerCase()}${HELP.slice(1)}`;
  return `${base} desde ${result.from}.`;
}
