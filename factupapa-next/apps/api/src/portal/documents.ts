import type { Pool } from "pg";
import type { SessionIdentity } from "../auth/repository.js";
import { createDeliveryNotePdf } from "../delivery-notes/pdf.js";
import type { DeliveryNoteService } from "../delivery-notes/service.js";
import { validateDeliveryPdfOptions } from "../delivery-notes/validation.js";
import { withTenantTransaction } from "../database/client.js";
import { HttpError } from "../http/errors.js";
import { assertPdfSize } from "../invoices/routes.js";
import { createInvoicePdf } from "../invoices/pdf.js";
import type { InvoiceService } from "../invoices/service.js";
import type { PortalIdentity } from "./service.js";
import { createStatementPdf } from "./statement-pdf.js";

export interface PortalDocumentList {
  /** Saldo de las facturas emitidas del cliente (con IVA). */
  balance: { pending: string; pendingCount: number; overdue: string; overdueCount: number; uninvoicedNotes: string };
  /** Meses (YYYY-MM) con algún documento, para descargar el extracto. */
  months: string[];
  deliveryNotes: Array<{ id: string; label: string; date: string; total: string; state: "uninvoiced" | "invoiced" | "paid" }>;
  invoices: Array<{ id: string; label: string; date: string; dueDate: string | null; total: string; pending: string; paid: boolean; overdue: boolean }>;
}

/** Importe cobrado de una factura: se suma de los cobros registrados (fuente de verdad), no del campo resumen. */
const PAID = "coalesce((select sum(p.amount) from payments p where p.invoice_id = i.id), 0)";

/** Albaranes y facturas del propio cliente (solo emitidos), descargables en PDF. Nunca los de otro contacto. */
export class PortalDocumentsService {
  constructor(private readonly pool: Pool, private readonly deliveryNotes: DeliveryNoteService, private readonly invoices: InvoiceService) {}

  private tenant(identity: PortalIdentity) {
    return { companyId: identity.companyId, userId: identity.accountId };
  }

  /** Identidad interna de solo lectura para reutilizar los generadores de PDF de la app. */
  private asSession(identity: PortalIdentity): SessionIdentity {
    return {
      userId: identity.accountId, companyId: identity.companyId, familyId: "portal", email: "portal@invalid", displayName: identity.contactName,
      companyName: "", role: "partner",
    };
  }

  async list(identity: PortalIdentity): Promise<PortalDocumentList> {
    return withTenantTransaction(this.pool, this.tenant(identity), async (client) => {
      const notes = await client.query<PortalDocumentList["deliveryNotes"][number]>(
        `select n.id, n.series || '-' || n.number label, n.issue_date::text date, n.total::text total,
                case when n.status = 'issued' and exists(select 1 from delivery_note_payments d where d.delivery_note_id = n.id) then 'paid'
                     when n.status = 'issued' then 'uninvoiced' else 'invoiced' end state
           from delivery_notes n where n.contact_id = $1 and n.status in ('issued', 'invoiced') order by n.issue_date desc, n.number desc limit 100`,
        [identity.contactId],
      );
      const invoices = await client.query<{ id: string; label: string; date: string; dueDate: string | null; total: string; pending: string; overdue: boolean }>(
        `select i.id, i.series || '-' || i.number label, i.issue_date::text date, i.due_date::text "dueDate", i.total::text total,
                greatest(i.total - ${PAID}, 0)::text pending,
                (i.due_date is not null and i.due_date < (now() at time zone 'Europe/Madrid')::date and i.total - ${PAID} > 0.005) overdue
           from invoices i where i.contact_id = $1 and i.direction = 'sale' and i.status = 'issued' order by i.issue_date desc, i.number desc limit 100`,
        [identity.contactId],
      );
      const open = invoices.rows.filter((row) => Number(row.pending) > 0.005);
      const overdue = open.filter((row) => row.overdue);
      const sum = (rows: Array<{ pending: string }>) => rows.reduce((total, row) => total + Math.round(Number(row.pending) * 100), 0) / 100;
      const uninvoiced = notes.rows.filter((row) => row.state === "uninvoiced").reduce((total, row) => total + Math.round(Number(row.total) * 100), 0) / 100;
      const months = [...new Set([...invoices.rows, ...notes.rows].map((row) => row.date.slice(0, 7)))].sort().reverse();
      return {
        balance: { pending: sum(open).toFixed(2), pendingCount: open.length, overdue: sum(overdue).toFixed(2), overdueCount: overdue.length, uninvoicedNotes: uninvoiced.toFixed(2) },
        months,
        deliveryNotes: notes.rows,
        invoices: invoices.rows.map((row) => ({ ...row, paid: Number(row.pending) <= 0.005 })),
      };
    });
  }

  /** Extracto del mes (YYYY-MM): sus facturas y albaranes y el saldo pendiente total. */
  async statementPdf(identity: PortalIdentity, month: string): Promise<{ buffer: Buffer; filename: string }> {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new HttpError("invalid_request", 400);
    const all = await this.list(identity);
    const issuer = await withTenantTransaction(this.pool, this.tenant(identity), async (client) => {
      const company = await client.query<{ name: string; taxId: string | null; address: Record<string, string>; email: string | null; website: string | null }>(
        `select name, tax_id "taxId", address, email, website from companies where id = $1`, [identity.companyId]);
      const customer = await client.query<{ name: string; taxId: string | null }>(`select legal_name name, tax_id "taxId" from contacts where id = $1`, [identity.contactId]);
      return { company: company.rows[0], customer: customer.rows[0] };
    });
    if (!issuer.company || !issuer.customer) throw new HttpError("not_found", 404);
    const buffer = await createStatementPdf({
      month,
      issuer: issuer.company,
      customer: issuer.customer,
      invoices: all.invoices.filter((row) => row.date.startsWith(month)).reverse(),
      notes: all.deliveryNotes.filter((row) => row.date.startsWith(month)).reverse().map((row) => ({ ...row, state: row.state === "paid" ? "Pagado" : row.state === "invoiced" ? "Facturado" : "Pendiente de facturar" })),
      balance: { pending: all.balance.pending, overdue: all.balance.overdue },
    });
    assertPdfSize(buffer);
    return { buffer, filename: `extracto-${month}.pdf` };
  }

  private async assertOwns(identity: PortalIdentity, table: "delivery_notes" | "invoices", id: string): Promise<void> {
    const found = await withTenantTransaction(this.pool, this.tenant(identity), (client) =>
      client.query(
        table === "delivery_notes"
          ? "select 1 from delivery_notes where id = $1 and contact_id = $2 and status in ('issued', 'invoiced')"
          : "select 1 from invoices where id = $1 and contact_id = $2 and direction = 'sale' and status = 'issued'",
        [id, identity.contactId],
      ));
    if (!found.rowCount) throw new HttpError("not_found", 404);
  }

  async deliveryNotePdf(identity: PortalIdentity, id: string): Promise<{ buffer: Buffer; filename: string }> {
    await this.assertOwns(identity, "delivery_notes", id);
    const data = await this.deliveryNotes.pdfData(this.asSession(identity), id);
    const buffer = await createDeliveryNotePdf(data, validateDeliveryPdfOptions(new URLSearchParams("prices=1")));
    assertPdfSize(buffer);
    return { buffer, filename: `albaran-${data.note.series}-${data.note.number}.pdf` };
  }

  async invoicePdf(identity: PortalIdentity, id: string): Promise<{ buffer: Buffer; filename: string }> {
    await this.assertOwns(identity, "invoices", id);
    const session = this.asSession(identity);
    const invoice = await this.invoices.get(session, id);
    const contact = await this.invoices.issuerContact(session);
    const buffer = await createInvoicePdf(
      invoice,
      { name: invoice.issuerLegalName, taxId: invoice.issuerTaxId, address: invoice.issuerAddress, email: contact.email, website: contact.website },
      { bags: false },
    );
    assertPdfSize(buffer);
    return { buffer, filename: `factura-${invoice.series}-${invoice.number}.pdf` };
  }
}
