import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { bootstrapInitialAccount } from "../../src/auth/bootstrap.js";
import type { SessionIdentity } from "../../src/auth/repository.js";
import { createDatabaseProbe, withTenantTransaction, type Database } from "../../src/database/client.js";
import { loadRegistrySyncTargets } from "../../src/finance/registry-auto-sync.js";
import { FinanceService } from "../../src/finance/service.js";

const databaseUrl = process.env.DATABASE_URL;
const adminUrl = process.env.DATABASE_ADMIN_URL;
let api: Database;
let admin: Database;
let owner: SessionIdentity;
let finance: FinanceService;
const realFetch = globalThis.fetch;

const header = "Fecha,Registro,Tipo,Doc,Número,Proveedor,NIF,Concepto,Categoría,Base,IVA %,IVA,Total,Pago";
function line(cells: Record<number, string>): string {
  const row = Array.from({ length: 22 }, () => "");
  for (const [index, value] of Object.entries(cells)) row[Number(index)] = value;
  return row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(",");
}
const registry = [
  header,
  // 1) revisada y completa -> confirmada y pagada
  line({ 0: "2026-10-28", 1: "2026-10-30", 2: "compra", 4: "006/0002.619", 5: "FRUTAS Y PATATAS GAYCA, S.A.", 6: "A04037677", 7: "PATATAS AGRIA", 9: "90", 10: "4%", 11: "3,6", 12: "93,6", 13: "pagado", 18: "https://drive.google.com/file/d/AAA111/view", 20: "sí" }),
  // 2) sin revisar -> borrador
  line({ 0: "2026-10-26", 2: "compra", 4: "26F02369", 5: "HIGIENLAB 2020 S.L.", 6: "B42743211", 7: "ENVASES", 9: "52,25", 10: "21%", 11: "10,97", 12: "63,22", 13: "pendiente", 18: "https://drive.google.com/file/d/BBB222/view", 20: "no" }),
  // 3) datos dudosos del lector («EMITIDA» / «Original») -> borrador aunque esté marcada «sí»
  line({ 0: "2026-11-11", 2: "compra", 4: "EMITIDA", 5: "Original", 6: "D00180031", 7: "ENVASES", 9: "66,39", 10: "21%", 11: "13,94", 12: "80,33", 13: "pagado", 18: "https://drive.google.com/file/d/CCC333/view", 20: "sí" }),
  // 4) exportada por la propia app -> se ignora
  line({ 0: "2026-04-01", 2: "Compra", 4: "FV006-00000709", 5: "FRUTAS Y PATATAS GAYCA, S.A.", 6: "A04037677", 9: "105,00 €", 11: "4,20 €", 12: "109,20 €", 20: "Generado automáticamente desde FactuPapa Next" }),
  // 5) incompleta (falta el total) -> se avisa
  line({ 0: "2026-11-04", 2: "compra", 4: "02/060891", 5: "PATATAS SALCEDO, S. L.", 6: "A6304007A", 9: "100,96", 11: "4", 12: "", 20: "no" }),
  // venta: no es una compra
  line({ 0: "2026-10-21", 2: "Venta", 4: "FAC-168/2026", 5: "INVERSIONES ROYAL FOOD S.L.U.", 9: "196,845", 11: "7,8738", 12: "204,7188" }),
].join("\n");

before(async () => {
  assert.ok(databaseUrl && adminUrl);
  admin = createDatabaseProbe(adminUrl);
  api = createDatabaseProbe(databaseUrl);
  await admin.pool.query("truncate table audit_events, users, companies cascade");
  await bootstrapInitialAccount(admin.pool, { companyName: "Empresa registro", email: "registry-owner@example.test", displayName: "Titular", password: "registry-integration-password" });
  const row = await admin.pool.query<{ companyId: string; userId: string }>(
    `select m.company_id "companyId", m.user_id "userId" from memberships m join users u on u.id=m.user_id where u.email='registry-owner@example.test'`,
  );
  owner = { ...row.rows[0]!, familyId: "00000000-0000-4000-8000-0000000000ee", email: "registry-owner@example.test", displayName: "Titular", companyName: "Empresa registro", role: "owner" };
  finance = new FinanceService(api.pool, undefined, undefined, { url: "https://registry.example.test/export.csv" });
  globalThis.fetch = (async () => new Response(registry, { status: 200, headers: { "content-type": "text/csv" } })) as typeof fetch;
});

after(async () => {
  globalThis.fetch = realFetch;
  await api.pool.end();
  await admin.pool.end();
});

test("el servidor encuentra a qué empresa y con qué propietario importar", async () => {
  const targets = await loadRegistrySyncTargets(api.pool);
  assert.equal(targets.length, 1);
  assert.equal(targets[0]!.companyId, owner.companyId);
  assert.equal(targets[0]!.userId, owner.userId);
});

test("importa confirmadas, borradores y dudosas; ignora lo exportado por la app y avisa de las incompletas", async () => {
  const result = await finance.syncPurchaseRegistry(owner);
  assert.equal(result.fetched, 5, "5 compras en el registro");
  assert.equal(result.imported, 3);
  assert.equal(result.drafts, 2, "la sin revisar y la dudosa quedan en borrador");
  assert.equal(result.paid, 1);
  assert.equal(result.skipped, 2, "la exportada por la app y la incompleta");
  assert.deepEqual(result.incomplete, [{ invoice: "02/060891", supplier: "PATATAS SALCEDO, S. L." }]);
  const rows = await admin.pool.query<{ n: string; status: string; notes: string }>(
    "select supplier_invoice_number n, status, notes from purchase_invoices order by supplier_invoice_number",
  );
  const byNumber = new Map(rows.rows.map((r) => [r.n, r]));
  assert.equal(byNumber.get("006/0002.619")?.status, "confirmed");
  assert.equal(byNumber.get("26F02369")?.status, "draft");
  assert.equal(byNumber.get("EMITIDA")?.status, "draft");
  assert.match(byNumber.get("EMITIDA")!.notes, /Revisar/);
  assert.equal(byNumber.has("FV006-00000709"), false);
});

test("una segunda importación no duplica nada", async () => {
  const again = await finance.syncPurchaseRegistry(owner);
  assert.equal(again.imported, 0);
  assert.equal(again.drafts, 0);
  const count = await admin.pool.query<{ n: number }>("select count(*)::int n from purchase_invoices");
  assert.equal(count.rows[0]!.n, 3);
});

test("el estado recuerda el resultado de la última importación automática", async () => {
  assert.equal(finance.purchaseRegistryStatus().lastAutoSync, null);
  finance.recordAutoSync({ fetched: 5, imported: 3, skipped: 2, drafts: 2, paid: 1, incomplete: [{ invoice: "x", supplier: "y" }] });
  const status = finance.purchaseRegistryStatus();
  assert.equal(status.configured, true);
  assert.equal(status.lastAutoSync?.ok, true);
  assert.equal(status.lastAutoSync?.imported, 3);
  assert.equal(status.lastAutoSync?.incomplete, 1);
  finance.recordAutoSync({ error: "hoja no disponible" });
  assert.equal(finance.purchaseRegistryStatus().lastAutoSync?.ok, false);
});

test("una compra apuntada a mano sin número se completa con la factura real en vez de duplicarse", async () => {
  const ids = await withTenantTransaction(api.pool, owner, async (client) => {
    const supplier = (await client.query<{ id: string }>(
      `insert into contacts(company_id,kind,legal_name,tax_id,address) values($1,'supplier','Patatas salcedo','B04368288','{}') returning id`,
      [owner.companyId],
    )).rows[0]!.id;
    const make = async (date: string, total: string, lines: number) => {
      const purchase = (await client.query<{ id: string }>(
        `insert into purchase_invoices(company_id,supplier_id,supplier_legal_name,supplier_tax_id,supplier_tax_identity_key,issue_date,category,subtotal,tax_total,total,created_by_user_id)
         values($1,$2,'Patatas salcedo','B04368288','B04368288',$3,'mercancia',$4,0,$4,$5) returning id`,
        [owner.companyId, supplier, date, total, owner.userId],
      )).rows[0]!.id;
      for (let n = 1; n <= lines; n += 1) {
        await client.query(
          `insert into purchase_invoice_lines(company_id,purchase_invoice_id,description,quantity,unit,unit_cost,tax_rate,line_subtotal,line_tax,line_total,position)
           values($1,$2,'10 sacos',150,'kg',$3::numeric/150/$4,0,$3::numeric/$4,0,$3::numeric/$4,$5)`,
          [owner.companyId, purchase, total, lines, n],
        );
      }
      return purchase;
    };
    return { single: await make("2026-11-04", "105", 1), multi: await make("2026-11-09", "251.25", 2) };
  });
  const adoptRegistry = [
    header,
    line({ 0: "2026-11-04", 2: "compra", 4: "02/060891", 5: "PATATAS SALCEDO, S.L.", 6: "B04368288", 7: "PATATAS AGRIA", 8: "Materia prima", 9: "100,96", 10: "4%", 11: "4,04", 12: "105", 13: "pagado", 18: "https://drive.google.com/file/d/SAL001/view", 19: "salcedo-060891.pdf", 20: "sí" }),
    line({ 0: "2026-11-09", 2: "compra", 4: "02/061500", 5: "PATATAS SALCEDO, S.L.", 6: "B04368288", 7: "PATATAS AGRIA", 9: "241,59", 10: "4%", 11: "9,66", 12: "251,25", 13: "pagado", 18: "https://drive.google.com/file/d/SAL002/view", 20: "sí" }),
  ].join("\n");
  globalThis.fetch = (async () => new Response(adoptRegistry, { status: 200, headers: { "content-type": "text/csv" } })) as typeof fetch;
  try {
    await finance.syncPurchaseRegistry(owner);
    const rows = await withTenantTransaction(api.pool, owner, async (client) => ({
      all: (await client.query("select count(*)::int n from purchase_invoices where supplier_tax_id='B04368288'")).rows[0].n as number,
      single: (await client.query("select status,supplier_invoice_number number,subtotal::float8 subtotal,tax_total::float8 tax,total::float8 total,source_registry_filename file from purchase_invoices where id=$1", [ids.single])).rows[0],
      line: (await client.query("select quantity::float8 quantity,tax_rate::float8 rate,line_subtotal::float8 subtotal,line_tax::float8 tax from purchase_invoice_lines where purchase_invoice_id=$1", [ids.single])).rows[0],
      multi: (await client.query("select status,supplier_invoice_number number from purchase_invoices where id=$1", [ids.multi])).rows[0],
    }));
    assert.equal(rows.single.status, "confirmed");
    assert.equal(rows.single.number, "02/060891");
    assert.deepEqual([rows.single.subtotal, rows.single.tax, rows.single.total], [100.96, 4.04, 105]);
    assert.deepEqual([rows.line.quantity, rows.line.rate, rows.line.subtotal, rows.line.tax], [150, 4, 100.96, 4.04], "los kilos no cambian: el stock sigue igual");
    assert.equal(rows.single.file, "salcedo-060891.pdf");
    // La compra con dos líneas no se toca (y la factura tampoco se duplica).
    assert.equal(rows.multi.status, "draft");
    assert.equal(rows.multi.number, null);
    assert.equal(rows.all, 2, "no se crean compras duplicadas");
    // Una segunda importación no cambia nada.
    const again = await finance.syncPurchaseRegistry(owner);
    assert.equal(again.imported, 0);
  } finally {
    globalThis.fetch = (async () => new Response(registry, { status: 200, headers: { "content-type": "text/csv" } })) as typeof fetch;
  }
});

test("una compra manual ya confirmada (sin número) no se duplica con la factura real", async () => {
  const id = await withTenantTransaction(api.pool, owner, async (client) => {
    const supplier = (await client.query<{ id: string }>(
      `insert into contacts(company_id,kind,legal_name,tax_id,address) values($1,'supplier','Proveedor manual','B84406289','{}') returning id`,
      [owner.companyId],
    )).rows[0]!.id;
    const purchase = (await client.query<{ id: string }>(
      `insert into purchase_invoices(company_id,supplier_id,supplier_legal_name,supplier_tax_id,supplier_tax_identity_key,issue_date,category,subtotal,tax_total,total,created_by_user_id,status,confirmed_at)
       values($1,$2,'Proveedor manual','B84406289','B84406289','2026-11-20','mercancia',100,0,100,$3,'confirmed',now()) returning id`,
      [owner.companyId, supplier, owner.userId],
    )).rows[0]!.id;
    return purchase;
  });
  const confirmedRegistry = [
    header,
    line({ 0: "2026-11-20", 2: "compra", 4: "F-77", 5: "PROVEEDOR MANUAL, S.L.", 6: "B84406289", 7: "MATERIAL", 9: "96,15", 10: "4%", 11: "3,85", 12: "100", 13: "pagado", 18: "https://drive.google.com/file/d/MAN001/view", 20: "sí" }),
  ].join("\n");
  globalThis.fetch = (async () => new Response(confirmedRegistry, { status: 200, headers: { "content-type": "text/csv" } })) as typeof fetch;
  try {
    const result = await finance.syncPurchaseRegistry(owner);
    assert.equal(result.imported, 0, "no se crea una segunda compra");
    const rows = await withTenantTransaction(api.pool, owner, async (client) =>
      (await client.query("select count(*)::int n from purchase_invoices where supplier_tax_id='B84406289' and deleted_at is null")).rows[0].n as number);
    assert.equal(rows, 1);
    const manual = await withTenantTransaction(api.pool, owner, async (client) =>
      (await client.query("select status,total::float8 total from purchase_invoices where id=$1", [id])).rows[0]);
    assert.deepEqual([manual.status, manual.total], ["confirmed", 100]);
  } finally {
    globalThis.fetch = (async () => new Response(registry, { status: 200, headers: { "content-type": "text/csv" } })) as typeof fetch;
  }
});

test("dos importaciones a la vez no duplican compras y la base de datos lo impide", async () => {
  const concurrentRegistry = [
    header,
    line({ 0: "2026-11-21", 2: "compra", 4: "C-1", 5: "CONCURRENTE UNO, S.L.", 6: "B12345674", 7: "A", 9: "10", 10: "21%", 11: "2,1", 12: "12,1", 13: "pagado", 18: "https://drive.google.com/file/d/CON001/view", 20: "sí" }),
    line({ 0: "2026-11-22", 2: "compra", 4: "C-2", 5: "CONCURRENTE DOS, S.L.", 6: "B12345674", 7: "B", 9: "20", 10: "21%", 11: "4,2", 12: "24,2", 13: "pagado", 18: "https://drive.google.com/file/d/CON002/view", 20: "sí" }),
  ].join("\n");
  globalThis.fetch = (async () => new Response(concurrentRegistry, { status: 200, headers: { "content-type": "text/csv" } })) as typeof fetch;
  try {
    await Promise.all([finance.syncPurchaseRegistry(owner), finance.syncPurchaseRegistry(owner), finance.syncPurchaseRegistry(owner)]);
    const count = async () =>
      withTenantTransaction(api.pool, owner, async (client) =>
        (await client.query("select count(*)::int n from purchase_invoices where source_registry_key in ('CON001','CON002') and deleted_at is null")).rows[0].n as number);
    assert.equal(await count(), 2, "una compra por factura aunque se importe a la vez");
    // Aunque algo fallara, la base de datos no admite dos compras activas con la misma clave de origen.
    await assert.rejects(
      withTenantTransaction(api.pool, owner, async (client) => {
        await client.query(
          `insert into purchase_invoices(company_id,supplier_legal_name,issue_date,category,subtotal,tax_total,total,created_by_user_id,source_registry_key)
           values($1,'X','2026-11-21','mercancia',1,0,1,$2,'CON001')`,
          [owner.companyId, owner.userId],
        );
      }),
      /purchase_invoices_registry_unique_idx/,
    );
  } finally {
    globalThis.fetch = (async () => new Response(registry, { status: 200, headers: { "content-type": "text/csv" } })) as typeof fetch;
  }
});

test("la compra manual confirmada se reconoce por el NIF aunque el proveedor sea otro contacto", async () => {
  await withTenantTransaction(api.pool, owner, async (client) => {
    const supplier = (await client.query<{ id: string }>(
      `insert into contacts(company_id,kind,legal_name,tax_id,address) values($1,'supplier','Taller manual','B98765432','{}') returning id`,
      [owner.companyId],
    )).rows[0]!.id;
    await client.query(
      `insert into purchase_invoices(company_id,supplier_id,supplier_legal_name,supplier_tax_id,supplier_tax_identity_key,issue_date,category,subtotal,tax_total,total,created_by_user_id,status,confirmed_at)
       values($1,$2,'Taller manual','B98765432','B98765432','2026-11-23','mercancia',50,0,50,$3,'confirmed',now())`,
      [owner.companyId, supplier, owner.userId],
    );
  });
  const twinRegistry = [
    header,
    line({ 0: "2026-11-23", 2: "compra", 4: "T-9", 5: "TALLER MANUAL, S.L. (OTRO NOMBRE)", 6: "B98765432", 7: "TALLER", 9: "48,08", 10: "4%", 11: "1,92", 12: "50", 13: "pagado", 18: "https://drive.google.com/file/d/TWN001/view", 20: "sí" }),
  ].join("\n");
  globalThis.fetch = (async () => new Response(twinRegistry, { status: 200, headers: { "content-type": "text/csv" } })) as typeof fetch;
  try {
    const result = await finance.syncPurchaseRegistry(owner);
    assert.equal(result.imported, 0);
    const n = await withTenantTransaction(api.pool, owner, async (client) =>
      (await client.query("select count(*)::int n from purchase_invoices where supplier_tax_id='B98765432' and deleted_at is null")).rows[0].n as number);
    assert.equal(n, 1);
  } finally {
    globalThis.fetch = (async () => new Response(registry, { status: 200, headers: { "content-type": "text/csv" } })) as typeof fetch;
  }
});

test("la misma factura leída dos veces (una con la fecha como número) cuenta una sola vez", async () => {
  const doubled = [
    header,
    line({ 0: "2026-07-25", 2: "compra", 4: "26006812", 5: "DOBLE LECTURA, S.L.", 6: "B12345674", 7: "A", 9: "28", 10: "4%", 11: "1,12", 12: "29,12", 13: "pagado", 18: "https://drive.google.com/file/d/DBL001/view", 20: "sí" }),
    line({ 0: "2026-07-25", 2: "compra", 4: "25-07-26", 5: "DOBLE LECTURA, S.L.", 6: "B12345674", 7: "A", 9: "28", 10: "4%", 11: "1,12", 12: "29,12", 13: "pagado", 18: "https://drive.google.com/file/d/DBL002/view", 20: "sí" }),
  ].join("\n");
  globalThis.fetch = (async () => new Response(doubled, { status: 200, headers: { "content-type": "text/csv" } })) as typeof fetch;
  try {
    await finance.syncPurchaseRegistry(owner);
    const n = await withTenantTransaction(api.pool, owner, async (client) =>
      (await client.query("select count(*)::int n from purchase_invoices where source_registry_key in ('DBL001','DBL002') and deleted_at is null")).rows[0].n as number);
    assert.equal(n, 1);
  } finally {
    globalThis.fetch = (async () => new Response(registry, { status: 200, headers: { "content-type": "text/csv" } })) as typeof fetch;
  }
});

test("los resultados de la gestoría del Registro (filas IMPUESTO) llenan Gestoría sin pisar lo ya presentado", async () => {
  const taxRegistry = [
    header,
    line({ 0: "20/10/2026", 2: "IMPUESTO", 3: "Modelo 130", 4: "130-2026-3T", 5: "AEAT (Modelo 130 3T2026)", 9: "", 12: "889,77", 13: "resultado gestoria", 21: "Resultado comunicado por la gestoria: a ingresar" }),
    line({ 0: "20/10/2026", 2: "IMPUESTO", 3: "Modelo 303", 4: "303-2026-3T", 5: "AEAT (Modelo 303 3T2026)", 12: "0", 13: "resultado gestoria" }),
    line({ 0: "19/07/2026", 2: "IMPUESTO", 3: "Modelo 130", 4: "130-2026-2T", 5: "AEAT (Modelo 130 2T2026)", 12: "428,49" }),
    line({ 0: "01/01/2026", 2: "IMPUESTO", 4: "no-valido", 12: "5" }),
  ].join("\n");
  await withTenantTransaction(api.pool, owner, async (client) => {
    await client.query(
      `insert into tax_settlements(company_id,tax_model,year,quarter,estimated_amount,filed_amount,status,created_by_user_id) values($1,'130',2026,2,428.49,428.08,'filed',$2)`,
      [owner.companyId, owner.userId],
    );
  });
  globalThis.fetch = (async () => new Response(taxRegistry, { status: 200, headers: { "content-type": "text/csv" } })) as typeof fetch;
  try {
    const first = await finance.syncPurchaseRegistry(owner);
    assert.equal(first.taxSettlements, 2, "3T del 130 y del 303; el 2T ya presentado no se toca");
    const rows = await withTenantTransaction(api.pool, owner, async (client) =>
      (await client.query("select tax_model m,quarter q,estimated_amount::float8 est,filed_amount::float8 filed from tax_settlements order by tax_model,quarter")).rows);
    assert.deepEqual(rows, [
      { m: "130", q: 2, est: 428.49, filed: 428.08 },
      { m: "130", q: 3, est: 889.77, filed: null },
      { m: "303", q: 3, est: 0, filed: null },
    ]);
    const second = await finance.syncPurchaseRegistry(owner);
    assert.equal(second.taxSettlements ?? 0, 0, "repetir no cambia nada");
  } finally {
    globalThis.fetch = (async () => new Response(registry, { status: 200, headers: { "content-type": "text/csv" } })) as typeof fetch;
  }
});

test("con la hoja privada se lee con la sesión de Google y no por el enlace público", async () => {
  const calls: string[] = [];
  const authorizations: string[] = [];
  const row = (cells: Record<number, string>) => {
    const values = Array.from({ length: 14 }, () => "");
    for (const [index, value] of Object.entries(cells)) values[Number(index)] = value;
    return values; // la API de Google recorta las celdas vacías finales
  };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    authorizations.push(String((init?.headers as Record<string, string> | undefined)?.authorization ?? ""));
    if (url.startsWith("https://sheets.googleapis.com/")) {
      return new Response(JSON.stringify({ values: [["Fecha", "Registro", "Tipo"], row({ 0: "2026-12-02", 2: "compra", 4: "PRIV-1", 5: "PROVEEDOR PRIVADO S.L.", 6: "B12345678", 9: "100,00", 10: "21%", 11: "21,00", 12: "121,00", 13: "sí" })] }), { status: 200 });
    }
    return new Response("no debería llamarse", { status: 500 });
  }) as typeof fetch;
  const privateFinance = new FinanceService(api.pool, undefined, undefined, { url: "https://registry.example.test/export.csv" }, {
    access: async () => ({ token: "token-de-prueba", scopes: ["https://www.googleapis.com/auth/spreadsheets"] }),
    spreadsheetId: "hoja-de-prueba",
    sheetName: "REGISTRO",
  });
  const result = await privateFinance.syncPurchaseRegistry(owner);
  assert.equal(result.imported, 1);
  assert.equal(calls.length, 1);
  assert.match(calls[0]!, /^https:\/\/sheets\.googleapis\.com\/v4\/spreadsheets\/hoja-de-prueba\/values\/REGISTRO!A%3AV\?/);
  assert.equal(authorizations[0], "Bearer token-de-prueba");
  assert.equal(privateFinance.purchaseRegistryStatus().source, "google_api");

  // Sin conexión de Google se usa el enlace de siempre.
  calls.length = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => { calls.push(String(input)); return new Response(registry, { status: 200 }); }) as typeof fetch;
  const fallback = new FinanceService(api.pool, undefined, undefined, { url: "https://registry.example.test/export.csv" }, {
    access: async () => { throw new Error("gmail_not_connected"); },
    spreadsheetId: "hoja-de-prueba",
    sheetName: "REGISTRO",
  });
  await fallback.syncPurchaseRegistry(owner);
  assert.equal(calls[0], "https://registry.example.test/export.csv");
  assert.equal(fallback.purchaseRegistryStatus().source, "url");
});
