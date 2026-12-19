import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { bootstrapInitialAccount } from "../../src/auth/bootstrap.js";
import { createDatabaseProbe, withTenantTransaction, type Database } from "../../src/database/client.js";

const databaseUrl = process.env.DATABASE_URL;
const adminUrl = process.env.DATABASE_ADMIN_URL;
let api: Database;
let admin: Database;
let companyId = "";
let userId = "";

before(async () => {
  assert.ok(databaseUrl && adminUrl);
  admin = createDatabaseProbe(adminUrl);
  api = createDatabaseProbe(databaseUrl);
  await admin.pool.query("truncate table audit_events, users, companies cascade");
  await bootstrapInitialAccount(admin.pool, {
    companyName: "Empresa papelera",
    email: "trash-owner@example.test",
    displayName: "Titular",
    password: "trash-integration-password",
  });
  const row = await admin.pool.query<{ companyId: string; userId: string }>(
    `select m.company_id "companyId", m.user_id "userId" from memberships m join users u on u.id=m.user_id where u.email='trash-owner@example.test'`,
  );
  companyId = row.rows[0]!.companyId;
  userId = row.rows[0]!.userId;
});

after(async () => {
  await api.pool.end();
  await admin.pool.end();
});

test("borrar un contacto lo copia a la papelera con quién y cuándo", async () => {
  const id = await withTenantTransaction(api.pool, { companyId, userId }, async (client) => {
    const created = await client.query<{ id: string }>(
      `insert into contacts (company_id, kind, legal_name) values ($1, 'customer', 'Bar Papelera') returning id`,
      [companyId],
    );
    await client.query("delete from contacts where id = $1", [created.rows[0]!.id]);
    return created.rows[0]!.id;
  });
  const archived = await admin.pool.query(
    `select table_name, row_id, row_data ->> 'legal_name' name, deleted_by::text from deleted_records where row_id = $1`,
    [id],
  );
  assert.equal(archived.rowCount, 1);
  assert.equal(archived.rows[0].table_name, "contacts");
  assert.equal(archived.rows[0].name, "Bar Papelera");
  assert.equal(archived.rows[0].deleted_by, userId);
});

test("la API puede leer su papelera pero no escribirla, modificarla ni vaciarla", async () => {
  await withTenantTransaction(api.pool, { companyId, userId }, async (client) => {
    const visible = await client.query("select count(*)::int n from deleted_records");
    assert.ok(visible.rows[0].n >= 1);
  });
  for (const sql of [
    `insert into deleted_records (company_id, table_name, row_data) values ('${companyId}', 'x', '{}')`,
    "update deleted_records set table_name = 'x'",
    "delete from deleted_records",
  ]) {
    await assert.rejects(
      withTenantTransaction(api.pool, { companyId, userId }, (client) => client.query(sql)),
      /permission denied/i,
      sql,
    );
  }
});

test("otra empresa no ve la papelera ajena", async () => {
  const other = "00000000-0000-4000-8000-000000000001";
  await withTenantTransaction(api.pool, { companyId: other, userId }, async (client) => {
    const visible = await client.query("select count(*)::int n from deleted_records");
    assert.equal(visible.rows[0].n, 0);
  });
});
