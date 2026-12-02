export function fortnightFor(dateValue: string): { start: string; end: string } {
  const [year, month, day] = dateValue.split("-").map(Number);
  if (!year || !month || !day) return { start: "", end: "" };
  const pad = (value: number) => String(value).padStart(2, "0");
  const prefix = `${year}-${pad(month)}-`;
  return day <= 15
    ? { start: `${prefix}01`, end: `${prefix}15` }
    : {
        start: `${prefix}16`,
        end: `${prefix}${pad(new Date(year, month, 0).getDate())}`,
      };
}

export function addCalendarDays(dateValue: string, days: number): string {
  const [year, month, day] = dateValue.split("-").map(Number);
  if (!year || !month || !day || !Number.isInteger(days)) return "";
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

export type PeriodKind = "single" | "weekly" | "fortnightly" | "monthly";

export const PERIOD_KIND_OPTIONS: ReadonlyArray<{ value: PeriodKind; label: string; short: string }> = [
  { value: "single", label: "Única", short: "única" },
  { value: "weekly", label: "Semanal", short: "semanal" },
  { value: "fortnightly", label: "Quincenal", short: "quincenal" },
  { value: "monthly", label: "Mensual", short: "mensual" },
];

/** Tipo de factura de un cliente según su periodo habitual (`manual` = factura única). */
export function periodKindForContact(mode: string | undefined): PeriodKind {
  return mode === "weekly" || mode === "fortnightly" || mode === "monthly" ? mode : "single";
}

/** Periodo (inicio y fin, AAAA-MM-DD) que corresponde a una fecha según el tipo; vacío en una factura única. */
export function periodFor(kind: PeriodKind, dateValue: string): { start: string; end: string } {
  const [year, month, day] = dateValue.split("-").map(Number);
  if (!year || !month || !day || kind === "single") return { start: "", end: "" };
  if (kind === "fortnightly") return fortnightFor(dateValue);
  const pad = (value: number) => String(value).padStart(2, "0");
  if (kind === "monthly")
    return { start: `${year}-${pad(month)}-01`, end: `${year}-${pad(month)}-${pad(new Date(year, month, 0).getDate())}` };
  const monday = new Date(Date.UTC(year, month - 1, day));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setUTCDate(sunday.getUTCDate() + 6);
  return { start: monday.toISOString().slice(0, 10), end: sunday.toISOString().slice(0, 10) };
}

/** Tipo más probable para un grupo de albaranes: uno solo = única; hasta 7 días = semanal; hasta 16 = quincenal; más = mensual. */
export function inferPeriodKind(startDate: string, endDate: string, documentCount: number): PeriodKind {
  if (documentCount <= 1) return "single";
  const span = Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000);
  return span <= 7 ? "weekly" : span <= 16 ? "fortnightly" : "monthly";
}
