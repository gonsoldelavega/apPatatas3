import type { PoolClient, QueryResultRow } from "pg";
import type {
  DeliveryLine,
  DeliveryNote,
  DeliveryNoteInvoiceRef,
  DeliveryCreate,
  DeliveryPatch,
} from "./types.js";
/** Un albarán está cobrado si tiene cobro propio o si una factura emitida que lo incluye ya está pagada (misma regla que el sello PAGADO del PDF). */
const NOTE_PAID_SQL = `(exists(select 1 from delivery_note_payments dnp where dnp.delivery_note_id=delivery_notes.id)
  or exists(select 1 from invoice_delivery_notes idn join invoices i on i.id=idn.invoice_id
     where idn.delivery_note_id=delivery_notes.id and i.status='issued' and i.total>0
       and coalesce((select sum(pay.amount) from payments pay where pay.invoice_id=i.id),0)+0.01>=i.total))`;

const noteProjection = `id, contact_id as "contactId", number, series, issue_date::text as "issueDate", status, notes, subtotal, tax_total as "taxTotal", total, created_at as "createdAt", updated_at as "updatedAt", issued_at as "issuedAt", cancelled_at as "cancelledAt", public.member_display_name(created_by_user_id) as "createdByName", (select dnp.paid_at from delivery_note_payments dnp where dnp.delivery_note_id=delivery_notes.id) as "paidAt", (select public.member_display_name(dnp.paid_by_user_id) from delivery_note_payments dnp where dnp.delivery_note_id=delivery_notes.id) as "paidByName"`;
const lineProjection = `id, product_id as "productId", description, (select p.document_name from products p where p.id = product_id) as "documentName", quantity, unit, unit_price as "unitPrice", tax_rate as "taxRate", line_subtotal as "lineSubtotal", line_tax as "lineTax", line_total as "lineTotal", position`;
export class DeliveryNoteRepository {
  async get(
    client: PoolClient,
    id: string,
    lock = false,
  ): Promise<DeliveryNote | null> {
    const note = await client.query<DeliveryNote & QueryResultRow>(
      `select ${noteProjection} from delivery_notes where id=$1${lock ? " for update" : ""}`,
      [id],
    );
    if (!note.rows[0]) return null;
    const lines = await client.query<DeliveryLine & QueryResultRow>(
      `select ${lineProjection} from delivery_note_lines where delivery_note_id=$1 order by position,id`,
      [id],
    );
    const invoice = await client.query<DeliveryNoteInvoiceRef & QueryResultRow>(
      `select i.id, i.series, i.number, i.status
         from invoice_delivery_notes idn join invoices i on i.id=idn.invoice_id
        where idn.delivery_note_id=$1 order by i.created_at desc limit 1`,
      [id],
    );
    return { ...note.rows[0], lines: lines.rows, invoice: invoice.rows[0] ?? null };
  }
  async create(
    client: PoolClient,
    companyId: string,
    userId: string,
    input: DeliveryCreate,
  ) {
    const r = await client.query<{ id: string } & QueryResultRow>(
      `insert into delivery_notes(company_id,contact_id,series,issue_date,notes,created_by_user_id) values($1,$2,$3,$4,$5,$6) returning id`,
      [
        companyId,
        input.contactId,
        input.series,
        input.issueDate,
        input.notes ?? null,
        userId,
      ],
    );
    return this.get(client, r.rows[0]!.id);
  }
  async update(client: PoolClient, id: string, input: DeliveryPatch) {
    const map = {
      contactId: "contact_id",
      series: "series",
      issueDate: "issue_date",
      notes: "notes",
    } as const;
    const entries = Object.entries(input) as [keyof DeliveryPatch, unknown][];
    if (!entries.length) return this.get(client, id);
    await client.query(
      `update delivery_notes set ${entries.map(([k], i) => `${map[k]}=$${i + 2}`).join(",")} where id=$1`,
      [id, ...entries.map(([, v]) => v)],
    );
    return this.get(client, id);
  }
  async delete(client: PoolClient, id: string) {
    await client.query(`delete from delivery_notes where id=$1`, [id]);
  }
  async hasInvoiceLink(client: PoolClient, id: string) {
    const r = await client.query(
      `select 1 from invoice_delivery_notes where delivery_note_id=$1 limit 1`,
      [id],
    );
    return (r.rowCount ?? 0) > 0;
  }
  async last(client: PoolClient, contactId: string) {
    const r = await client.query<{ id: string } & QueryResultRow>(
      `select id from delivery_notes where contact_id=$1 and status in ('issued','invoiced') order by issue_date desc, issued_at desc, id desc limit 1`,
      [contactId],
    );
    return r.rows[0] ? this.get(client, r.rows[0].id) : null;
  }
  async list(client: PoolClient, url: URL) {
    const values: unknown[] = [];
    const conditions: string[] = [];
    for (const [param, column] of [
      ["contactId", "contact_id"],
      ["status", "status"],
      ["series", "series"],
    ] as const) {
      const value = url.searchParams.get(param);
      if (value) {
        values.push(value);
        conditions.push(`${column}=$${values.length}`);
      }
    }
    const pending = url.searchParams.get("pendingInvoice");
    if (pending === "true") conditions.push("status='issued'");
    // Cobro: "false" = emitidos/facturados sin cobrar; "true" = cobrados.
    const paid = url.searchParams.get("paid");
    if (paid === "false") conditions.push(`status in ('issued','invoiced') and not ${NOTE_PAID_SQL}`);
    else if (paid === "true") conditions.push(`status in ('issued','invoiced') and ${NOTE_PAID_SQL}`);
    const search = url.searchParams.get("search");
    if (search) {
      values.push(`%${search}%`);
      conditions.push(
        `concat_ws(' ',series,number::text,notes) ilike $${values.length}`,
      );
    }
    const from = url.searchParams.get("from");
    if (from) {
      values.push(from);
      conditions.push(`issue_date >= $${values.length}`);
    }
    const to = url.searchParams.get("to");
    if (to) {
      values.push(to);
      conditions.push(`issue_date <= $${values.length}`);
    }
    const requestedPageSize = Number(url.searchParams.get("pageSize") ?? 25);
    const requestedPage = Number(url.searchParams.get("page") ?? 1);
    const pageSize = Number.isFinite(requestedPageSize)
      ? Math.min(Math.max(Math.trunc(requestedPageSize), 1), 100)
      : 25;
    const page = Number.isFinite(requestedPage)
      ? Math.max(Math.trunc(requestedPage), 1)
      : 1;
    values.push(pageSize, (page - 1) * pageSize);
    const where = conditions.length ? `where ${conditions.join(" and ")}` : "";
    const rows = await client.query<DeliveryNote & QueryResultRow>(
      `select ${noteProjection} from delivery_notes ${where} order by issue_date desc,id desc limit $${values.length - 1} offset $${values.length}`,
      values,
    );
    const count = await client.query<{ total: number } & QueryResultRow>(
      `select count(*)::int total from delivery_notes ${where}`,
      values.slice(0, -2),
    );
    return {
      items: rows.rows,
      total: count.rows[0]?.total ?? 0,
      page,
      pageSize,
    };
  }
}
