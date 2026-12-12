// Prueba del lector de facturas sin Apps Script: node --test apps-script/gonsol-drive-organizer/test/organizer.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const dir = path.join(__dirname, "..");
const code = fs.readFileSync(path.join(dir, "Code.gs"), "utf8") + "\n" + fs.readFileSync(path.join(dir, "ClaudeLoop.gs"), "utf8") + "\n" + fs.readFileSync(path.join(dir, "Reorganizar.gs"), "utf8") + "\n" + fs.readFileSync(path.join(dir, "Inversiones.gs"), "utf8");
const pad = (n) => String(n).padStart(2, "0");
const context = vm.createContext({
  console: { log() {}, error() {} },
  MimeType: {},
  SpreadsheetApp: { openById() { throw new Error("sin hoja"); } },
  DriveApp: {},
  GmailApp: {},
  ContentService: {},
  Logger: { log() {} },
  Utilities: { formatDate: (d, tz, f) => (f === "yyyy-MM-dd" ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`) },
});
vm.runInContext(code + "\nthis.api = { sanitizeInvoiceNumber_, isDuplicateInvoice_, rememberInvoice_, normalizeDateKey_, extractPurchaseInvoiceData_, solveAmounts_, validNif_, isOwnNif_, parseGestoriaResultEmail_, classifyRootFile_, classifyBusinessLooseFile_, buildInvestmentRows_, investmentSummaryText_, extractDriveId_ };", context);
const api = context.api;
const read = (text, name) => api.extractPurchaseInvoiceData_(text, name);

const SALCEDO_1 = `PATATAS SALCEDO, S.L.\n\nCAMINO DE LA GOLETA 63 04007 ALMERAERIA) C.1.F.: 804365285\n\nORIGINAL\n\nFACTURA\n\n02/060891\n\nCLIENTE\n\n01847\n\nPATATAS 15K\n\nGONZALEZ CABRERA IRENE\n\n018470453139730\n\nFECHA\n\n04-11-2026\n\n10,00\n\n150,00\n\n250,00\n\n0,7000\n\n5,00\n\nVTA\n\nBASE\n\n100,96\n\nIVA REC 4,00\n\nDTO\n\nTARJETA\n\n4,04\n\nTOTAL\n\n105,00\n\n105,00`;
const SALCEDO_2 = `PATATAS SALCEDO, S. L. CAMINO DE LA GOLETA 63 04007 ALMERIA (ALMERIA) C.T.F.: B04368288\n\nGONZALEZ CABRERA IRENE\n\n01847- 045313973U\n\nORIGINAL\n\nFACTURA\n\n02/065075\n\nFECHA\n\n25-11-2026\n\nPATATAS 15K\n\n450,00\n\n0,6800\n\n306,00\n\nBASE\n\n294,23\n\n8 IVA REC 4,00\n\n11,77\n\nTOTAL\n\n306,00\n\n306,00`;

test("Salcedo: proveedor, NIF, numero, fecha e importes aunque el OCR lea mal el NIF", () => {
  const first = read(SALCEDO_1, "scan.pdf");
  assert.deepEqual([first.provider, first.nif, first.invoiceNumber, first.dateText, first.base, first.ivaPercent, first.ivaAmount, first.total],
    ["PATATAS SALCEDO, S.L.", "B04368288", "02/060891", "2026-11-04", 100.96, 4, 4.04, 105]);
  const second = read(SALCEDO_2, "scan.pdf");
  assert.deepEqual([second.invoiceNumber, second.dateText, second.base, second.ivaAmount, second.total], ["02/065075", "2026-11-25", 294.23, 11.77, 306]);
  assert.ok(first.supplierKnown && first.amountsCoherent && !first.isCredit);
});

test("GAYCA sigue leyendose igual", () => {
  const d = read("FRUTAS Y PATATAS GAYCA, S.A.\nA04037677\nFACTURA FV006-000002619\nFecha 28/10/2026\nBase 90,00\nIVA 4% 3,60\nTOTAL FACTURA 93,60", "FV.pdf");
  assert.deepEqual([d.provider, d.invoiceNumber, d.total, d.ivaAmount], ["FRUTAS Y PATATAS GAYCA, S.A.", "FV006-000002619", 93.6, 3.6]);
});

test("una devolucion o un proveedor desconocido no se dan por buenos", () => {
  const credit = read("FACTURA DE DEVOLUCIÓN FD0018-003-14-03/0000163\nOriginal\nOBRAMAT\nBRICOLAJE BRICOMAN, S.L.U. C.I.F. B-84406289\n11 Noviembre 2026\n9.36\n1.97\n-11.33", "x.pdf");
  assert.equal(credit.isCredit, true, "una devolucion siempre se deja para revisar, aunque el proveedor sea conocido");
  const unknown = read("TALLERES PEPE S.L.\nFactura 123\nFecha 01/11/2026\nBase 100,00 IVA 21% 21,00 Total 121,00", "x.pdf");
  assert.equal(unknown.supplierKnown, false);
  assert.equal(unknown.nif, "", "una fecha no es un NIF");
});

test("validacion de NIF/CIF: acepta los reales y rechaza lecturas del OCR", () => {
  for (const nif of ["B04368288", "A04037677", "B04854154", "B42743211", "B85049435", "B84406289", "45313973V"]) assert.equal(api.validNif_(nif), true, nif);
  for (const nif of ["A6304007A", "D00180031", "A01112026"]) assert.equal(api.validNif_(nif), false, nif);
  assert.equal(api.isOwnNif_("045313973U"), true, "el NIF propio mal leido sigue siendo el propio");
});

test("solveAmounts: base + IVA = total con el IVA impreso", () => {
  assert.deepEqual({ ...api.solveAmounts_("Base 52,25 IVA 10,97 Total 63,22", "") }, { base: 52.25, ivaPercent: 21, ivaAmount: 10.97, total: 63.22 });
  assert.equal(api.solveAmounts_("Total 105,00 y 2,50", ""), null);
});

test("una fecha nunca se acepta como numero de factura", () => {
  for (const d of ["25-07-26", "24/07/2026", "2026-07-24", "12-03-97"]) assert.equal(api.sanitizeInvoiceNumber_(d), "");
  assert.equal(api.sanitizeInvoiceNumber_("26006812"), "26006812");
  assert.equal(api.sanitizeInvoiceNumber_("FV006-00001774"), "FV006-00001774");
  assert.equal(api.sanitizeInvoiceNumber_("02/060891"), "02/060891");
});

test("duplicados: misma factura con numero real y con fecha-como-numero", () => {
  const idx = {};
  api.rememberInvoice_(idx, "FRUTAS Y PATATAS GAYCA, S.A.", "25-07-26", "25/07/2026", 29.12);
  // llega la copia buena con numero real: choca con la fila vieja sin numero fiable
  assert.ok(api.isDuplicateInvoice_(idx, "FRUTAS Y PATATAS GAYCA, S.A.", "FV006-00001774", "2026-07-25", 29.12));
  const idx2 = {};
  api.rememberInvoice_(idx2, "J. EXPÓSITO", "26006812", "2026-07-25", 29.12);
  // sin numero fiable: basta mismo proveedor, dia e importe
  assert.ok(api.isDuplicateInvoice_(idx2, "J. EXPÓSITO", "", "2026-07-25", 29.12));
  // dos facturas distintas con numero real el mismo dia e importe NO son duplicado
  assert.ok(!api.isDuplicateInvoice_(idx2, "J. EXPÓSITO", "26006999", "2026-07-25", 29.12));
  // otro dia o importe: no
  assert.ok(!api.isDuplicateInvoice_(idx2, "J. EXPÓSITO", "", "2026-07-26", 29.12));
  assert.ok(!api.isDuplicateInvoice_(idx2, "J. EXPÓSITO", "", "2026-07-25", 30));
});

test("Obramat es proveedor conocido y Salcedo se paga con tarjeta; la factura subida se da por pagada", () => {
  const obramat = read("FACTURA F0018-003-07-07/0003042 Original 30 Noviembre 2026 OBRAMAT ALMERIA IRENE GONZALEZ PATA RED 2 3.83 21% 4.63 9.26 PAGOS REALIZADOS 30/11/2026 Tarjeta Bancaria BB 9.26 TASA 21% TOTAL BI 7.65 TOTAL IVA 1.61 TOTAL 9.26 EUR BRICOLAJE BRICOMAN, S.L.U. C.I.F. B-84406289", "scan.pdf");
  assert.deepEqual([obramat.supplierKnown, obramat.provider, obramat.nif, obramat.invoiceNumber, obramat.category, obramat.base, obramat.ivaAmount, obramat.total, obramat.status, obramat.paymentMethod],
    [true, "BRICOLAJE BRICOMAN, S.L.U. (OBRAMAT)", "B84406289", "F0018-003-07-07/0003042", "Material auxiliar", 7.65, 1.61, 9.26, "pagado", "Tarjeta"]);
  const salcedo = read("PATATAS SALCEDO, S.L. CAMINO DE LA GOLETA 63 C.I.F.: B04368288 FACTURA 02/067431 FECHA 09-12-2026 PATATAS 15K 360,00 0,6700 241,20 BASE 231,92 IVA 4,00 9,28 TOTAL 241,20", "scan.pdf");
  assert.deepEqual([salcedo.invoiceNumber, salcedo.total, salcedo.status, salcedo.paymentMethod], ["02/067431", 241.2, "pagado", "Tarjeta"]);
});

test("correo de resultados de la gestoria: modelo 130 a ingresar y 303 negativo", () => {
  const body = "Le informamos del resultado de los calculos de los impuestos\ncorrespondientes al 3T2026:\n\n   -\n\n   Modelo 303 (IVA): Resultado *negativo, *sólo presentar\n   -\n\n   Modelo 130 (IRPF): Resultado a ingresar de 889,77€\n";
  const parsed = api.parseGestoriaResultEmail_("URGENTE HOY - ÚLTIMO DÍA PRESENTACIÓN - RESULTADOS 3T2026", body);
  assert.equal(parsed.year, 2026);
  assert.equal(parsed.quarter, 3);
  const m130 = parsed.models.find((m) => m.model === "130");
  const m303 = parsed.models.find((m) => m.model === "303");
  assert.equal(m130.amount, 889.77);
  assert.equal(m303.amount, 0);
  assert.equal(api.parseGestoriaResultEmail_("hola", "nada"), null);
});

test("correo de resultados 1T: importe con cifra y fecha de domiciliación", () => {
  const body = "correspondientes al 1T2026:\n   Modelo 303 (IVA): Resultado negativo, solo se requiere presentación.\n   Modelo 130 (IRPF): Resultado a ingresar de 241,15€.\n";
  const parsed = api.parseGestoriaResultEmail_("RESULTADOS 1T2026", body);
  assert.equal(parsed.models.find((m) => m.model === "130").amount, 241.15);
});

test("reorden de Drive: lo suelto del negocio va a NEGOCIO y lo demas a PERSONAL", () => {
  const area = (name) => api.classifyRootFile_(name).area;
  assert.equal(area("factura-FAC_2026-169.pdf"), "NEGOCIO");
  assert.equal(area("INVOICE_INV76_07Jul2026_2007PM.pdf"), "NEGOCIO");
  assert.equal(area("COMPRAS_05_MAYO.zip"), "NEGOCIO");
  assert.equal(area("FV006-000001767-24072026.pdf"), "NEGOCIO");
  assert.equal(area("Clientes y precios margen y reparto entre socios"), "NEGOCIO");
  assert.equal(area("Finanzas familiares Nando"), "PERSONAL");
  assert.equal(area("msgstore.db.crypt14"), "PERSONAL");
  assert.equal(area("3534E6C8-7C3B-4F0F-826D-CE0F29023202.jpg"), "PERSONAL");
  assert.equal(area("Último análisis: 9 oct 2026, 13:39:08.pdf"), "PERSONAL");
  assert.equal(api.classifyRootFile_("COMPRAS_05_MAYO.zip").sub, "02_COMPRAS");
});

test("reorden de Drive: backups y sueltos salen del primer nivel de NEGOCIO sin tocar el registro maestro", () => {
  assert.equal(api.classifyBusinessLooseFile_("Facturas correo 2026-11-24"), "90_BACKUPS_Y_REGISTROS_ANTIGUOS");
  assert.equal(api.classifyBusinessLooseFile_("BACKUP_REGISTRO_MAESTRO_2026-09-06_PRE_REPARACION_FACTUPAPA"), "90_BACKUPS_Y_REGISTROS_ANTIGUOS");
  assert.equal(api.classifyBusinessLooseFile_("Gonsol de la Vega - Registro maestro"), "");
  assert.equal(api.classifyBusinessLooseFile_("Gonsol Drive Organizer"), "");
  assert.equal(api.classifyBusinessLooseFile_("Frutgaycaz 25 abr 2026.pdf"), "__INBOX__");
  assert.equal(api.classifyBusinessLooseFile_("Justificante presentación.pdf"), "05_IMPUESTOS_Y_GESTORIA");
});

test("Inversiones: filtra maquinaria, conserva anos de amortizacion y notas, y agrupa por trimestre", () => {
  const reg = (num, prov, cat, base, iva, tot, tri, notas) => { const r = new Array(22).fill(""); r[0] = "2026-10-23"; r[2] = "COMPRA"; r[4] = num; r[5] = prov; r[7] = "Peladora"; r[8] = cat; r[9] = base; r[11] = iva; r[12] = tot; r[13] = "Pagado"; r[16] = tri; r[17] = 2026; r[18] = "https://drive.google.com/file/d/ABCDEFGHIJKLMNOPQRS/view"; r[19] = "f.pdf"; r[21] = notas; return r; };
  const existing = [["", "00001931", "Melero", "", 0, 0, 0, "", "", "", "", 10, "", "nota mia"]];
  const out = api.buildInvestmentRows_([reg("00001931", "Melero", "Inversi\u00f3n maquinaria", 3210, 674.1, 3884.1, "T4", "x"), reg("A1", "Gayca", "Mercader\u00eda", 10, 0.4, 10.4, "T4", ""), reg("00002114", "Melero", "Maquinaria / recambios", 156, 32.76, 188.76, "T4", "recambios")], existing, (d) => "d");
  assert.equal(out.length, 2);
  assert.equal(out[0].row[11], 10);
  assert.equal(out[0].row[13], "nota mia");
  assert.equal(out[1].row[13], "recambios");
  assert.equal(out[0].quarter, 4);
  assert.equal(api.extractDriveId_("https://drive.google.com/file/d/1Vw8ea_0WAv6j9YxxoydqbDhwlEKK1FVa/view?usp=drivesdk"), "1Vw8ea_0WAv6j9YxxoydqbDhwlEKK1FVa");
  assert.match(api.investmentSummaryText_(out, 2026, 4), /TOTAL BASE 3366,00/);
});
