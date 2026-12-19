import { MessageCircle } from "lucide-react";
import { useState } from "react";
import { showNotice } from "../ui/dialogs";
import { chooseReminderTarget } from "./reminder-target";
import { paymentReminderMessage } from "../utils/payment-reminder";
import { whatsappUrl } from "../utils/phone";
import { todayLocal } from "../utils/format";
import type { Invoice } from "../api/types";

/** Abre WhatsApp con un recordatorio de cobro ya escrito para el teléfono del dueño, el encargado o el cliente. */
export function PaymentReminderButton({
  invoice,
  compact = false,
}: {
  invoice: Pick<Invoice, "contactId" | "series" | "number" | "total" | "balanceDue" | "dueDate">;
  compact?: boolean;
}) {
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    try {
      const target = await chooseReminderTarget(invoice.contactId);
      if (!target) return;
      const text = paymentReminderMessage({
        recipientName: target.name,
        series: invoice.series,
        number: invoice.number,
        total: invoice.total,
        balanceDue: invoice.balanceDue ?? invoice.total,
        dueDate: invoice.dueDate,
        today: todayLocal(),
      });
      window.open(`${whatsappUrl(target.phone)}?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
    } catch {
      await showNotice("No se pudo preparar el recordatorio. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  };

  return compact ? (
    <button type="button" aria-label="Recordar cobro por WhatsApp" title="Recordar cobro" disabled={busy} onClick={() => void send()}>
      <MessageCircle aria-hidden="true" />
    </button>
  ) : (
    <button type="button" className="compact-action" disabled={busy} onClick={() => void send()}>
      <MessageCircle aria-hidden="true" /> Recordar cobro
    </button>
  );
}
