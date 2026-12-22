import type { Pool, PoolClient, QueryResultRow } from "pg";
import type { SessionIdentity } from "../auth/repository.js";
import { recordAudit } from "../database/audit.js";
import { withTenantTransaction } from "../database/client.js";
import { HttpError } from "../http/errors.js";
import { lineAmounts, sumAmounts } from "../sales/money.js";
import { ledgerNumber } from "../sales/ledger-number.js";
import { DeliveryNoteRepository } from "./repository.js";
import type {
  DeliveryCreate,
  DeliveryLineInput,
  DeliveryPatch,
  DeliveryPdfData,
} from "./types.js";
export class DeliveryNoteService {
  constructor(
    private pool: Pool,
    private repository = new DeliveryNoteRepository(),
  ) {}
  private async requireCustomer(client: PoolClient, id: string) {
    const r = await client.query(
      `select id from contacts where id=$1 and is_active and kind in ('customer','both')`,
      [id],
    );
    if (!r.rowCount) throw new HttpError("not_found", 404);
  }
  private async recalculate(client: PoolClient, id: string) {
    const r = await client.query<
      {
        lineSubtotal: string;
        lineTax: string;
        lineTotal: string;
      } & QueryResultRow
    >(
      `select line_subtotal "lineSubtotal",line_tax "lineTax",line_total "lineTotal" from delivery_note_lines where delivery_note_id=$1`,
      [id],
    );
    const totals = sumAmounts(r.rows);
    await client.query(
      `update delivery_notes set subtotal=$2,tax_total=$3,total=$4 where id=$1`,
      [id, totals.subtotal, totals.taxTotal, totals.total],
    );
  }
  async create(identity: SessionIdentity, input: DeliveryCreate) {
    return withTenantTransaction(this.pool, identity, async (client) => {
      await this.requireCustomer(client, input.contactId);
      const note = await this.repository.create(
        client,
        identity.companyId,
        identity.userId,
        input,
      );
      await recordAudit(client, {
        companyId: identity.companyId,
        actorUserId: identity.userId,
        entityType: "delivery_note",
        entityId: note!.id,
        action: "delivery_note.created",
        after: note,
      });
      return note;
    });
  }
  async get(identity: SessionIdentity, id: string) {
    return withTenantTransaction(this.pool, identity, async (client) => {
      const note = await this.repository.get(client, id);
      if (!note) throw new HttpError("not_found", 404);
      return note;
    });
  }
  async list(identity: SessionIdentity, url: URL) {
    return withTenantTransaction(this.pool, identity, (client) =>
      this.repository.list(client, url),
    );
  }
  async update(identity: SessionIdentity, id: string, input: DeliveryPatch) {
    return withTenantTransaction(this.pool, identity, async (client) => {
      const before = await this.repository.get(client, id, true);
      if (!before) throw new HttpError("not_found", 404);
      if (before.status !== "draft" && before.status !== "issued")
        throw new HttpError("conflict", 409);
      // Un albarán emitido conserva cliente y serie: solo se corrigen fecha y notas.
      if (
        before.status === "issued" &&
        (input.contactId !== undefined || input.series !== undefined)
      )
        throw new HttpError("conflict", 409);
      if (input.contactId) await this.requireCustomer(client, input.contactId);
      const after = await this.repository.update(client, id, input);
      await recordAudit(client, {
        companyId: identity.companyId,
        actorUserId: identity.userId,
        entityType: "delivery_note",
        entityId: id,
        action:
          before.status === "issued"
            ? "delivery_note.edited"
            : "delivery_note.updated",
        before,
        after,
      });
      return after;
    });
  }
  async addLine(
    identity: SessionIdentity,
    id: string,
    input: DeliveryLineInput,
  ) {
    return this.lineMutation(identity, id, undefined, input);
  }
  async updateLine(
    identity: SessionIdentity,
    id: string,
    lineId: string,
    input: DeliveryLineInput,
  ) {
    return this.lineMutation(identity, id, lineId, input);
  }
  private async lineMutation(
    identity: SessionIdentity,
    id: string,
    lineId: string | undefined,
    input: DeliveryLineInput,
  ) {
    return withTenantTransaction(this.pool, identity, async (client) => {
      const note = await this.repository.get(client, id, true);
      if (!note) throw new HttpError("not_found", 404);
      if (note.status !== "draft" && note.status !== "issued")
        throw new HttpError("conflict", 409);
      let description = input.description,
        unit = input.unit,
        price = input.unitPrice,
        rate = input.taxRate,
        productId = input.productId ?? null;
      if (productId) {
        const product = await this.productDefaults(client, productId, note.contactId);
        if (!product) throw new HttpError("not_found", 404);
        description ??= product.name;
        unit ??= product.unit as never;
        price ??= product.effectivePrice;
        rate ??= product.taxRate;
      }
      if (!description || !unit || price === undefined || rate === undefined)
        throw new HttpError("invalid_request", 400);
      const amounts = lineAmounts(input.quantity, price, rate);
      // Al corregir una línea se conserva su posición; las nuevas van al final.
      const current = lineId
        ? note.lines.find((existing) => existing.id === lineId)
        : undefined;
      if (lineId && !current) throw new HttpError("not_found", 404);
      const position =
        input.position ??
        current?.position ??
        note.lines.reduce((max, existing) => Math.max(max, existing.position), 0) +
          1;
      if (lineId) {
        const updated = await client.query(
          `update delivery_note_lines set product_id=$3,description=$4,quantity=$5,unit=$6,unit_price=$7,tax_rate=$8,line_subtotal=$9,line_tax=$10,line_total=$11,position=$12 where id=$1 and delivery_note_id=$2`,
          [
            lineId,
            id,
            productId,
            description,
            input.quantity,
            unit,
            price,
            rate,
            amounts.subtotal,
            amounts.tax,
            amounts.total,
            position,
          ],
        );
        if (!updated.rowCount) throw new HttpError("not_found", 404);
      } else
        await client.query(
          `insert into delivery_note_lines(company_id,delivery_note_id,product_id,description,quantity,unit,unit_price,tax_rate,line_subtotal,line_tax,line_total,position) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [
            identity.companyId,
            id,
            productId,
            description,
            input.quantity,
            unit,
            price,
            rate,
            amounts.subtotal,
            amounts.tax,
            amounts.total,
            position,
          ],
        );
      await this.recalculate(client, id);
      const after = await this.repository.get(client, id);
      await recordAudit(client, {
        companyId: identity.companyId,
        actorUserId: identity.userId,
        entityType: "delivery_note",
        entityId: id,
        action: lineId
          ? "delivery_note.line_updated"
          : "delivery_note.line_created",
        ...(note.status === "issued" ? { before: note } : {}),
        after,
      });
      return after;
    });
  }
  async deleteLine(identity: SessionIdentity, id: string, lineId: string) {
    await withTenantTransaction(this.pool, identity, async (client) => {
      const note = await this.repository.get(client, id, true);
      if (!note) throw new HttpError("not_found", 404);
      if (note.status !== "draft" && note.status !== "issued")
        throw new HttpError("conflict", 409);
      // Un albarán emitido no puede quedarse sin líneas: para eso se borra el albarán.
      if (note.status === "issued" && note.lines.length <= 1)
        throw new HttpError("delivery_note_requires_line", 409);
      const r = await client.query(
        `delete from delivery_note_lines where id=$1 and delivery_note_id=$2`,
        [lineId, id],
      );
      if (!r.rowCount) throw new HttpError("not_found", 404);
      await this.recalculate(client, id);
      await recordAudit(client, {
        companyId: identity.companyId,
        actorUserId: identity.userId,
        entityType: "delivery_note",
        entityId: id,
        action: "delivery_note.line_deleted",
        ...(note.status === "issued" ? { before: note } : {}),
      });
    });
  }
  private async productDefaults(
    client: PoolClient,
    productId: string,
    contactId: string,
  ) {
    const p = await client.query<
      {
        name: string;
        unit: string;
        salePrice: string;
        taxRate: string;
        effectivePrice: string;
      } & QueryResultRow
    >(
      `select p.name,p.unit,p.sale_price "salePrice",p.tax_rate "taxRate",case when cp.is_active and cp.valid_from<=current_date then cp.price else p.sale_price end "effectivePrice" from products p left join contact_product_prices cp on cp.company_id=p.company_id and cp.product_id=p.id and cp.contact_id=$2 where p.id=$1 and p.is_active`,
      [productId, contactId],
    );
    return p.rows[0] ?? null;
  }
  async delete(identity: SessionIdentity, id: string) {
    await withTenantTransaction(this.pool, identity, async (client) => {
      const before = await this.repository.get(client, id, true);
      if (!before) throw new HttpError("not_found", 404);
      // Un albarán facturado (o que alguna vez lo estuvo) no se borra:
      // hay que anular primero la factura.
      if (
        before.status === "invoiced" ||
        (await this.repository.hasInvoiceLink(client, id))
      )
        throw new HttpError("delivery_note_invoiced", 409);
      await recordAudit(client, {
        companyId: identity.companyId,
        actorUserId: identity.userId,
        entityType: "delivery_note",
        entityId: id,
        action: "delivery_note.deleted",
        before,
      });
      await this.retireLedgerIncome(client, identity, id);
      await this.repository.delete(client, id);
    });
  }
  async numberPreview(identity: SessionIdentity, series: string) {
    return withTenantTransaction(this.pool, identity, async (client) => {
      const r = await client.query<{ nextNumber: number } & QueryResultRow>(
        `select next_number "nextNumber" from document_sequences where company_id=$1 and document_type='delivery_note' and series=$2`,
        [identity.companyId, series],
      );
      return { series, number: r.rows[0] ? Number(r.rows[0].nextNumber) : 1 };
    });
  }
  /** Retira de Cuentas el ingreso que anotó este albarán (borrado lógico). */
  private async retireLedgerIncome(client: PoolClient, identity: SessionIdentity, id: string) {
    await client.query(
      `update shared_ledger_entries set deleted_at=now(),deleted_by_name=$2
       where source_delivery_note_id=$1 and deleted_at is null`,
      [id, (identity.displayName?.trim() || identity.email.split("@")[0] || "Usuario").slice(0, 120)],
    );
  }
  async createFromLast(identity: SessionIdentity, input: DeliveryCreate) {
    return withTenantTransaction(this.pool, identity, async (client) => {
      await this.requireCustomer(client, input.contactId);
      const last = await this.repository.last(client, input.contactId);
      if (!last) throw new HttpError("not_found", 404);
      const draft = await this.repository.create(
        client,
        identity.companyId,
        identity.userId,
        input,
      );
      for (const line of last.lines) {
        // Se aplican los precios actuales del cliente; si el producto ya no
        // existe se conserva el precio de la línea original.
        const product = line.productId
          ? await this.productDefaults(client, line.productId, input.contactId)
          : null;
        const price = product ? product.effectivePrice : line.unitPrice;
        const rate = product ? product.taxRate : line.taxRate;
        const amounts = lineAmounts(line.quantity, price, rate);
        await client.query(
          `insert into delivery_note_lines(company_id,delivery_note_id,product_id,description,quantity,unit,unit_price,tax_rate,line_subtotal,line_tax,line_total,position) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [
            identity.companyId,
            draft!.id,
            product ? line.productId : null,
            line.description,
            line.quantity,
            line.unit,
            price,
            rate,
            amounts.subtotal,
            amounts.tax,
            amounts.total,
            line.position,
          ],
        );
      }
      await this.recalculate(client, draft!.id);
      const after = await this.repository.get(client, draft!.id);
      await recordAudit(client, {
        companyId: identity.companyId,
        actorUserId: identity.userId,
        entityType: "delivery_note",
        entityId: draft!.id,
        action: "delivery_note.created_from_last",
        after,
      });
      return after;
    });
  }
  async pdfData(identity: SessionIdentity, id: string): Promise<DeliveryPdfData> {
    return withTenantTransaction(this.pool, identity, async (client) => {
      const note = await this.repository.get(client, id);
      if (!note) throw new HttpError("not_found", 404);
      if (note.status !== "issued" && note.status !== "invoiced")
        throw new HttpError("conflict", 409);
      const customer = await client.query<
        {
          name: string;
          tradeName: string | null;
          taxId: string | null;
          address: Record<string, string>;
        } & QueryResultRow
      >(
        `select legal_name name, trade_name "tradeName", tax_id "taxId", address from contacts where id=$1`,
        [note.contactId],
      );
      const issuer = await client.query<
        {
          name: string;
          taxId: string | null;
          address: Record<string, string>;
          email: string | null;
          website: string | null;
        } & QueryResultRow
      >(`select name, tax_id "taxId", address, email, website from companies where id=$1`, [
        identity.companyId,
      ]);
      if (!customer.rows[0] || !issuer.rows[0])
        throw new HttpError("not_found", 404);
      const paid = await client.query<{ paid: boolean } & QueryResultRow>(
        `select exists(
           select 1 from invoice_delivery_notes idn join invoices i on i.id=idn.invoice_id
           where idn.delivery_note_id=$1 and i.status='issued' and i.total>0
             and coalesce((select sum(pay.amount) from payments pay where pay.invoice_id=i.id),0)+0.01>=i.total
         ) or exists(select 1 from delivery_note_payments dnp where dnp.delivery_note_id=$1) paid`,
        [id],
      );
      return { note, paid: paid.rows[0]?.paid === true, issuer: issuer.rows[0], customer: customer.rows[0] };
    });
  }
  async issue(identity: SessionIdentity, id: string) {
    return withTenantTransaction(this.pool, identity, async (client) => {
      const note = await this.repository.get(client, id, true);
      if (!note) throw new HttpError("not_found", 404);
      if (note.status !== "draft" || !note.lines.length)
        throw new HttpError("conflict", 409);
      const seq = await client.query<{ number: number } & QueryResultRow>(
        `insert into document_sequences(company_id,document_type,series,next_number) values($1,'delivery_note',$2,2) on conflict(company_id,document_type,series) do update set next_number=document_sequences.next_number+1 returning next_number-1 number`,
        [identity.companyId, note.series],
      );
      await client.query(
        `update delivery_notes set number=$2,status='issued',issued_at=now() where id=$1`,
        [id, seq.rows[0]!.number],
      );
      const after = await this.repository.get(client, id);
      await recordAudit(client, {
        companyId: identity.companyId,
        actorUserId: identity.userId,
        entityType: "delivery_note",
        entityId: id,
        action: "delivery_note.issued",
        before: note,
        after,
      });
      return after;
    });
  }
  /** Marca o desmarca un albarán como cobrado. Con factura asociada, el cobro se registra en la factura. */
  async setPaid(identity: SessionIdentity, id: string, input: { paid: boolean; side?: "side_a" | "side_b" }) {
    const { paid, side } = input;
    if (paid && !side) throw new HttpError("invalid_request", 400);
    return withTenantTransaction(this.pool, identity, async (client) => {
      const before = await this.repository.get(client, id, true);
      if (!before) throw new HttpError("not_found", 404);
      if (before.status !== "issued") throw new HttpError("conflict", 409);
      if (paid) {
        const inserted = await client.query(
          `insert into delivery_note_payments(company_id,delivery_note_id,amount,paid_by_user_id,side)
           values($1,$2,$3,$4,$5) on conflict(company_id,delivery_note_id) do nothing returning id`,
          [identity.companyId, id, before.subtotal, identity.userId, side],
        );
        // Solo la primera vez: anota el ingreso en Cuentas para el núcleo que cobró.
        // Si ya hay un ingreso igual apuntado a mano en Cuentas (mismo importe, fecha cercana, sin enlazar), no se duplica.
        const alreadyThere = inserted.rowCount
          ? await client.query(
              `select 1 from shared_ledger_entries
               where kind='income' and deleted_at is null and source_delivery_note_id is null and source_payment_id is null
                 and abs(amount-$1::numeric)<0.005 and entry_date between $2::date-10 and $2::date+10 limit 1`,
              [before.subtotal, before.issueDate],
            )
          : null;
        if (inserted.rowCount && !alreadyThere?.rowCount && Number(before.subtotal) > 0) {
          const customer = await client.query<{ name: string } & QueryResultRow>(
            `select coalesce(nullif(trade_name,''),legal_name) name from contacts where id=$1`,
            [before.contactId],
          );
          const label = ledgerNumber(before.series, before.number);
          await client.query(
            `insert into shared_ledger_entries(company_id,entry_date,kind,side,amount,concept,notes,created_by_user_id,created_by_name,source_delivery_note_id)
             values($1,current_date,'income',$2,$3::numeric,$4,$5,$6,$7,$8)`,
            [
              identity.companyId,
              side,
              before.subtotal,
              `Albarán ${label} · ${customer.rows[0]?.name ?? "cliente"}`.slice(0, 200),
              "Anotado automáticamente al marcar el albarán como cobrado.",
              identity.userId,
              (identity.displayName?.trim() || identity.email.split("@")[0] || "Usuario").slice(0, 120),
              id,
            ],
          );
        }
      } else {
        await client.query(`delete from delivery_note_payments where delivery_note_id=$1`, [id]);
        await this.retireLedgerIncome(client, identity, id);
      }
      const after = await this.repository.get(client, id);
      await recordAudit(client, {
        companyId: identity.companyId,
        actorUserId: identity.userId,
        entityType: "delivery_note",
        entityId: id,
        action: paid ? "delivery_note.paid" : "delivery_note.unpaid",
        before,
        after,
      });
      return after;
    });
  }
  async cancel(identity: SessionIdentity, id: string) {
    return withTenantTransaction(this.pool, identity, async (client) => {
      const before = await this.repository.get(client, id, true);
      if (!before) throw new HttpError("not_found", 404);
      if (before.status !== "issued") throw new HttpError("conflict", 409);
      await client.query(
        `update delivery_notes set status='cancelled',cancelled_at=now() where id=$1`,
        [id],
      );
      // Una venta cancelada deja de estar cobrada: ni sello «PAGADO» ni ingreso en Cuentas.
      await client.query(`delete from delivery_note_payments where delivery_note_id=$1`, [id]);
      await this.retireLedgerIncome(client, identity, id);
      const after = await this.repository.get(client, id);
      await recordAudit(client, {
        companyId: identity.companyId,
        actorUserId: identity.userId,
        entityType: "delivery_note",
        entityId: id,
        action: "delivery_note.cancelled",
        before,
        after,
      });
      return after;
    });
  }
}
