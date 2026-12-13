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

export interface PortalDocumentList {
  deliveryNotes: Array<{ id: string; label: string; date: string; total: string }>;
  invoices: Array<{ id: string; label: string; date: string; total: string; paid: boolean }>;
}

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
      const notes = await client.query<{ id: string; label: string; date: string; total: string }>(
        `select id, series || '-' || number label, issue_date::text date, total::text total
           from delivery_notes where contact_id = $1 and status in ('issued', 'invoiced') order by issue_date desc, number desc limit 100`,
        [identity.contactId],
      );
      const invoices = await client.query<{ id: string; label: string; date: string; total: string; paid: boolean }>(
        `select id, series || '-' || number label, issue_date::text date, total::text total, paid_total >= total paid
           from invoices where contact_id = $1 and direction = 'sale' and status = 'issued' order by issue_date desc, number desc limit 100`,
        [identity.contactId],
      );
      return { deliveryNotes: notes.rows, invoices: invoices.rows };
    });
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
