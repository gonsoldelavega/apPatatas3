/**
 * Dónde escribir una fila en una hoja compartida con el organizador de Drive.
 *
 * Nunca se usa «append»: la API de Sheets pega la fila donde detecta «la tabla», y si hay filas
 * sueltas en otras columnas la fila acaba desplazada (FAC-152/153 aparecieron en T:V). Siempre se
 * escribe en una fila exacta, y nunca en la 1 (cabecera).
 */
export interface RowPlanOptions {
  /** Posición (base 0) de la columna con el identificador de la app. */
  idColumn: number;
  id: string;
  /** Opcional: columna y valor del número de factura para reconocer una fila antigua. */
  numberColumn?: number;
  number?: string | null;
}

export function planRowWrite(values: ReadonlyArray<ReadonlyArray<unknown>>, options: RowPlanOptions): number {
  const { idColumn, id, numberColumn, number } = options;
  for (let index = 1; index < values.length; index += 1) {
    const row = values[index] ?? [];
    if (row[idColumn] === id) return index + 1;
  }
  if (numberColumn !== undefined && number) {
    for (let index = 1; index < values.length; index += 1) {
      const row = values[index] ?? [];
      if (String(row[numberColumn] ?? "").trim() === number.trim() && String(row[idColumn] ?? "") === "") return index + 1;
    }
  }
  return Math.max(2, values.length + 1);
}

/** Columnas P:R del Registro (mes, trimestre, año) a partir de una fecha AAAA-MM-DD. */
export function periodColumns(issueDate: string | null | undefined): [string, string, string] {
  const match = /^([0-9]{4})-([0-9]{2})-[0-9]{2}/u.exec(issueDate ?? "");
  const month = Number(match?.[2]);
  const names = ["ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO", "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE"];
  if (!match || !names[month - 1]) return ["", "", ""];
  return [`${match[2]}_${names[month - 1]}`, `T${Math.ceil(month / 3)}`, match[1]!];
}

/** Tipo de IVA efectivo de la factura (cuota entre base) como fracción: 0,04 → «4 %». */
export function effectiveTaxRate(subtotal: unknown, taxTotal: unknown): number {
  const base = Number(subtotal);
  const tax = Number(taxTotal);
  if (!Number.isFinite(base) || !Number.isFinite(tax) || base === 0) return 0;
  return Math.round((tax / base) * 10_000) / 10_000;
}
