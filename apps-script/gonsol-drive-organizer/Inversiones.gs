/**
 * Inversiones (maquinaria, bienes amortizables).
 * - Pestana INVERSIONES del Registro maestro: se reconstruye desde REGISTRO (categoria inversion/maquinaria/inmovilizado).
 *   Conserva lo que el usuario escribe en "Anos amortizacion" y "Notas" (clave: n factura + proveedor).
 * - Carpeta para la gestoria: 05_IMPUESTOS_Y_GESTORIA/INVERSIONES/<ano>_T<n> con las facturas (acceso directo si no estan ya)
 *   y un resumen de una pagina RESUMEN_INVERSIONES_<ano>_T<n>.
 * Estas filas NO entran en la app (la app las ignora); solo viven en Registro y Drive.
 * No inventa tasas de amortizacion: la columna se rellena a mano tras confirmarlo con la gestoria.
 */
const GONSOL_INVERSIONES = {
  sheetName: 'INVERSIONES',
  parentFolderId: '1inPXOmgkqNv50C-Jp5Z5IN52prDQyo7Z', // 05_IMPUESTOS_Y_GESTORIA
  folderName: 'INVERSIONES',
  headers: ['Fecha', 'Nº factura', 'Proveedor', 'Concepto', 'Base €', 'IVA €', 'Total €', 'Pago', 'Trimestre', 'Año', 'Enlace PDF',
    'Años amortización (confirmar con gestoría)', 'Amortización anual €', 'Notas'],
};

function isInvestmentCategory_(category) {
  return /inversi[oó]n|maquinaria|inmovilizado/i.test(String(category || ''));
}

function investmentKey_(invoiceNumber, provider) {
  return String(invoiceNumber || '').trim().toUpperCase() + '|' + String(provider || '').trim().toUpperCase();
}

function investmentQuarter_(row) {
  const m = /([1-4])/.exec(String(row[16] || ''));
  const year = parseInt(row[17], 10);
  return m && year ? { year: year, quarter: parseInt(m[1], 10) } : null;
}

/** Puro: convierte las filas de REGISTRO en filas de INVERSIONES conservando lo escrito a mano. */
function buildInvestmentRows_(registryValues, existingValues, formatDate) {
  const kept = {};
  (existingValues || []).forEach(function (r) {
    kept[investmentKey_(r[1], r[2])] = { years: r[11], notes: r[13] };
  });
  const out = [];
  (registryValues || []).forEach(function (r) {
    if (!isInvestmentCategory_(r[8]) || String(r[2] || '').toUpperCase() !== 'COMPRA') return;
    const q = investmentQuarter_(r);
    if (!q) return;
    const key = investmentKey_(r[4], r[5]);
    const prev = kept[key] || {};
    const date = r[0] instanceof Date ? formatDate(r[0]) : String(r[0] || '');
    out.push({
      key: key, year: q.year, quarter: q.quarter, fileName: String(r[19] || ''), link: String(r[18] || ''),
      row: [date, String(r[4] || ''), String(r[5] || ''), String(r[7] || ''), Number(r[9]) || 0, Number(r[11]) || 0, Number(r[12]) || 0,
        String(r[13] || ''), 'T' + q.quarter, q.year, String(r[18] || ''),
        prev.years === undefined ? '' : prev.years, '', prev.notes !== undefined && prev.notes !== '' ? prev.notes : String(r[21] || '')],
    });
  });
  out.sort(function (a, b) { return a.row[0] < b.row[0] ? -1 : a.row[0] > b.row[0] ? 1 : 0; });
  return out;
}

function extractDriveId_(url) {
  const m = /\/d\/([A-Za-z0-9_-]{15,})|[?&]id=([A-Za-z0-9_-]{15,})/.exec(String(url || ''));
  return m ? (m[1] || m[2]) : '';
}

function investmentSummaryText_(items, year, quarter) {
  const eur = function (n) { return Number(n).toFixed(2).replace('.', ',') + ' €'; };
  let base = 0, iva = 0, total = 0;
  const lines = items.map(function (it) {
    base += it.row[4]; iva += it.row[5]; total += it.row[6];
    return it.row[0] + ' · ' + it.row[2] + ' · Nº ' + it.row[1] + ' · ' + it.row[3] +
      '\n   Base ' + eur(it.row[4]) + ' · IVA ' + eur(it.row[5]) + ' · Total ' + eur(it.row[6]) + ' · ' + it.row[7];
  });
  return 'INVERSIONES ' + year + ' · T' + quarter + '\n' +
    'Facturas de maquinaria y bienes de inversión. No forman parte del balance diario de la app; se entregan a la gestión aparte.\n\n' +
    lines.join('\n\n') + '\n\n' +
    'TOTAL BASE ' + eur(base) + ' · IVA ' + eur(iva) + ' · TOTAL ' + eur(total) + '\n\n' +
    'Amortización: pendiente de confirmar con la gestoría (la tasa y los años los decide ella).';
}

function syncInversionesIfPossible_() {
  const L = GONSOL_INVERSIONES;
  const book = SpreadsheetApp.openById(GONSOL_CONFIG.masterSpreadsheetId);
  const registry = book.getSheetByName(GONSOL_CONFIG.registrySheetName);
  if (!registry || registry.getLastRow() < 2) return;
  const sheet = book.getSheetByName(L.sheetName) || book.insertSheet(L.sheetName);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, L.headers.length).setValues([L.headers]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  const existing = sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, L.headers.length).getValues() : [];
  const regValues = registry.getRange(2, 1, registry.getLastRow() - 1, 22).getValues();
  const tz = book.getSpreadsheetTimeZone();
  const items = buildInvestmentRows_(regValues, existing, function (d) { return Utilities.formatDate(d, tz, 'yyyy-MM-dd'); });
  if (!items.length) return;
  const rows = items.map(function (it, i) {
    const r = it.row.slice();
    r[12] = '=IF(L' + (i + 2) + '>0,E' + (i + 2) + '/L' + (i + 2) + ',"")';
    return r;
  });
  if (existing.length > rows.length) sheet.getRange(rows.length + 2, 1, existing.length - rows.length, L.headers.length).clearContent();
  sheet.getRange(2, 1, rows.length, L.headers.length).setValues(rows);
  syncInvestmentFolders_(items);
}

function syncInvestmentFolders_(items) {
  const L = GONSOL_INVERSIONES;
  const parent = DriveApp.getFolderById(L.parentFolderId);
  const rootIt = parent.getFoldersByName(L.folderName);
  const root = rootIt.hasNext() ? rootIt.next() : parent.createFolder(L.folderName);
  const groups = {};
  items.forEach(function (it) { (groups[it.year + '_T' + it.quarter] = groups[it.year + '_T' + it.quarter] || []).push(it); });
  const props = PropertiesService.getScriptProperties();
  Object.keys(groups).forEach(function (name) {
    const list = groups[name];
    const fIt = root.getFoldersByName(name);
    const folder = fIt.hasNext() ? fIt.next() : root.createFolder(name);
    list.forEach(function (it) {
      const id = extractDriveId_(it.link);
      if (!id || !it.fileName || folder.getFilesByName(it.fileName).hasNext()) return;
      try {
        folder.createShortcut(id).setName(it.fileName);
      } catch (error) {
        console.error('Inversiones: no se pudo enlazar ' + it.fileName + ': ' + error);
      }
    });
    const text = investmentSummaryText_(list, list[0].year, list[0].quarter);
    const sigKey = 'INV_SIG_' + name;
    if (props.getProperty(sigKey) === text) return;
    const docName = 'RESUMEN_INVERSIONES_' + name;
    const dIt = folder.getFilesByName(docName);
    const doc = dIt.hasNext() ? DocumentApp.openById(dIt.next().getId()) : DocumentApp.openById(DocumentApp.create(docName).getId());
    if (!dIt.hasNext()) {
      const file = DriveApp.getFileById(doc.getId());
      folder.addFile(file);
      DriveApp.getRootFolder().removeFile(file);
    }
    doc.getBody().setText(text);
    doc.saveAndClose();
    props.setProperty(sigKey, text);
  });
}
