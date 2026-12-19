import { useQuery } from "@tanstack/react-query";
import { MessageCircle, PartyPopper } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { invoicesApi } from "../api/services";
import { chooseReminderTarget } from "../invoices/reminder-target";
import { showNotice } from "../ui/dialogs";
import { groupOverdueByClient, type OverdueClient } from "../utils/collections";
import { formatDocumentNumber, formatMoney, todayLocal } from "../utils/format";
import { clientReminderMessage } from "../utils/payment-reminder";
import { whatsappUrl } from "../utils/phone";

const toDisplayDate = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "—");

function ClaimButton({ client }: { client: OverdueClient }) {
  const [busy, setBusy] = useState(false);
  const claim = async () => {
    setBusy(true);
    try {
      const target = await chooseReminderTarget(client.contactId);
      if (!target) return;
      const text = clientReminderMessage({
        recipientName: target.name,
        invoices: client.invoices.map((invoice) => ({
          series: invoice.series,
          number: invoice.number,
          balanceDue: invoice.balanceDue ?? invoice.total,
          dueDate: invoice.dueDate,
        })),
        today: todayLocal(),
      });
      window.open(`${whatsappUrl(target.phone)}?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
    } catch {
      await showNotice("No se pudo preparar el recordatorio. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" className="compact-action" disabled={busy} onClick={() => void claim()}>
      <MessageCircle aria-hidden="true" /> Reclamar por WhatsApp
    </button>
  );
}

/** Quién me debe y desde cuándo: facturas vencidas agrupadas por cliente, con un recordatorio por cliente. */
export function CollectionsPage() {
  const overdue = useQuery({
    queryKey: ["invoices", "overdue-by-client"],
    queryFn: () => invoicesApi.list({ pageSize: 100, status: "issued", paymentStatus: "overdue" }),
  });
  const clients = groupOverdueByClient(overdue.data?.items ?? [], todayLocal());
  const grand = clients.reduce((sum, client) => sum + client.total, 0);
  const truncated = (overdue.data?.total ?? 0) > (overdue.data?.items.length ?? 0);

  return (
    <div className="page workspace-page collections-page">
      <header className="page-heading">
        <div>
          <h1>Cobros</h1>
          <p className="form-hint">Facturas vencidas por cliente. El recordatorio se abre en WhatsApp y lo envías tú.</p>
        </div>
      </header>

      {overdue.isLoading ? (
        <p role="status">Cargando…</p>
      ) : overdue.isError ? (
        <p className="form-error" role="alert">No se pudieron cargar los cobros. Inténtalo de nuevo.</p>
      ) : clients.length === 0 ? (
        <div className="empty-state" role="status">
          <PartyPopper aria-hidden="true" />
          <p>No hay facturas vencidas. Todo al día.</p>
        </div>
      ) : (
        <>
          <section className="collections-total" aria-live="polite">
            <span>Vencido en total</span>
            <strong>{formatMoney(grand.toFixed(2))}</strong>
            <small>{clients.length} {clients.length === 1 ? "cliente" : "clientes"}</small>
          </section>
          {truncated && (
            <p className="form-hint">Se muestran las 100 facturas vencidas más antiguas; el total puede ser mayor.</p>
          )}
          <ul className="collections-list">
            {clients.map((client) => (
              <li key={client.contactId} className="collections-card">
                <div className="collections-card__head">
                  <div>
                    <Link to={`/contactos/${client.contactId}`}><strong>{client.name}</strong></Link>
                    <small>
                      {client.invoices.length} {client.invoices.length === 1 ? "factura" : "facturas"} · la más antigua vencida hace {client.daysLate} {client.daysLate === 1 ? "día" : "días"}
                    </small>
                  </div>
                  <b className="collections-card__amount">{formatMoney(client.total.toFixed(2))}</b>
                </div>
                <details>
                  <summary>Ver facturas</summary>
                  <ul>
                    {client.invoices.map((invoice) => (
                      <li key={invoice.id}>
                        <span>{formatDocumentNumber(invoice.series, invoice.number)} · venció el {toDisplayDate(invoice.dueDate)}</span>
                        <b>{formatMoney(invoice.balanceDue ?? invoice.total)}</b>
                      </li>
                    ))}
                  </ul>
                </details>
                <ClaimButton client={client} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
