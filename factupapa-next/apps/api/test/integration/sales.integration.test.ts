import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { bootstrapInitialAccount } from "../../src/auth/bootstrap.js";
import type { SessionIdentity } from "../../src/auth/repository.js";
import {
  createDatabaseProbe,
  withTenantTransaction,
  type Database,
} from "../../src/database/client.js";
import { migrationLockPlan } from "../../src/database/migrate.js";
import { AccountsService } from "../../src/accounts/service.js";
import { DeliveryNoteService } from "../../src/delivery-notes/service.js";
import { InvoiceService } from "../../src/invoices/service.js";
import { validateInvoiceCreate, validateInvoicePatch } from "../../src/invoices/validation.js";
import { HttpError } from "../../src/http/errors.js";
import { SalesPreferencesService } from "../../src/sales-preferences/service.js";

const adminUrl = process.env.DATABASE_ADMIN_URL,
  apiUrl = process.env.DATABASE_URL;
let admin: Database,
  api: Database,
  identity: SessionIdentity,
  other: SessionIdentity,
  customerId: string,
  productId: string,
  otherCustomerId: string,
  otherProductId: string;
let delivery: DeliveryNoteService, invoices: InvoiceService;
let preferences: SalesPreferencesService;

async function createIssuedNote(series: string) {
  const note = await delivery.create(identity, {
    contactId: customerId,
    series,
    issueDate: "2026-07-15",
  });
  await delivery.addLine(identity, note!.id, { productId, quantity: "1" });
  return (await delivery.issue(identity, note!.id))!;
}

test("numbered drafts persist, reserve their sequence and retain their number at issuance", async () => {
  const input = { contactId: customerId, series: "RESERVED", issueDate: "2026-09-05" };
  const draft = await invoices.create(identity, { ...input, number: 142 });
  assert.equal(draft.number, 142);
  assert.equal(draft.status, "draft");
  assert.equal((await invoices.get(identity, draft.id)).number, 142);
  assert.equal((await invoices.numberPreview(identity, input)).number, 143);
  await assert.rejects(() => invoices.create(identity, { ...input, number: 142 }),
    (error: unknown) => error instanceof HttpError && error.code === "invoice_number_conflict");
  await invoices.update(identity, draft.id, { number: 150 });
  assert.equal((await invoices.numberPreview(identity, input)).number, 151);
  await invoices.update(identity, draft.id, { number: 149 });
  assert.equal((await invoices.numberPreview(identity, input)).number, 151);
  await invoices.line(identity, draft.id, undefined, { productId, quantity: "1" });
  const issued = await invoices.issue(identity, draft.id);
  assert.equal(issued!.number, 149);
  await assert.rejects(() => invoices.update(identity, draft.id, { number: 152 }),
    (error: unknown) => error instanceof HttpError && error.status === 409);
  const automatic = await invoices.create(identity, input);
  await invoices.line(identity, automatic.id, undefined, { productId, quantity: "1" });
  assert.equal((await invoices.issue(identity, automatic.id))!.number, 151);
});

async function createIssuedInvoice(noteIds: string[], series: string) {
  const invoice = await invoices.fromDeliveryNotes(identity, {
    deliveryNoteIds: noteIds,
    series,
    issueDate: "2026-07-15",
  });
  return (await invoices.issue(identity, invoice!.id))!;
}

before(async () => {
  assert.ok(adminUrl && apiUrl);
  admin = createDatabaseProbe(adminUrl);
  api = createDatabaseProbe(apiUrl);
  await admin.pool.query(
    "truncate table audit_events, users, companies cascade",
  );
  await bootstrapInitialAccount(admin.pool, {
    companyName: "Sales Test A",
    email: "sales-a@example.test",
    displayName: "Sales A",
    password: "sales-integration-password-a",
  });
  const first = await admin.pool.query<{ companyId: string; userId: string }>(
    `select m.company_id "companyId",m.user_id "userId" from memberships m join users u on u.id=m.user_id where u.email='sales-a@example.test'`,
  );
  const second = await admin.pool.query<{ companyId: string; userId: string }>(
    `with c as(insert into companies(name)values('Sales Test B')returning id),u as(insert into users(email,display_name,password_hash)values('sales-b@example.test','Sales B','$argon2id$v=19$m=19456,t=2,p=1$ZmFrZXNhbHQ$ZmFrZWhhc2hmaWxsZXI')returning id),m as(insert into memberships(company_id,user_id,role)select c.id,u.id,'owner' from c,u returning company_id,user_id)select company_id "companyId",user_id "userId" from m`,
  );
  identity = {
    ...first.rows[0]!,
    familyId: "00000000-0000-4000-8000-000000000001",
    email: "sales-a@example.test",
    displayName: "Sales A",
    companyName: "Sales Test A",
    role: "owner",
  };
  other = {
    ...second.rows[0]!,
    familyId: "00000000-0000-4000-8000-000000000002",
    email: "sales-b@example.test",
    displayName: "Sales B",
    companyName: "Sales Test B",
    role: "owner",
  };
  ({ customerId, productId } = await withTenantTransaction(
    api.pool,
    identity,
    async (client) => {
      const c = await client.query<{ id: string }>(
        `insert into contacts(company_id,kind,legal_name,tax_id,address)values($1,'customer','Cliente Ficticio','TEST-SALES-C','{"city":"Ficticia"}')returning id`,
        [identity.companyId],
      );
      const p = await client.query<{ id: string }>(
        `insert into products(company_id,name,sku,unit,sale_price,tax_rate)values($1,'Producto Ficticio','TEST-SALES-P','kg',12.3456,4)returning id`,
        [identity.companyId],
      );
      await client.query(
        `insert into contact_product_prices(company_id,contact_id,product_id,price,valid_from)values($1,$2,$3,9.8765,current_date)`,
        [identity.companyId, c.rows[0]!.id, p.rows[0]!.id],
      );
      return { customerId: c.rows[0]!.id, productId: p.rows[0]!.id };
    },
  ));
  ({ customerId: otherCustomerId, productId: otherProductId } =
    await withTenantTransaction(api.pool, other, async (client) => {
      const c = await client.query<{ id: string }>(
        `insert into contacts(company_id,kind,legal_name,tax_id,address)
         values($1,'customer','Cliente Ficticio B','TEST-SALES-B-C','{}') returning id`,
        [other.companyId],
      );
      const p = await client.query<{ id: string }>(
        `insert into products(company_id,name,sku,unit,sale_price,tax_rate)
         values($1,'Producto Ficticio B','TEST-SALES-B-P','unit',2,21) returning id`,
        [other.companyId],
      );
      return {
        customerId: c.rows[0]!.id,
        productId: p.rows[0]!.id,
      };
    }));
  delivery = new DeliveryNoteService(api.pool);
  invoices = new InvoiceService(api.pool);
  preferences = new SalesPreferencesService(api.pool);
});
after(async () => {
  if (admin)
    await admin.pool.query(
      "truncate table audit_events, users, companies cascade",
    );
  if (api) await api.close();
  if (admin) await admin.close();
});

test("preferencias de venta son tenant-aware y arrancan la factura en FAC-100/año", async () => {
  assert.deepEqual(await preferences.get(identity), {
    invoicePrefix: "FAC",
    invoiceStartNumber: 100,
    defaultTaxRate: "4.000",
    primarySalesFlow: "invoices",
    numberingMode: "test",
    numberingActivatedAt: null,
  });
  await preferences.update(identity, {
    invoicePrefix: "FP",
    invoiceStartNumber: 150,
    defaultTaxRate: "4",
    primarySalesFlow: "invoices",
  });
  assert.equal((await preferences.get(other)).invoicePrefix, "FAC");
  const draft = await invoices.create(identity, {
    contactId: customerId,
    series: "FP_2026",
    issueDate: "2026-07-15",
  });
  await invoices.line(identity, draft!.id, undefined, {
    productId,
    quantity: "1",
  });
  const issued = await invoices.issue(identity, draft!.id);
  assert.equal(issued?.number, 150);
  await assert.rejects(
    preferences.update(identity, {
      invoicePrefix: "FP",
      invoiceStartNumber: 200,
      defaultTaxRate: "4",
      primarySalesFlow: "invoices",
    }),
    (error: unknown) => error instanceof HttpError && error.status === 409,
  );
});

test("factura quincenal emitida sigue editable, persiste líneas y protege cobros", async () => {
  const draft = await invoices.create(identity, {
    contactId: customerId,
    series: "FORTNIGHT_2026",
    issueDate: "2026-07-15",
    operationStartDate: "2026-07-01",
    operationEndDate: "2026-07-15",
  });
  await invoices.line(identity, draft!.id, undefined, {
    productId,
    quantity: "1",
    deliveryDate: "2026-07-02",
  });
  await invoices.line(identity, draft!.id, undefined, {
    productId,
    quantity: "2",
    deliveryDate: "2026-07-08",
  });
  const issued = await invoices.issue(identity, draft!.id);
  assert.equal(issued?.status, "issued");

  await invoices.line(identity, draft!.id, undefined, {
    productId,
    quantity: "3",
    deliveryDate: "2026-07-14",
  });
  let reloaded = await invoices.get(identity, draft!.id);
  assert.equal(reloaded.lines.length, 3);
  assert.equal(reloaded.total, "61.6294");

  const edited = reloaded.lines[0]!;
  await invoices.line(identity, draft!.id, edited.id, {
    productId: edited.productId,
    description: edited.description,
    quantity: "4",
    unit: edited.unit,
    unitPrice: edited.unitPrice,
    taxRate: edited.taxRate,
    position: edited.position,
    deliveryDate: "2026-07-03",
  });
  reloaded = await invoices.get(identity, draft!.id);
  assert.equal(reloaded.lines[0]?.quantity, "4.0000");
  assert.equal(reloaded.lines[0]?.deliveryDate, "2026-07-03");
  assert.equal(reloaded.total, "92.4440");

  await withTenantTransaction(api.pool, identity, (client) =>
    client.query(
      `insert into payments(company_id,invoice_id,contact_id,direction,amount,paid_at,created_by_user_id)
       values($1,$2,$3,'incoming',80,current_date,$4)`,
      [identity.companyId, draft!.id, customerId, identity.userId],
    ),
  );
  await assert.rejects(
    invoices.deleteLine(identity, draft!.id, reloaded.lines[0]!.id),
    (error: unknown) =>
      error instanceof HttpError && error.message === "invoice_total_below_paid",
  );
  assert.equal((await invoices.get(identity, draft!.id)).lines.length, 3);
});

test("factura cancelada conserva el bloqueo de metadatos y líneas", async () => {
  const draft = await invoices.create(identity, {
    contactId: customerId,
    series: "CANCEL_LOCK_2026",
    issueDate: "2026-07-15",
  });
  await invoices.line(identity, draft!.id, undefined, { productId, quantity: "1" });
  await invoices.issue(identity, draft!.id);
  await invoices.cancel(identity, draft!.id);
  await assert.rejects(
    invoices.update(identity, draft!.id, { notes: "No permitido" }),
    (error: unknown) => error instanceof HttpError && error.status === 409,
  );
  await assert.rejects(
    invoices.line(identity, draft!.id, undefined, { productId, quantity: "1" }),
    (error: unknown) => error instanceof HttpError && error.status === 409,
  );
  await assert.rejects(
    invoices.deleteLine(identity, draft!.id, (await invoices.get(identity, draft!.id)).lines[0]!.id),
    (error: unknown) => error instanceof HttpError && error.status === 409,
  );
});

test("las condiciones guardadas solo se aplican cuando el cliente las activa", async () => {
  await withTenantTransaction(api.pool, identity, async (client) => {
    await client.query(
      `update contacts set payment_terms_days=7, payment_terms_text=$2, apply_invoice_defaults=false where id=$1`,
      [customerId, "Condición conservada de prueba"],
    );
  });
  const withoutTerms = await invoices.create(identity, {
    contactId: customerId, series: "TERMS_OFF_2026", issueDate: "2026-07-15",
  });
  assert.equal(withoutTerms?.paymentTerms, null);
  assert.equal(withoutTerms?.dueDate, null);

  await withTenantTransaction(api.pool, identity, async (client) => {
    await client.query(`update contacts set apply_invoice_defaults=true where id=$1`, [customerId]);
  });
  const withTerms = await invoices.create(identity, {
    contactId: customerId, series: "TERMS_ON_2026", issueDate: "2026-07-15",
  });
  assert.equal(withTerms?.paymentTerms, "Condición conservada de prueba");
  assert.equal(withTerms?.dueDate, "2026-07-22");

  await withTenantTransaction(api.pool, identity, async (client) => {
    await client.query(
      `update contacts set payment_terms_days=1, payment_terms_text=$2 where id=$1`,
      [customerId, "Pago al contado"],
    );
  });
  const historical = await invoices.get(identity, withTerms!.id);
  assert.equal(historical?.paymentTerms, "Condición conservada de prueba");
  assert.equal(historical?.dueDate, "2026-07-22");
  const next = await invoices.create(identity, {
    contactId: customerId, series: "TERMS_NEXT_2026", issueDate: "2026-07-15",
  });
  assert.equal(next?.paymentTerms, "Pago al contado");
  assert.equal(next?.dueDate, "2026-07-16");

  const explicitlyWithoutTerms = await invoices.create(identity, {
    contactId: customerId, series: "TERMS_OVERRIDE_2026", issueDate: "2026-07-15",
    applyContactDefaults: false,
  });
  assert.equal(explicitlyWithoutTerms?.paymentTerms, null);
  assert.equal(explicitlyWithoutTerms?.dueDate, null);
});

test("albarán aplica precio específico, snapshot, numeración, bloqueo y aislamiento", async () => {
  const draft = await delivery.create(identity, {
    contactId: customerId,
    series: "A",
    issueDate: "2026-07-15",
  });
  const lined = await delivery.addLine(identity, draft!.id, {
    productId,
    quantity: "2",
  });
  assert.equal(lined?.lines[0]?.unitPrice, "9.8765");
  assert.equal(lined?.total, "20.5431");
  await withTenantTransaction(api.pool, identity, (client) =>
    client.query(
      "update products set name='Producto cambiado',sale_price=99 where id=$1",
      [productId],
    ),
  );
  const issued = await delivery.issue(identity, draft!.id);
  assert.equal(issued?.number, 1);
  assert.equal(issued?.lines[0]?.description, "Producto Ficticio");
  // Un albarán emitido se puede corregir (fecha y notas), pero no cambia de cliente ni de serie.
  const corrected = await delivery.update(identity, draft!.id, { notes: "Corregido" });
  assert.equal(corrected?.notes, "Corregido");
  assert.equal(corrected?.number, 1);
  await assert.rejects(
    () => delivery.update(identity, draft!.id, { series: "OTRA" }),
    (error: unknown) => error instanceof HttpError && error.status === 409,
  );
  await assert.rejects(
    () => delivery.update(identity, draft!.id, { contactId: otherCustomerId }),
    (error: unknown) => error instanceof HttpError && error.status === 409,
  );
  // A nivel SQL el número, la serie y el estado siguen siendo inmutables.
  for (const sql of [
    "update delivery_notes set number=99 where id=$1",
    "update delivery_notes set series='X' where id=$1",
    "update delivery_notes set status='draft', number=null, issued_at=null where id=$1",
  ])
    await assert.rejects(
      () =>
        withTenantTransaction(api.pool, identity, (client) =>
          client.query(sql, [draft!.id]),
        ),
      (error: unknown) => (error as { code?: string }).code === "55000",
    );
  const targetDraft = await delivery.create(identity, {
    contactId: customerId,
    series: "MOVE-DN",
    issueDate: "2026-07-15",
  });
  await assert.rejects(
    () =>
      withTenantTransaction(api.pool, identity, (client) =>
        client.query(
          "update delivery_note_lines set delivery_note_id=$2 where id=$1",
          [issued!.lines[0]!.id, targetDraft!.id],
        ),
      ),
    (error: unknown) => (error as { code?: string }).code === "55000",
  );
  await assert.rejects(
    () =>
      withTenantTransaction(api.pool, identity, (client) =>
        client.query(
          "update delivery_note_lines set company_id=$2 where id=$1",
          [issued!.lines[0]!.id, other.companyId],
        ),
      ),
    (error: unknown) => (error as { code?: string }).code === "55000",
  );
  await assert.rejects(
    () => delivery.get(other, draft!.id),
    (error: unknown) => error instanceof HttpError && error.status === 404,
  );
});

test("numeración concurrente no duplica y factura albaranes de forma atómica", async () => {
  const drafts = await Promise.all(
    [1, 2].map(async () => {
      const note = await delivery.create(identity, {
        contactId: customerId,
        series: "B",
        issueDate: "2026-07-15",
      });
      await delivery.addLine(identity, note!.id, { productId, quantity: "1" });
      return note!;
    }),
  );
  const numbered = await Promise.all(
    drafts.map((note) => delivery.issue(identity, note.id)),
  );
  assert.deepEqual(new Set(numbered.map((note) => note?.number)).size, 2);
  const invoice = await invoices.fromDeliveryNotes(identity, {
    deliveryNoteIds: numbered.map((note) => note!.id),
    series: "F",
    issueDate: "2026-07-15",
  });
  assert.equal(invoice?.lines.length, 2);
  assert.equal(invoice?.contactLegalName, "Cliente Ficticio");
  const invoicedTarget = await delivery.create(identity, {
    contactId: customerId,
    series: "MOVE-INVOICED",
    issueDate: "2026-07-15",
  });
  const invoicedSource = await delivery.get(identity, numbered[0]!.id);
  await assert.rejects(
    () =>
      withTenantTransaction(api.pool, identity, (client) =>
        client.query(
          "update delivery_note_lines set delivery_note_id=$2 where id=$1",
          [invoicedSource.lines[0]!.id, invoicedTarget!.id],
        ),
      ),
    (error: unknown) => (error as { code?: string }).code === "55000",
  );
  await assert.rejects(
    () =>
      invoices.fromDeliveryNotes(identity, {
        deliveryNoteIds: [numbered[0]!.id],
        series: "F",
        issueDate: "2026-07-15",
      }),
    (error: unknown) => error instanceof HttpError && error.status === 409,
  );
  const issued = await invoices.issue(identity, invoice!.id);
  assert.equal(issued?.status, "issued");
  const targetInvoice = await invoices.create(identity, {
    contactId: customerId,
    series: "MOVE-INV",
    issueDate: "2026-07-15",
  });
  await assert.rejects(
    () =>
      withTenantTransaction(api.pool, identity, (client) =>
        client.query("update invoice_lines set invoice_id=$2 where id=$1", [
          issued!.lines[0]!.id,
          targetInvoice.id,
        ]),
      ),
    (error: unknown) => (error as { code?: string }).code === "55000",
  );
  // Issued invoices are intentionally editable; the application service
  // recalculates totals and enforces payment safeguards for these changes.
  await withTenantTransaction(api.pool, identity, (client) =>
    client.query("update invoices set notes='Mutación SQL' where id=$1", [
      invoice!.id,
    ]),
  );
  await withTenantTransaction(api.pool, identity, (client) =>
    client.query("update invoice_lines set description='Línea editada' where id=$1", [
      issued!.lines[0]!.id,
    ]),
  );
  await assert.rejects(
    () =>
      withTenantTransaction(api.pool, identity, (client) =>
        client.query("update invoice_lines set company_id=$2 where id=$1", [
          issued!.lines[0]!.id,
          other.companyId,
        ]),
      ),
    (error: unknown) => (error as { code?: string }).code === "55000",
  );
  await assert.rejects(
    () =>
      withTenantTransaction(api.pool, identity, (client) =>
        client.query(
          "update invoice_delivery_notes set released_at=now() where invoice_id=$1",
          [invoice!.id],
        ),
      ),
    (error: unknown) => (error as { code?: string }).code === "42501",
  );
  await assert.rejects(
    () =>
      withTenantTransaction(api.pool, identity, (client) =>
        client.query("update delivery_notes set status='issued' where id=$1", [
          numbered[0]!.id,
        ]),
      ),
    (error: unknown) => (error as { code?: string }).code === "55000",
  );
  await assert.rejects(
    () =>
      withTenantTransaction(api.pool, identity, (client) =>
        client.query(
          "update invoices set status='cancelled',cancelled_at=now() where id=$1",
          [invoice!.id],
        ),
      ),
    (error: unknown) => (error as { code?: string }).code === "55000",
  );
  const cancelled = await invoices.cancel(identity, invoice!.id);
  assert.equal(cancelled?.status, "cancelled");
  assert.deepEqual(
    await Promise.all(
      numbered.map(
        async (note) => (await delivery.get(identity, note!.id)).status,
      ),
    ),
    ["issued", "issued"],
  );
  const replacement = await invoices.fromDeliveryNotes(identity, {
    deliveryNoteIds: numbered.map((note) => note!.id),
    series: "F-REOPENED",
    issueDate: "2026-07-15",
  });
  assert.equal(replacement?.deliveryNoteIds.length, 2);
  const replacementIssued = await invoices.issue(identity, replacement!.id);
  assert.equal(replacementIssued?.status, "issued");
  assert.ok(replacementIssued?.number);
  await assert.rejects(
    () =>
      withTenantTransaction(api.pool, identity, (client) =>
        client.query("select public.cancel_sales_invoice($1::uuid)", [
          invoice!.id,
        ]),
      ),
    (error: unknown) => (error as { code?: string }).code === "55000",
  );
  const links = await withTenantTransaction(api.pool, identity, (client) =>
    client.query<{ invoice_id: string; released_at: Date | null }>(
      `select invoice_id,released_at from invoice_delivery_notes
       where delivery_note_id=any($1::uuid[]) order by created_at`,
      [numbered.map((note) => note!.id)],
    ),
  );
  assert.equal(
    links.rows
      .filter((link) => link.invoice_id === invoice!.id)
      .every((link) => link.released_at),
    true,
  );
  assert.equal(
    links.rows
      .filter((link) => link.invoice_id === replacement!.id)
      .every((link) => !link.released_at),
    true,
  );
  const events = await withTenantTransaction(api.pool, identity, (client) =>
    client.query(
      `select action from audit_events where entity_id=any($1::text[])`,
      [[...numbered.map((note) => note!.id), invoice!.id, replacement!.id]],
    ),
  );
  assert.ok(events.rows.length >= 9);
  assert.equal(
    events.rows.filter(
      (event) =>
        event.action === "delivery_note.reopened_after_invoice_cancellation",
    ).length,
    2,
  );
});

test("emisión y locks previos a 0009 respetan orden, timeout y rollback", async () => {
  const draft = await invoices.create(identity, {
    contactId: customerId,
    series: "LOCK-AUDIT",
    issueDate: "2026-07-15",
  });
  await invoices.line(identity, draft.id, undefined, {
    productId,
    quantity: "1",
  });
  const migration = await admin.pool.connect();
  const emission = await admin.pool.connect();
  const observer = await admin.pool.connect();
  const plan = migrationLockPlan("0009_sales_document_state_machine.sql");
  assert.deepEqual(
    plan.map((lock) => lock.table),
    ["public.invoices", "public.document_sequences"],
  );

  try {
    await migration.query("begin");
    await migration.query(
      `lock table ${plan[0]!.table} in ${plan[0]!.mode} mode`,
    );
    await emission.query("begin");
    const emissionPid = (
      await emission.query<{ pid: number }>("select pg_backend_pid() pid")
    ).rows[0]!.pid;
    const rowLock = emission.query(
      "select id from invoices where id=$1 for update",
      [draft.id],
    );

    const deadline = Date.now() + 5_000;
    while (true) {
      const waiting = await observer.query<{ waiting: boolean }>(
        `select exists(
           select 1 from pg_stat_activity
           where pid=$1 and wait_event_type='Lock'
         ) waiting`,
        [emissionPid],
      );
      if (waiting.rows[0]?.waiting) break;
      assert.ok(
        Date.now() < deadline,
        "la emisión no alcanzó la barrera de lock",
      );
      await new Promise<void>((resolve) => setImmediate(resolve));
    }

    await migration.query(
      `lock table ${plan[1]!.table} in ${plan[1]!.mode} mode`,
    );
    await migration.query("commit");
    await rowLock;
    await emission.query(
      `insert into document_sequences(company_id,document_type,series,next_number)
       values($1,'invoice','LOCK-BARRIER',1)
       on conflict(company_id,document_type,series)
       do update set next_number=document_sequences.next_number+1`,
      [identity.companyId],
    );
    await emission.query("rollback");

    await emission.query("begin");
    await emission.query("select id from invoices where id=$1 for update", [
      draft.id,
    ]);
    await emission.query(
      `insert into document_sequences(company_id,document_type,series,next_number)
       values($1,'invoice','LOCK-TIMEOUT',1)
       on conflict(company_id,document_type,series)
       do update set next_number=document_sequences.next_number+1`,
      [identity.companyId],
    );
    await migration.query("begin");
    await migration.query("set local lock_timeout='250ms'");
    await assert.rejects(
      () =>
        migration.query(
          `lock table ${plan[0]!.table} in ${plan[0]!.mode} mode`,
        ),
      (error: unknown) => (error as { code?: string }).code === "55P03",
    );
    await migration.query("rollback");
    await emission.query("rollback");

    await migration.query("begin");
    for (const lock of plan) {
      await migration.query(`lock table ${lock.table} in ${lock.mode} mode`);
    }
    await migration.query("rollback");
  } finally {
    await migration.query("rollback").catch(() => undefined);
    await emission.query("rollback").catch(() => undefined);
    migration.release();
    emission.release();
    observer.release();
  }

  assert.equal((await invoices.issue(identity, draft.id))?.status, "issued");
});

test("transiciones SQL desde borrador exigen el ciclo de vida y no alteran importes", async () => {
  const draft = await invoices.create(identity, {
    contactId: customerId,
    series: "STATE",
    issueDate: "2026-07-15",
  });
  const reject = (query: string) =>
    assert.rejects(
      () =>
        withTenantTransaction(api.pool, identity, (client) =>
          client.query(query, [draft.id]),
        ),
      (error: unknown) => (error as { code?: string }).code === "55000",
    );

  await reject("update invoices set status='issued' where id=$1");
  await reject("update invoices set number=900001,status='issued' where id=$1");
  await reject(
    "update invoices set status='cancelled',cancelled_at=now() where id=$1",
  );
  await reject(
    "update invoices set number=900001,status='issued',issued_at=now(),total=99 where id=$1",
  );
  await reject(
    "update invoices set number=900001,status='issued',issued_at=now(),issuer_tax_id='SNAPSHOT-MUTADO' where id=$1",
  );
  assert.equal((await invoices.get(identity, draft.id)).status, "draft");
});

test("transiciones SQL inválidas de albarán desde draft son rechazadas", async () => {
  const draft = await delivery.create(identity, {
    contactId: customerId,
    series: "STATE-DN",
    issueDate: "2026-07-15",
  });
  await delivery.addLine(identity, draft!.id, { productId, quantity: "1" });
  const reject = (query: string) =>
    assert.rejects(
      () =>
        withTenantTransaction(api.pool, identity, (client) =>
          client.query(query, [draft!.id]),
        ),
      (error: unknown) => (error as { code?: string }).code === "55000",
    );

  await reject("update delivery_notes set status='issued' where id=$1");
  await reject(
    "update delivery_notes set number=900001,status='issued' where id=$1",
  );
  await reject("update delivery_notes set status='invoiced' where id=$1");
  await reject(
    "update delivery_notes set status='cancelled',cancelled_at=now() where id=$1",
  );
  await reject(
    "update delivery_notes set number=900001,status='issued',issued_at=now(),total=99 where id=$1",
  );
  assert.equal((await delivery.get(identity, draft!.id)).status, "draft");
});

test("documentos emitidos y cancelados no pueden retroceder de estado", async () => {
  const invoiceDraft = await invoices.create(identity, {
    contactId: customerId,
    series: "STATE-REVERSE-INV",
    issueDate: "2026-07-15",
  });
  await invoices.line(identity, invoiceDraft.id, undefined, {
    productId,
    quantity: "1",
  });
  const issuedInvoice = await invoices.issue(identity, invoiceDraft.id);
  assert.ok(issuedInvoice);

  await assert.rejects(
    () =>
      withTenantTransaction(api.pool, identity, (client) =>
        client.query("update invoices set status='draft' where id=$1", [
          issuedInvoice.id,
        ]),
      ),
    (error: unknown) => (error as { code?: string }).code === "55000",
  );
  await invoices.cancel(identity, issuedInvoice.id);
  await assert.rejects(
    () =>
      withTenantTransaction(api.pool, identity, (client) =>
        client.query("update invoices set status='issued' where id=$1", [
          issuedInvoice.id,
        ]),
      ),
    (error: unknown) => (error as { code?: string }).code === "55000",
  );

  const issuedNote = await createIssuedNote("STATE-REVERSE-DN");
  await assert.rejects(
    () =>
      withTenantTransaction(api.pool, identity, (client) =>
        client.query("update delivery_notes set status='draft' where id=$1", [
          issuedNote.id,
        ]),
      ),
    (error: unknown) => (error as { code?: string }).code === "55000",
  );
  await delivery.cancel(identity, issuedNote.id);
  await assert.rejects(
    () =>
      withTenantTransaction(api.pool, identity, (client) =>
        client.query("update delivery_notes set status='issued' where id=$1", [
          issuedNote.id,
        ]),
      ),
    (error: unknown) => (error as { code?: string }).code === "55000",
  );
});

test("company_id de líneas no puede cruzar empresas ni entre borradores", async () => {
  const invoiceA = await invoices.create(identity, {
    contactId: customerId,
    series: "TENANT-INV-A",
    issueDate: "2026-07-15",
  });
  const linedInvoiceA = await invoices.line(identity, invoiceA.id, undefined, {
    productId,
    quantity: "1",
  });
  const invoiceB = await invoices.create(other, {
    contactId: otherCustomerId,
    series: "TENANT-INV-B",
    issueDate: "2026-07-15",
  });
  const noteA = await delivery.create(identity, {
    contactId: customerId,
    series: "TENANT-DN-A",
    issueDate: "2026-07-15",
  });
  const linedNoteA = await delivery.addLine(identity, noteA!.id, {
    productId,
    quantity: "1",
  });
  const noteB = await delivery.create(other, {
    contactId: otherCustomerId,
    series: "TENANT-DN-B",
    issueDate: "2026-07-15",
  });
  await delivery.addLine(other, noteB!.id, {
    productId: otherProductId,
    quantity: "1",
  });

  const attempts = [
    {
      sql: "update invoice_lines set company_id=$2,invoice_id=$3 where id=$1",
      values: [linedInvoiceA!.lines[0]!.id, other.companyId, invoiceB.id],
    },
    {
      sql: "update delivery_note_lines set company_id=$2,delivery_note_id=$3 where id=$1",
      values: [linedNoteA!.lines[0]!.id, other.companyId, noteB!.id],
    },
  ];

  for (const attempt of attempts) {
    await assert.rejects(
      () =>
        withTenantTransaction(api.pool, identity, (client) =>
          client.query(attempt.sql, attempt.values),
        ),
      (error: unknown) => (error as { code?: string }).code === "55000",
    );

    const client = await admin.pool.connect();
    try {
      await client.query("begin");
      await client.query("set local role factupapa_migrator");
      await client.query(
        `select set_config('app.current_company_id',$1,true),
                set_config('app.current_user_id',$2,true)`,
        [identity.companyId, identity.userId],
      );
      await assert.rejects(
        () => client.query(attempt.sql, attempt.values),
        (error: unknown) => (error as { code?: string }).code === "55000",
      );
    } finally {
      await client.query("rollback").catch(() => undefined);
      client.release();
    }
  }
});

test("dos cancelaciones concurrentes liberan una sola vez", async () => {
  const note = await createIssuedNote("RACE-CANCEL");
  const invoice = await createIssuedInvoice([note.id], "RACE-CANCEL");
  const results = await Promise.allSettled([
    invoices.cancel(identity, invoice.id),
    invoices.cancel(identity, invoice.id),
  ]);
  assert.equal(
    results.filter((result) => result.status === "fulfilled").length,
    1,
  );
  assert.equal(
    results.filter((result) => result.status === "rejected").length,
    1,
  );
  const links = await withTenantTransaction(api.pool, identity, (client) =>
    client.query<{ released_at: Date | null }>(
      "select released_at from invoice_delivery_notes where invoice_id=$1",
      [invoice.id],
    ),
  );
  assert.equal(links.rowCount, 1);
  assert.ok(links.rows[0]!.released_at);
  assert.equal((await delivery.get(identity, note.id)).status, "issued");
});

test("cancelación concurrente con refacturación mantiene un único vínculo activo", async () => {
  const note = await createIssuedNote("RACE-REINVOICE");
  const invoice = await createIssuedInvoice([note.id], "RACE-REINVOICE");
  const [cancelResult, conversionResult] = await Promise.allSettled([
    invoices.cancel(identity, invoice.id),
    invoices.fromDeliveryNotes(identity, {
      deliveryNoteIds: [note.id],
      series: "RACE-REPLACEMENT",
      issueDate: "2026-07-15",
    }),
  ]);
  assert.equal(cancelResult.status, "fulfilled");
  let replacement =
    conversionResult.status === "fulfilled"
      ? conversionResult.value
      : await invoices.fromDeliveryNotes(identity, {
          deliveryNoteIds: [note.id],
          series: "RACE-REPLACEMENT",
          issueDate: "2026-07-15",
        });
  replacement = await invoices.issue(identity, replacement!.id);
  assert.equal(replacement?.status, "issued");
  const active = await withTenantTransaction(api.pool, identity, (client) =>
    client.query<{ invoice_id: string }>(
      `select invoice_id from invoice_delivery_notes
       where delivery_note_id=$1 and released_at is null`,
      [note.id],
    ),
  );
  assert.equal(active.rowCount, 1);
  assert.equal(active.rows[0]!.invoice_id, replacement!.id);
});

test("un fallo tras liberar el primer albarán revierte toda la cancelación", async () => {
  const notes = await Promise.all([
    createIssuedNote("ROLLBACK-A"),
    createIssuedNote("ROLLBACK-B"),
  ]);
  const invoice = await createIssuedInvoice(
    notes.map((note) => note.id),
    "ROLLBACK",
  );
  const failOnId = notes.map((note) => note.id).sort()[1]!;
  await admin.pool.query(`
    create function public.integration_fail_second_reopen()
    returns trigger language plpgsql as $body$
    begin
      if new.id = '${failOnId}'::uuid
         and old.status = 'invoiced'
         and new.status = 'issued' then
        raise exception 'integration rollback injection';
      end if;
      return new;
    end
    $body$;
    create trigger zzz_integration_fail_second_reopen
    before update on public.delivery_notes
    for each row execute function public.integration_fail_second_reopen();
  `);
  try {
    await assert.rejects(() => invoices.cancel(identity, invoice.id));
  } finally {
    await admin.pool.query(`
      drop trigger if exists zzz_integration_fail_second_reopen on public.delivery_notes;
      drop function if exists public.integration_fail_second_reopen();
    `);
  }
  assert.equal((await invoices.get(identity, invoice.id)).status, "issued");
  assert.deepEqual(
    await Promise.all(
      notes.map(async (note) => (await delivery.get(identity, note.id)).status),
    ),
    ["invoiced", "invoiced"],
  );
  const state = await withTenantTransaction(api.pool, identity, (client) =>
    client.query<{ active: number; audit_count: number }>(
      `select
         count(*) filter (where link.released_at is null)::int active,
         (select count(*)::int from audit_events as event
          where event.entity_id=any($2::text[])
            and event.action='delivery_note.reopened_after_invoice_cancellation') audit_count
       from invoice_delivery_notes as link
       where link.invoice_id=$1`,
      [invoice.id, notes.map((note) => note.id)],
    ),
  );
  assert.equal(state.rows[0]!.active, 2);
  assert.equal(state.rows[0]!.audit_count, 0);
});

test("cancelación, snapshots fiscales y rollback rechazan cruces inválidos", async () => {
  const related = await withTenantTransaction(
    api.pool,
    identity,
    async (client) => {
      const contacts = await client.query<{ id: string; kind: string }>(
        `insert into contacts(company_id,kind,legal_name,tax_id,address)
       values($1,'supplier','Proveedor Ficticio','TEST-SALES-S','{}'),
             ($1,'customer','Segundo Cliente Ficticio','TEST-SALES-C2','{}')
       returning id,kind`,
        [identity.companyId],
      );
      return {
        supplierId: contacts.rows.find((row) => row.kind === "supplier")!.id,
        customerId: contacts.rows.find((row) => row.kind === "customer")!.id,
      };
    },
  );
  await assert.rejects(
    () =>
      delivery.create(identity, {
        contactId: related.supplierId,
        series: "C",
        issueDate: "2026-07-15",
      }),
    (error: unknown) => error instanceof HttpError && error.status === 404,
  );

  const foreignProduct = await withTenantTransaction(
    api.pool,
    other,
    async (client) =>
      (
        await client.query<{ id: string }>(
          `insert into products(company_id,name,sku,unit,sale_price,tax_rate)
       values($1,'Producto Ajeno Ficticio','TEST-SALES-FOREIGN','unit',1,21) returning id`,
          [other.companyId],
        )
      ).rows[0]!.id,
  );
  const ownDraft = await delivery.create(identity, {
    contactId: customerId,
    series: "C",
    issueDate: "2026-07-15",
  });
  await assert.rejects(
    () =>
      delivery.addLine(identity, ownDraft!.id, {
        productId: foreignProduct,
        quantity: "1",
      }),
    (error: unknown) => error instanceof HttpError && error.status === 404,
  );
  await delivery.addLine(identity, ownDraft!.id, { productId, quantity: "1" });
  await delivery.issue(identity, ownDraft!.id);
  assert.equal(
    (await delivery.cancel(identity, ownDraft!.id))?.status,
    "cancelled",
  );

  const notes = await Promise.all(
    [customerId, related.customerId].map(async (contactId, index) => {
      const note = await delivery.create(identity, {
        contactId,
        series: `M${index + 1}`,
        issueDate: "2026-07-15",
      });
      await delivery.addLine(identity, note!.id, { productId, quantity: "1" });
      return delivery.issue(identity, note!.id);
    }),
  );
  await assert.rejects(
    () =>
      invoices.fromDeliveryNotes(identity, {
        deliveryNoteIds: notes.map((note) => note!.id),
        series: "F",
        issueDate: "2026-07-15",
      }),
    (error: unknown) => error instanceof HttpError && error.status === 400,
  );
  assert.deepEqual(
    await Promise.all(
      notes.map(
        async (note) => (await delivery.get(identity, note!.id)).status,
      ),
    ),
    ["issued", "issued"],
  );

  const manual = await invoices.create(identity, {
    contactId: customerId,
    series: "MAN",
    issueDate: "2026-07-15",
  });
  await invoices.line(identity, manual.id, undefined, {
    productId,
    quantity: "1",
  });
  const emitted = await invoices.issue(identity, manual.id);
  assert.ok(emitted);
  await assert.rejects(
    () =>
      withTenantTransaction(api.pool, other, (client) =>
        client.query("select public.cancel_sales_invoice($1::uuid)", [
          emitted.id,
        ]),
      ),
    (error: unknown) => (error as { code?: string }).code === "55000",
  );
  assert.equal((await invoices.get(identity, emitted.id)).status, "issued");
  await admin.pool.query(
    "update companies set name='Empresa modificada después' where id=$1",
    [identity.companyId],
  );
  const immutable = await invoices.get(identity, emitted.id);
  assert.equal(immutable.issuerLegalName, "Sales Test A");
  const cancelled = await invoices.cancel(identity, emitted.id);
  assert.equal(cancelled?.status, "cancelled");
});

async function freshCustomer(name: string) {
  return withTenantTransaction(api.pool, identity, async (client) => {
    const c = await client.query<{ id: string }>(
      `insert into contacts(company_id,kind,legal_name,tax_id,address)values($1,'customer',$2,$3,'{}')returning id`,
      [identity.companyId, name, `TEST-${name}`],
    );
    return c.rows[0]!.id;
  });
}

test("albarán emitido se corrige: líneas, precio editable, totales, auditoría y mínimo una línea", async () => {
  const note = await delivery.create(identity, {
    contactId: customerId,
    series: "EDIT-DN",
    issueDate: "2026-07-15",
  });
  await delivery.addLine(identity, note!.id, { productId, quantity: "2" });
  const issued = await delivery.issue(identity, note!.id);
  assert.equal(issued?.number, 1);
  const lineId = issued!.lines[0]!.id;

  // Cantidad y precio se pueden cambiar en un albarán emitido.
  const edited = await delivery.updateLine(identity, note!.id, lineId, {
    productId,
    quantity: "3",
    unitPrice: "8.5",
  });
  assert.equal(edited?.status, "issued");
  assert.equal(edited?.number, 1);
  assert.equal(edited?.lines[0]?.quantity, "3.0000");
  assert.equal(edited?.lines[0]?.unitPrice, "8.5000");
  assert.equal(edited?.subtotal, "25.5000");

  // Se pueden añadir y quitar líneas.
  const two = await delivery.addLine(identity, note!.id, {
    description: "Línea libre",
    quantity: "1",
    unit: "unit",
    unitPrice: "2",
    taxRate: "4",
  });
  assert.equal(two?.lines.length, 2);
  await delivery.deleteLine(identity, note!.id, two!.lines[1]!.id);
  assert.equal((await delivery.get(identity, note!.id)).lines.length, 1);

  // Nunca se queda sin líneas.
  await assert.rejects(
    () => delivery.deleteLine(identity, note!.id, lineId),
    (error: unknown) =>
      error instanceof HttpError &&
      error.status === 409 &&
      error.code === "delivery_note_requires_line",
  );

  // Fecha y notas también se corrigen y todo queda auditado.
  const dated = await delivery.update(identity, note!.id, {
    issueDate: "2026-07-16",
    notes: "Entrega corregida",
  });
  assert.equal(dated?.issueDate, "2026-07-16");
  const audit = await admin.pool.query<{ action: string }>(
    "select action from audit_events where entity_id=$1 order by created_at",
    [note!.id],
  );
  const actions = audit.rows.map((row) => row.action);
  assert.ok(actions.includes("delivery_note.line_updated"));
  assert.ok(actions.includes("delivery_note.line_deleted"));
  assert.ok(actions.includes("delivery_note.edited"));

  // Un albarán anulado vuelve a ser inmutable.
  await delivery.cancel(identity, note!.id);
  await assert.rejects(
    () => delivery.update(identity, note!.id, { notes: "No" }),
    (error: unknown) => error instanceof HttpError && error.status === 409,
  );
  await assert.rejects(
    () => delivery.updateLine(identity, note!.id, lineId, { quantity: "9" }),
    (error: unknown) => error instanceof HttpError && error.status === 409,
  );
  await assert.rejects(
    () =>
      withTenantTransaction(api.pool, identity, (client) =>
        client.query(
          "update delivery_note_lines set quantity=99 where delivery_note_id=$1",
          [note!.id],
        ),
      ),
    (error: unknown) => (error as { code?: string }).code === "55000",
  );
});

test("borrar albarán: borrador y emitido sí, facturado no; el número no se reutiliza", async () => {
  const draft = await delivery.create(identity, {
    contactId: customerId,
    series: "DEL-DN",
    issueDate: "2026-07-15",
  });
  await delivery.addLine(identity, draft!.id, { productId, quantity: "1" });
  await delivery.delete(identity, draft!.id);
  await assert.rejects(
    () => delivery.get(identity, draft!.id),
    (error: unknown) => error instanceof HttpError && error.status === 404,
  );

  const first = await createIssuedNote("DEL-DN");
  assert.equal(first.number, 1);
  await delivery.delete(identity, first.id);
  await assert.rejects(
    () => delivery.get(identity, first.id),
    (error: unknown) => error instanceof HttpError && error.status === 404,
  );
  const lines = await admin.pool.query(
    "select 1 from delivery_note_lines where delivery_note_id=$1",
    [first.id],
  );
  assert.equal(lines.rowCount, 0);
  const auditDeleted = await admin.pool.query(
    "select 1 from audit_events where entity_id=$1 and action='delivery_note.deleted'",
    [first.id],
  );
  assert.equal(auditDeleted.rowCount, 1);
  const second = await createIssuedNote("DEL-DN");
  assert.equal(second.number, 2);

  // Anulado y sin facturar también se puede borrar.
  const cancelled = await delivery.cancel(identity, second.id);
  assert.equal(cancelled?.status, "cancelled");
  await delivery.delete(identity, second.id);

  // Facturado: no se puede borrar, ni siquiera tras liberar el vínculo.
  const billed = await createIssuedNote("DEL-DN");
  await assert.rejects(
    () => delivery.delete(other, billed.id),
    (error: unknown) => error instanceof HttpError && error.status === 404,
  );
  const invoice = await invoices.fromDeliveryNotes(identity, {
    deliveryNoteIds: [billed.id],
    series: "DEL-INV",
    issueDate: "2026-07-15",
  });
  await assert.rejects(
    () => delivery.delete(identity, billed.id),
    (error: unknown) =>
      error instanceof HttpError && error.code === "delivery_note_invoiced",
  );
  await invoices.issue(identity, invoice!.id);
  await invoices.cancel(identity, invoice!.id);
  assert.equal((await delivery.get(identity, billed.id)).status, "issued");
  await assert.rejects(
    () => delivery.delete(identity, billed.id),
    (error: unknown) =>
      error instanceof HttpError && error.code === "delivery_note_invoiced",
  );
  // El borrado directo por SQL de un albarán con vínculos tampoco es posible.
  await assert.rejects(
    () =>
      withTenantTransaction(api.pool, identity, (client) =>
        client.query("delete from delivery_notes where id=$1", [billed.id]),
      ),
    (error: unknown) => (error as { code?: string }).code === "55000",
  );
});

test("repetir último pedido copia las líneas con los precios actuales del cliente", async () => {
  const buyer = await freshCustomer("Cliente Repetidor");
  await assert.rejects(
    () =>
      delivery.createFromLast(identity, {
        contactId: buyer,
        series: "LAST-DN",
        issueDate: "2026-08-01",
      }),
    (error: unknown) => error instanceof HttpError && error.status === 404,
  );
  const base = await delivery.create(identity, {
    contactId: buyer,
    series: "LAST-DN",
    issueDate: "2026-07-20",
  });
  await delivery.addLine(identity, base!.id, { productId, quantity: "5" });
  await delivery.addLine(identity, base!.id, {
    description: "Línea libre",
    quantity: "2",
    unit: "unit",
    unitPrice: "3",
    taxRate: "10",
  });
  await delivery.issue(identity, base!.id);
  // Un precio nuevo para el cliente se aplica al repetir, no el antiguo.
  await withTenantTransaction(api.pool, identity, (client) =>
    client.query(
      `insert into contact_product_prices(company_id,contact_id,product_id,price,valid_from)values($1,$2,$3,7.25,current_date)`,
      [identity.companyId, buyer, productId],
    ),
  );
  const repeated = await delivery.createFromLast(identity, {
    contactId: buyer,
    series: "LAST-DN",
    issueDate: "2026-08-01",
  });
  assert.equal(repeated?.status, "draft");
  assert.equal(repeated?.number, null);
  assert.equal(repeated?.lines.length, 2);
  assert.equal(repeated?.lines[0]?.quantity, "5.0000");
  assert.equal(repeated?.lines[0]?.unitPrice, "7.2500");
  assert.equal(repeated?.lines[1]?.description, "Línea libre");
  assert.equal(repeated?.lines[1]?.unitPrice, "3.0000");
  // El precio sigue siendo editable en el nuevo albarán.
  const lineId = repeated!.lines[0]!.id;
  const priced = await delivery.updateLine(identity, repeated!.id, lineId, {
    productId,
    quantity: "5",
    unitPrice: "6.9",
  });
  assert.equal(priced?.lines[0]?.unitPrice, "6.9000");
  // Otro cliente no hereda pedidos ajenos.
  const stranger = await freshCustomer("Cliente Nuevo");
  await assert.rejects(
    () =>
      delivery.createFromLast(identity, {
        contactId: stranger,
        series: "LAST-DN",
        issueDate: "2026-08-01",
      }),
    (error: unknown) => error instanceof HttpError && error.status === 404,
  );
});

test("número sugerido de albarán refleja la secuencia anual sin consumirla", async () => {
  assert.deepEqual(await delivery.numberPreview(identity, "ALB_2026"), {
    series: "ALB_2026",
    number: 1,
  });
  assert.deepEqual(await delivery.numberPreview(identity, "ALB_2026"), {
    series: "ALB_2026",
    number: 1,
  });
  await createIssuedNote("ALB_2026");
  assert.equal((await delivery.numberPreview(identity, "ALB_2026")).number, 2);
  assert.equal((await delivery.numberPreview(other, "ALB_2026")).number, 1);
});

test("PDF de albarán solo para emitidos y facturados", async () => {
  const draft = await delivery.create(identity, {
    contactId: customerId,
    series: "PDF-DN",
    issueDate: "2026-07-15",
  });
  await delivery.addLine(identity, draft!.id, { productId, quantity: "1" });
  await assert.rejects(
    () => delivery.pdfData(identity, draft!.id),
    (error: unknown) => error instanceof HttpError && error.status === 409,
  );
  const issued = await delivery.issue(identity, draft!.id);
  const data = await delivery.pdfData(identity, issued!.id);
  assert.equal(data.customer.name, "Cliente Ficticio");
  assert.equal(data.note.number, 1);
  assert.ok(data.issuer.name.length > 0);
  await assert.rejects(
    () => delivery.pdfData(other, issued!.id),
    (error: unknown) => error instanceof HttpError && error.status === 404,
  );
  await delivery.cancel(identity, issued!.id);
  await assert.rejects(
    () => delivery.pdfData(identity, issued!.id),
    (error: unknown) => error instanceof HttpError && error.status === 409,
  );
});

test("borrar una factura emitida por error: solo la última de la serie, libera el número y reabre el albarán", async () => {
  const series = "MISTAKE_2026";
  const note = await createIssuedNote("ALB_MISTAKE");
  const first = await createIssuedInvoice([note.id], series);
  assert.equal(first.number, 100);
  const draft = await invoices.create(identity, { contactId: customerId, series, issueDate: "2026-07-15" });
  await invoices.line(identity, draft!.id, undefined, { productId, quantity: "1" });
  const second = (await invoices.issue(identity, draft!.id))!;
  assert.equal(second.number, 101);

  // La 100 no es la última: no se puede borrar.
  await assert.rejects(() => invoices.deleteMistaken(identity, first.id), (error: unknown) => error instanceof HttpError && error.status === 409);

  // La 101 sí: desaparece, su número queda libre y la siguiente factura vuelve a ser la 101.
  const result = await invoices.deleteMistaken(identity, second.id);
  assert.equal(result.number, 101);
  assert.equal(result.series, series);
  await assert.rejects(() => invoices.get(identity, second.id), (error: unknown) => error instanceof HttpError && error.status === 404);
  assert.equal((await invoices.numberPreview(identity, { series, issueDate: "2026-07-15" })).number, 101);
  const again = await invoices.create(identity, { contactId: customerId, series, issueDate: "2026-07-15" });
  await invoices.line(identity, again!.id, undefined, { productId, quantity: "1" });
  assert.equal((await invoices.issue(identity, again!.id))!.number, 101);

  // Ahora la 101 vuelve a ser la última; la 100 sigue protegida hasta que se borre la 101.
  await invoices.deleteMistaken(identity, again!.id);
  const deleted = await invoices.deleteMistaken(identity, first.id);
  assert.equal(deleted.number, 100);
  assert.equal((await invoices.numberPreview(identity, { series, issueDate: "2026-07-15" })).number, 100);
  // El albarán vuelve a estar disponible para facturar.
  const reopened = await invoices.fromDeliveryNotes(identity, { deliveryNoteIds: [note.id], series, issueDate: "2026-07-15" });
  assert.ok(reopened);
  // Queda constancia en auditoría con la copia de lo borrado.
  const audit = await admin.pool.query(
    `select before_data from audit_events where action='invoice.deleted_by_mistake' and entity_id=$1`,
    [first.id],
  );
  assert.equal(audit.rowCount, 1);
  assert.equal(audit.rows[0].before_data.invoice.number, 100);
  assert.equal(audit.rows[0].before_data.lines.length, 1);
});

test("también se borra un borrador (liberando su número reservado) y una factura ya cancelada", async () => {
  const series = "DRAFTDEL_2026";
  const input = { contactId: customerId, series, issueDate: "2026-07-15" };
  // Borrador con número reservado: al borrarlo el número vuelve a estar libre.
  const reserved = await invoices.create(identity, { ...input, number: 169 });
  assert.equal(reserved.status, "draft");
  assert.equal((await invoices.numberPreview(identity, input)).number, 170);
  const draftResult = await invoices.deleteMistaken(identity, reserved.id);
  assert.equal(draftResult.number, 169);
  assert.equal((await invoices.numberPreview(identity, input)).number, 169);
  await assert.rejects(() => invoices.get(identity, reserved.id), (error: unknown) => error instanceof HttpError && error.status === 404);

  // Borrador creado desde un albarán: el albarán sigue disponible.
  const note = await createIssuedNote("ALB_DRAFTDEL");
  const fromNote = await invoices.fromDeliveryNotes(identity, { deliveryNoteIds: [note.id], series, issueDate: "2026-07-15" });
  await invoices.deleteMistaken(identity, fromNote!.id);
  const retry = await invoices.fromDeliveryNotes(identity, { deliveryNoteIds: [note.id], series, issueDate: "2026-07-15" });
  assert.ok(retry);
  await invoices.deleteMistaken(identity, retry!.id);

  // Factura emitida y luego cancelada: también se puede borrar si es la última.
  const draft = await invoices.create(identity, input);
  await invoices.line(identity, draft.id, undefined, { productId, quantity: "1" });
  const issued = (await invoices.issue(identity, draft.id))!;
  await invoices.cancel(identity, issued.id);
  const cancelledResult = await invoices.deleteMistaken(identity, issued.id);
  assert.equal(cancelledResult.number, issued.number);
  assert.equal((await invoices.numberPreview(identity, input)).number, issued.number);
});

test("una factura semanal agrupa varios albaranes, aunque la semana cruce de mes", async () => {
  const dates = ["2026-09-29", "2026-10-01", "2026-10-02"];
  const issued = [];
  for (const issueDate of dates) {
    const note = await delivery.create(identity, { contactId: customerId, series: "SEMANAL", issueDate });
    await delivery.addLine(identity, note!.id, { productId, quantity: "2" });
    issued.push((await delivery.issue(identity, note!.id))!);
  }
  const invoice = await invoices.fromDeliveryNotes(identity, {
    deliveryNoteIds: issued.map((note) => note.id),
    series: "F",
    issueDate: "2026-10-03",
  });
  assert.equal(invoice?.lines.length, 3);
  assert.equal(invoice?.operationStartDate, "2026-09-29");
  assert.equal(invoice?.operationEndDate, "2026-10-02");
  assert.deepEqual(invoice?.deliveryDates, dates);
  assert.deepEqual(invoice?.lines.map((line) => line.deliveryDate), dates);
  assert.equal(invoice?.deliveryNoteIds.length, 3);
  for (const note of issued) assert.equal((await delivery.get(identity, note.id)).status, "invoiced");
  // Cada albarán facturado dice en qué factura (aunque sea borrador) está, para poder encontrarla.
  const linked = await delivery.get(identity, issued[1]!.id);
  assert.equal(linked.invoice?.id, invoice!.id);
  assert.equal(linked.invoice?.status, "draft");
});

test("el tipo de factura (única, semanal, quincenal, mensual) se guarda, se cambia incluso emitida y se valida", async () => {
  const note = await delivery.create(identity, { contactId: customerId, series: "TIPO", issueDate: "2026-11-09" });
  await delivery.addLine(identity, note!.id, { productId, quantity: "1" });
  const issuedNote = (await delivery.issue(identity, note!.id))!;
  const invoice = await invoices.fromDeliveryNotes(identity, {
    deliveryNoteIds: [issuedNote.id],
    series: "F",
    issueDate: "2026-11-10",
    periodKind: "monthly",
  });
  assert.equal(invoice?.periodKind, "monthly");
  const withoutKind = await invoices.create(identity, { contactId: customerId, series: "F", issueDate: "2026-11-10" });
  assert.equal(withoutKind?.periodKind ?? null, null);
  const weekly = await invoices.create(identity, { contactId: customerId, series: "F", issueDate: "2026-11-10", periodKind: "weekly" });
  assert.equal(weekly?.periodKind, "weekly");
  await invoices.line(identity, weekly!.id, undefined, { productId, quantity: "1" });
  await invoices.issue(identity, weekly!.id);
  const changed = await invoices.update(identity, weekly!.id, { periodKind: "fortnightly" });
  assert.equal(changed?.periodKind, "fortnightly");
  assert.throws(() => validateInvoiceCreate({ contactId: customerId, issueDate: "2026-11-10", periodKind: "anual" }));
  assert.equal(validateInvoiceCreate({ contactId: customerId, issueDate: "2026-11-10", periodKind: "weekly" }).periodKind, "weekly");
  assert.equal(validateInvoicePatch({ periodKind: null }).periodKind, null);
});

test("un albarán emitido se marca como cobrado y se desmarca; sale quién lo creó y quién lo cobró", async () => {
  const note = await createIssuedNote("ALB_COBRO");
  assert.equal(note.paidAt ?? null, null);
  assert.ok(note.createdByName);
  const paid = await delivery.setPaid(identity, note.id, { paid: true, side: "side_a" });
  assert.ok(paid!.paidAt);
  assert.ok(paid!.paidByName);
  const again = await delivery.setPaid(identity, note.id, { paid: true, side: "side_a" });
  assert.ok(again!.paidAt, "marcar dos veces no falla");
  const entries = await withTenantTransaction<Array<{ side: string }>>(api.pool, identity, async (client) =>
    (await client.query(`select side,amount::text amount,concept from shared_ledger_entries where source_delivery_note_id=$1 and deleted_at is null`, [note.id])).rows as Array<{ side: string }>);
  assert.equal(entries.length, 1, "una sola anotación en Cuentas aunque se marque dos veces");
  assert.equal(entries[0]!.side, "side_a");
  assert.equal((await delivery.pdfData(identity, note.id)).paid, true);
  const unpaid = await delivery.setPaid(identity, note.id, { paid: false });
  const left = await withTenantTransaction<{ n: number }>(api.pool, identity, async (client) =>
    (await client.query(`select count(*)::int n from shared_ledger_entries where source_delivery_note_id=$1 and deleted_at is null`, [note.id])).rows[0] as { n: number });
  assert.equal(left.n, 0, "al quitar el cobro se retira el ingreso de Cuentas");
  assert.equal(unpaid!.paidAt ?? null, null);
  assert.equal((await delivery.pdfData(identity, note.id)).paid, false);
  await assert.rejects(() => delivery.setPaid(other, note.id, { paid: true, side: "side_a" }), (error) => error instanceof HttpError && error.status === 404);
});

test("el cobro de una factura se anota en Cuentas y no repite lo ya cobrado en sus albaranes; al borrar el cobro se retira", async () => {
  const note = await createIssuedNote("ALB_FACCOBRO");
  await delivery.setPaid(identity, note.id, { paid: true, side: "side_b" });
  const invoice = await createIssuedInvoice([note.id], "FAC_COBRO");
  const accounts = new AccountsService(api.pool);
  const payment = await accounts.addInvoicePayment(identity, invoice.id, {
    amount: invoice.total,
    paidAt: "2026-07-16T12:00:00Z",
    ledgerSide: "side_a",
  });
  const rows = await withTenantTransaction<Array<{ side: string; amount: string }>>(api.pool, identity, async (client) =>
    (await client.query(
      `select side,amount::text amount from shared_ledger_entries where source_payment_id=$1 and deleted_at is null`,
      [payment.id],
    )).rows as Array<{ side: string; amount: string }>);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.side, "side_a");
  // El albarán ya anotó su subtotal; la factura solo anota la diferencia (el IVA).
  assert.ok(Number(rows[0]!.amount) < Number(invoice.total));
  await accounts.delete(identity, payment.id);
  const left = await withTenantTransaction<number>(api.pool, identity, async (client) =>
    Number((await client.query(`select count(*)::int n from shared_ledger_entries where source_payment_id=$1 and deleted_at is null`, [payment.id])).rows[0]!.n));
  assert.equal(left, 0);
});

test("marcar un albarán como cobrado no duplica un ingreso que ya está apuntado a mano en Cuentas", async () => {
  const note = await createIssuedNote("ALB_SINDUP");
  const full = await delivery.get(identity, note.id);
  await withTenantTransaction<void>(api.pool, identity, async (client) => {
    await client.query(
      `insert into shared_ledger_entries(company_id,entry_date,kind,side,amount,concept,created_by_user_id,created_by_name)
       values($1,$2::date,'income','side_b',$3::numeric,'Pedido a mano',$4,'Gemma')`,
      [identity.companyId, full.issueDate, full.subtotal, identity.userId],
    );
  });
  await delivery.setPaid(identity, note.id, { paid: true, side: "side_a" });
  const rows = await withTenantTransaction<number>(api.pool, identity, async (client) =>
    Number((await client.query(`select count(*)::int n from shared_ledger_entries where deleted_at is null and abs(amount-$1::numeric)<0.005 and entry_date=$2::date`, [full.subtotal, full.issueDate])).rows[0]!.n));
  assert.equal(rows, 1, "solo queda el apunte manual");
});

test("borrar una línea intermedia no impide editar ni añadir líneas a la factura, y se conserva el orden", async () => {
  const draft = await invoices.create(identity, { contactId: customerId, series: "LINEAS", issueDate: "2026-07-15" });
  for (const description of ["uno", "dos", "tres"])
    await invoices.line(identity, draft.id, undefined, { description, quantity: "1", unit: "kg", unitPrice: "1", taxRate: "4" });
  const [first, second] = (await invoices.get(identity, draft.id)).lines;
  await invoices.deleteLine(identity, draft.id, second!.id);
  await invoices.line(identity, draft.id, undefined, { description: "cuatro", quantity: "1", unit: "kg", unitPrice: "1", taxRate: "4" });
  await invoices.line(identity, draft.id, first!.id, { description: "uno corregido", quantity: "2", unit: "kg", unitPrice: "1", taxRate: "4" });
  assert.deepEqual((await invoices.get(identity, draft.id)).lines.map((line) => line.description), ["uno corregido", "tres", "cuatro"]);
});

test("una línea por bolsas admite envases con decimales (7 × 2,2 kg)", async () => {
  const bagProduct = await withTenantTransaction(api.pool, identity, async (client) => (await client.query<{ id: string }>(
    `insert into products(company_id,name,sku,unit,sale_price,tax_rate,package_kind,package_label,units_per_package)
     values($1,'Bolsa decimal','TEST-BAG-22','kg',1.5,4,'bag','bolsas',2.2) returning id`, [identity.companyId])).rows[0]!.id);
  const draft = await invoices.create(identity, { contactId: customerId, series: "BOLSAS", issueDate: "2026-07-15" });
  const after = await invoices.line(identity, draft.id, undefined, { productId: bagProduct, quantity: "1", packageQuantity: "7" });
  assert.equal(after!.lines[0]!.quantity, "15.4000");
});

test("cancelar o borrar un albarán cobrado retira su ingreso de Cuentas", async () => {
  const active = async (concept: string) => withTenantTransaction(api.pool, identity, async (client) => (await client.query<{ n: number }>(
    "select count(*)::int n from shared_ledger_entries where deleted_at is null and concept like $1", [concept])).rows[0]!.n);
  for (const [series, action] of [["CANCOB", "cancel"], ["DELCOB", "delete"]] as const) {
    const draft = await delivery.create(identity, { contactId: customerId, series, issueDate: "2025-01-15" });
    await delivery.addLine(identity, draft!.id, { description: "Prueba", quantity: series === "CANCOB" ? "311" : "317", unit: "kg", unitPrice: "1", taxRate: "4" });
    const note = (await delivery.issue(identity, draft!.id))!;
    await delivery.setPaid(identity, note.id, { paid: true, side: "side_a" });
    const amount = series === "CANCOB" ? 311 : 317;
    const count = () => withTenantTransaction(api.pool, identity, async (client) => (await client.query<{ n: number }>(
      "select count(*)::int n from shared_ledger_entries where deleted_at is null and amount=$1", [amount])).rows[0]!.n);
    assert.equal(await count(), 1);
    await delivery[action](identity, note.id);
    assert.equal(await count(), 0, `${action} deja el ingreso huérfano`);
  }
  void active;
});
