/** Lunes de la semana de una fecha AAAA-MM-DD (semana de lunes a domingo). */
export function weekStart(isoDate: string): string {
  const [year = 0, month = 1, day = 1] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const sinceMonday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - sinceMonday);
  return date.toISOString().slice(0, 10);
}

/** Albaranes pendientes de la misma semana que `date` (incluye el propio si está en la lista). */
export function sameWeekIds<T extends { id: string; issueDate: string }>(date: string, notes: T[]): string[] {
  const week = weekStart(date);
  return notes.filter((note) => weekStart(note.issueDate) === week).map((note) => note.id);
}

/** Suma de importes (cadenas decimales) en céntimos para evitar errores de coma flotante. */
export function sumMoney(values: string[]): string {
  const cents = values.reduce((total, value) => total + Math.round(Number(value) * 100), 0);
  return (cents / 100).toFixed(2);
}
