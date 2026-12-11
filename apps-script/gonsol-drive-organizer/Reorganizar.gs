/**
 * Reorganizacion simple de Drive: dos carpetas raiz, NEGOCIO y PERSONAL.
 *
 * - NEGOCIO es la carpeta "01_Gonsol de la Vega - Gestion" (mismo ID, solo se renombra), asi que el agente de
 *   facturas, Muse y la app siguen funcionando: no cambia ningun ID de carpeta ni de archivo.
 * - Todo lo suelto en la raiz que parezca del negocio entra en NEGOCIO; el resto va a PERSONAL.
 * - Solo MUEVE (nunca borra ni sobrescribe). Cada movimiento queda en la pestana DRIVE_REORDEN con su carpeta de
 *   origen para poder deshacerlo (deshacerReorganizacionDrive).
 * - Las carpetas que queden vacias se mandan a la papelera (se recuperan 30 dias), salvo las protegidas.
 * - Se activa poniendo REORDENAR_DRIVE = SI en la pestana CONFIG del Registro maestro; al terminar escribe HECHO.
 */

const GONSOL_DRIVE_LAYOUT = {
  businessRootId: '1Cf1MxBpJ1UsE4wNh_93-eplycyg69u7T', // 01_Gonsol de la Vega - Gestion  -> NEGOCIO
  businessName: 'NEGOCIO',
  personalName: 'PERSONAL',
  configKey: 'REORDENAR_DRIVE',
  logSheetName: 'DRIVE_REORDEN',
  // Carpetas de raiz que se mueven dentro de NEGOCIO: [id, subcarpeta de NEGOCIO donde van (o '' = directamente)]
  businessFolders: [
    ['1cY6_DY6W8RUKt2OKOh9GU9N2o8QabIVz', '08_DOCUMENTACION'],          // Documentacion
    ['1wakhTgs1BUDJLpj4tiTvKOD5mwfoNToR', '09_APPS'],                  // App creadas
    ['15TYPWgeAc0iT1uKM_uilpJWfFBnSYsIN', '05_IMPUESTOS_Y_GESTORIA'],  // GESTORIA_3T_2026
    ['1gQWsRFjLrScCGBFBf9Y9XF3Exd4-K87R', '10_ARCHIVO_ANTIGUO'],       // Facturas Simple_Invoice
    ['19gHj7e1sw2Hfzzz525C4r3j_ijN1iDgK', '10_ARCHIVO_ANTIGUO']        // Gonsol de la Vega - Gestion (la antigua)
  ],
  // Carpetas que nunca se mandan a la papelera aunque esten vacias (bandejas del agente y destino de compras).
  protectedIds: [
    '1Cf1MxBpJ1UsE4wNh_93-eplycyg69u7T',
    '1ETAzvmssbDM7cLDUEy89quY0xEnNecd4', // 99_PENDIENTE_DE_CLASIFICAR (bandeja del agente)
    '1eNOAPuoKDhyCPJBNkIrqq2QP91j5_CSF', // 00_INBOX_FACTURAS (Muse)
    '1Q627xLAkvxB_MqUMCYPsTXRKoJIOvMvR', // 02_COMPRAS
    '1w6_4pUBFsERzAvCwF7D0fPNkBZt73Tlj', // 01_VENTAS
    '1K72_7ygeKPOD3x04tvDN0AnKnP2iVmPI', // 03_GASTOS
    '1W-KOxAMHT_ID5FncIqtBK6EMTpuc_ikT', // 04_BANCO_Y_PAGOS
    '1inPXOmgkqNv50C-Jp5Z5IN52prDQyo7Z', // 05_IMPUESTOS_Y_GESTORIA
    '1oU2H5QDVUfRwGPVzVB91vUvOBAODnuTM', // 06_CLIENTES_Y_PROVEEDORES
    '14FX7z-qIkaJlSPP-UqPkZYoeXLI06vr1', // 07_PLANTILLAS_Y_MODELOS
    '1_VucHP8Mt-dM2c4AXFgVRmnP2eV_Tw3z'  // 00_ADMINISTRACION
  ]
};

/** Decide a donde va un archivo suelto de la raiz: {area:'NEGOCIO'|'PERSONAL', sub:''}. Pura, se prueba sin Drive. */
function classifyRootFile_(name) {
  const n = String(name || '');
  if (/^(INVOICE_INV|FAC[-_ ]?\d|factura[-_ ]FAC|FV\d{3})/i.test(n) || /^factura[-_ ]/i.test(n))
    return { area: 'NEGOCIO', sub: '01_VENTAS' };
  if (/^COMPRAS_\d/i.test(n)) return { area: 'NEGOCIO', sub: '02_COMPRAS' };
  if (/^VENTAS_/i.test(n)) return { area: 'NEGOCIO', sub: '01_VENTAS' };
  if (/^Clientes y precios/i.test(n)) return { area: 'NEGOCIO', sub: '06_CLIENTES_Y_PROVEEDORES' };
  if (/gestor[ií]a|registro maestro|justificante|modelo\s?(130|303)/i.test(n)) return { area: 'NEGOCIO', sub: '05_IMPUESTOS_Y_GESTORIA' };
  return { area: 'PERSONAL', sub: '' };
}

/** Archivos que viven dentro de NEGOCIO y que estorban en el primer nivel. */
function classifyBusinessLooseFile_(name) {
  const n = String(name || '');
  if (/^(BACKUP|Gonsol de la Vega - Registro maestro \(copia|Gonsol de la Vega - Registro maestro - BACKUP|Facturas correo|Gonsol de la Vega - Estructura Drive)/i.test(n))
    return '90_BACKUPS_Y_REGISTROS_ANTIGUOS';
  if (/^justificante/i.test(n)) return '05_IMPUESTOS_Y_GESTORIA';
  if (/^Frutgaycaz/i.test(n)) return '__INBOX__'; // factura suelta: que la procese el agente
  return '';
}

function reorganizeDriveRequested_() {
  const book = SpreadsheetApp.openById(GONSOL_CONFIG.masterSpreadsheetId);
  const sheet = book.getSheetByName('CONFIG');
  if (!sheet) return null;
  const values = sheet.getDataRange().getValues();
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][0]).trim() === GONSOL_DRIVE_LAYOUT.configKey) {
      return { sheet: sheet, row: i + 1, on: String(values[i][1]).trim().toUpperCase() === 'SI' };
    }
  }
  return null;
}

/** Se llama al principio de cada pasada del agente: solo actua si CONFIG tiene REORDENAR_DRIVE = SI. */
function reorganizeDriveIfRequested_() {
  const flag = reorganizeDriveRequested_();
  if (!flag || !flag.on) return;
  flag.sheet.getRange(flag.row, 2).setValue('EN CURSO ' + new Date().toISOString());
  try {
    const summary = reorganizeDrive_();
    flag.sheet.getRange(flag.row, 2).setValue('HECHO ' + new Date().toISOString() + ' · ' + summary);
  } catch (error) {
    flag.sheet.getRange(flag.row, 2).setValue('ERROR ' + String(error).slice(0, 200) + ' (pon SI para reintentar)');
    throw error;
  }
}

function reorganizeDrive_() {
  const L = GONSOL_DRIVE_LAYOUT;
  const book = SpreadsheetApp.openById(GONSOL_CONFIG.masterSpreadsheetId);
  const log = book.getSheetByName(L.logSheetName) || book.insertSheet(L.logSheetName);
  if (log.getLastRow() === 0) log.appendRow(['Fecha', 'Tipo', 'Nombre', 'ID', 'Origen (ID)', 'Destino', 'Estado']);
  let moved = 0;
  let skipped = 0;
  let trashed = 0;
  const rows = [];
  const record = function(kind, item, fromId, destName, state) {
    rows.push([new Date().toISOString(), kind, item.getName(), item.getId(), fromId, destName, state]);
  };

  const business = DriveApp.getFolderById(L.businessRootId);
  if (business.getName() !== L.businessName) business.setName(L.businessName);

  // PERSONAL en la raiz de Mi unidad (se reutiliza si ya existe).
  const root = DriveApp.getRootFolder();
  let personal = null;
  const found = root.getFoldersByName(L.personalName);
  if (found.hasNext()) personal = found.next();
  if (!personal) personal = root.createFolder(L.personalName);

  const subFolder = function(name) { return name ? getOrCreateChildFolder_(business, name) : business; };
  const moveItem = function(item, dest, kind, destName) {
    const parents = item.getParents();
    const from = parents.hasNext() ? parents.next().getId() : '';
    if (from === dest.getId()) { skipped++; return; }
    try {
      item.moveTo(dest);
      moved++;
      record(kind, item, from, destName, 'movido');
    } catch (error) {
      skipped++;
      record(kind, item, from, destName, 'ERROR ' + String(error).slice(0, 80));
    }
  };

  // 1) Carpetas de raiz que son del negocio.
  const businessIds = {};
  businessIds[L.businessRootId] = true;
  L.businessFolders.forEach(function(pair) {
    businessIds[pair[0]] = true;
    try {
      const folder = DriveApp.getFolderById(pair[0]);
      moveItem(folder, subFolder(pair[1]), 'carpeta', L.businessName + '/' + pair[1]);
    } catch (error) {
      record('carpeta', { getName: function() { return pair[0]; }, getId: function() { return pair[0]; } }, '', pair[1], 'ERROR ' + String(error).slice(0, 80));
    }
  });

  // 2) Todo lo demas de la raiz: archivos sueltos y carpetas no reconocidas.
  const files = root.getFiles();
  while (files.hasNext()) {
    const file = files.next();
    const c = classifyRootFile_(file.getName());
    if (c.area === 'NEGOCIO') moveItem(file, subFolder(c.sub), 'archivo', L.businessName + '/' + c.sub);
    else moveItem(file, personal, 'archivo', L.personalName);
  }
  const folders = root.getFolders();
  while (folders.hasNext()) {
    const folder = folders.next();
    if (businessIds[folder.getId()] || folder.getId() === personal.getId()) continue;
    moveItem(folder, personal, 'carpeta', L.personalName);
  }

  // 3) Dentro de NEGOCIO: sacar del primer nivel backups, hojas de correo y sueltos.
  const inbox = DriveApp.getFolderById(GONSOL_CONFIG.inputFolderId);
  const topFiles = business.getFiles();
  while (topFiles.hasNext()) {
    const file = topFiles.next();
    const name = file.getName();
    if (/^(Gonsol de la Vega - Registro maestro|Gonsol Drive Organizer)$/i.test(name)) continue;
    const target = classifyBusinessLooseFile_(name);
    if (!target) continue;
    if (target === '__INBOX__') moveItem(file, inbox, 'archivo', 'NEGOCIO/99_PENDIENTE_DE_CLASIFICAR');
    else moveItem(file, subFolder(target), 'archivo', L.businessName + '/' + target);
  }

  // 4) Carpetas vacias (sin archivos ni subcarpetas) -> papelera, salvo las protegidas.
  const protectedIds = {};
  L.protectedIds.forEach(function(id) { protectedIds[id] = true; });
  [business, personal].forEach(function(top) { trashed += trashEmptyFolders_(top, protectedIds, record, 0); });

  if (rows.length) log.getRange(log.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  return moved + ' movidos, ' + skipped + ' sin cambios, ' + trashed + ' carpetas vacias a la papelera';
}

function trashEmptyFolders_(folder, protectedIds, record, depth) {
  let count = 0;
  if (depth > 6) return 0;
  const children = folder.getFolders();
  const list = [];
  while (children.hasNext()) list.push(children.next());
  list.forEach(function(child) {
    count += trashEmptyFolders_(child, protectedIds, record, depth + 1);
    if (protectedIds[child.getId()]) return;
    if (child.getFiles().hasNext() || child.getFolders().hasNext()) return;
    if (/^PARA_BORRAR/i.test(child.getName())) return;
    child.setTrashed(true);
    record('carpeta vacia', child, folder.getId(), 'papelera', 'a la papelera');
    count++;
  });
  return count;
}

/** Deshace lo hecho: devuelve cada elemento movido a su carpeta de origen segun DRIVE_REORDEN. Ejecutar a mano si hace falta. */
function deshacerReorganizacionDrive() {
  const book = SpreadsheetApp.openById(GONSOL_CONFIG.masterSpreadsheetId);
  const log = book.getSheetByName(GONSOL_DRIVE_LAYOUT.logSheetName);
  if (!log) return 'Sin registro';
  const values = log.getDataRange().getValues();
  let back = 0;
  for (let i = values.length - 1; i >= 1; i--) {
    const kind = values[i][1];
    const state = String(values[i][6]);
    if (state !== 'movido' && state !== 'a la papelera') continue;
    try {
      const item = kind === 'archivo' ? DriveApp.getFileById(values[i][3]) : DriveApp.getFolderById(values[i][3]);
      if (state === 'a la papelera') item.setTrashed(false);
      else if (values[i][4]) item.moveTo(DriveApp.getFolderById(values[i][4]));
      log.getRange(i + 1, 7).setValue('deshecho');
      back++;
    } catch (error) {
      log.getRange(i + 1, 7).setValue('ERROR al deshacer ' + String(error).slice(0, 60));
    }
  }
  return back + ' elementos devueltos';
}
