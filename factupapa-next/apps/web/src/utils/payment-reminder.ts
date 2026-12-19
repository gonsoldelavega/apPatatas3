import { formatDocumentNumber, formatMoney } from "./format";

const toDisplayDate = (iso: string) => iso.split("-").reverse().join("/");

export interface ReminderInput {
  /** Nombre de la persona a quien se escribe (si se conoce). */
  recipientName?: string | null;
  series: string;
  number: number | null;
  total: string;
  balanceDue: string;
  /** Vencimiento en formato AAAA-MM-DD. */
  dueDate: string | null;
  /** Hoy en formato AAAA-MM-DD (se inyecta para poder probarlo). */
  today: string;
}

/** Texto del recordatorio de cobro que se abre en WhatsApp. */
export function paymentReminderMessage(input: ReminderInput): string {
  const greeting = input.recipientName ? `Hola ${input.recipientName.split(/\s+/)[0]}` : "Hola";
  const invoice = formatDocumentNumber(input.series, input.number);
  const partial = Number(input.balanceDue) > 0 && Number(input.balanceDue) < Number(input.total) - 0.005;
  const pending = formatMoney(input.balanceDue);
  const amount = partial ? `quedan ${pending} pendientes de ${formatMoney(input.total)}` : `son ${pending}`;
  let when = "";
  if (input.dueDate) {
    when = input.dueDate < input.today ? ` y venció el ${toDisplayDate(input.dueDate)}` : ` y vence el ${toDisplayDate(input.dueDate)}`;
  }
  return `${greeting}, soy de Origen Patatas. Te recuerdo la factura ${invoice} (${amount})${when}. ¿Puedes confirmarme cuándo la pagas? Gracias.`;
}

export interface ClientReminderInput {
  recipientName?: string | null;
  invoices: Array<{ series: string; number: number | null; balanceDue: string; dueDate: string | null }>;
  /** Hoy en formato AAAA-MM-DD (se inyecta para poder probarlo). */
  today: string;
}

/** Un solo recordatorio por cliente con todas sus facturas pendientes (más cómodo que uno por factura). */
export function clientReminderMessage(input: ClientReminderInput): string {
  const greeting = input.recipientName ? `Hola ${input.recipientName.split(/\s+/)[0]}` : "Hola";
  const lines = input.invoices.map((invoice) => {
    const when = invoice.dueDate
      ? invoice.dueDate < input.today
        ? ` (venció el ${toDisplayDate(invoice.dueDate)})`
        : ` (vence el ${toDisplayDate(invoice.dueDate)})`
      : "";
    return `- ${formatDocumentNumber(invoice.series, invoice.number)}: ${formatMoney(invoice.balanceDue)}${when}`;
  });
  const total = input.invoices.reduce((sum, invoice) => sum + Number(invoice.balanceDue), 0);
  if (input.invoices.length === 1) return paymentReminderMessage({
    recipientName: input.recipientName,
    series: input.invoices[0]!.series,
    number: input.invoices[0]!.number,
    total: input.invoices[0]!.balanceDue,
    balanceDue: input.invoices[0]!.balanceDue,
    dueDate: input.invoices[0]!.dueDate,
    today: input.today,
  });
  return `${greeting}, soy de Origen Patatas. Te recuerdo que tienes pendientes de pago estas facturas:\n${lines.join("\n")}\nTotal pendiente: ${formatMoney(total.toFixed(2))}.\n¿Puedes confirmarme cuándo las pagas? Gracias.`;
}
