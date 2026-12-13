/** Franjas de reparto que puede pedir el cliente. Son ORIENTATIVAS: no obligan al equipo. */
export const SLOTS = ["07-09", "09-11", "11-13", "13-15", "15-18"] as const;
export type Slot = (typeof SLOTS)[number];

export const SLOT_LABELS: Record<Slot, string> = {
  "07-09": "7:00 – 9:00",
  "09-11": "9:00 – 11:00",
  "11-13": "11:00 – 13:00",
  "13-15": "13:00 – 15:00",
  "15-18": "15:00 – 18:00",
};

/** Días máximos hacia delante en que se puede pedir. */
export const MAX_DAYS_AHEAD = 30;

/** Fecha (YYYY-MM-DD) y hora (HH:MM) actuales en Madrid. */
export function madridNow(now: Date): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Madrid",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

export function addDays(date: string, days: number): string {
  const base = new Date(`${date}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

/**
 * Ventana de fechas de entrega para un cliente: se puede pedir para mañana hasta su hora límite;
 * pasada esa hora, la primera fecha posible es pasado mañana.
 */
export function orderWindow(now: Date, cutoffTime: string, leadDays = 1): { minDate: string; maxDate: string; afterCutoff: boolean } {
  const { date, time } = madridNow(now);
  const afterCutoff = time > cutoffTime.slice(0, 5);
  return { minDate: addDays(date, leadDays + (afterCutoff ? 1 : 0)), maxDate: addDays(date, MAX_DAYS_AHEAD), afterCutoff };
}

export function isSlot(value: unknown): value is Slot {
  return typeof value === "string" && (SLOTS as readonly string[]).includes(value);
}

export function slotsText(slots: readonly string[]): string {
  return slots.filter(isSlot).map((slot) => SLOT_LABELS[slot]).join(", ");
}
