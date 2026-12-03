export interface WeekSummary {
  weekStart: string;
  orders: number;
  ordersKg: number;
  ordersBags: number;
  salesKg: number;
  salesBase: number;
  margin: number;
  marginBase: number;
}

export interface ProductSeries {
  key: string;
  productId: string | null;
  name: string;
  unit: string | null;
  bagKg: number | null;
  costPerUnit: number | null;
  weeks: Array<{ qty: number; base: number; margin: number | null }>;
}

export interface WeeklyStats {
  weeks: WeekSummary[];
  products: ProductSeries[];
  generatedAt: string;
}

export type Trend = "up" | "down" | "flat" | "new" | "none";

export interface Comparison {
  /** Variación respecto a la media de las semanas anteriores, en %; null si no hay con qué comparar. */
  pct: number | null;
  /** Media de las semanas con las que se compara. */
  average: number;
  trend: Trend;
}

const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);

/** Compara una semana con la media de las anteriores. Menos de 2 % de diferencia se considera igual. */
export function compare(value: number, previous: number[]): Comparison {
  const average = mean(previous);
  if (!previous.length) return { pct: null, average, trend: "none" };
  if (average === 0) return { pct: null, average, trend: value > 0 ? "new" : "flat" };
  const pct = ((value - average) / Math.abs(average)) * 100;
  return { pct, average, trend: Math.abs(pct) < 2 ? "flat" : pct > 0 ? "up" : "down" };
}

/** Reparte las semanas: la actual (en curso), la última completa y hasta 4 anteriores para comparar. */
export function splitWeeks<T>(weeks: T[], baselineSize = 4): { current: T | undefined; last: T | undefined; previous: T[] } {
  const current = weeks.length >= 1 ? weeks[weeks.length - 1] : undefined;
  const last = weeks.length >= 2 ? weeks[weeks.length - 2] : undefined;
  const previous = weeks.length >= 3 ? weeks.slice(Math.max(0, weeks.length - 2 - baselineSize), weeks.length - 2) : [];
  return { current, last, previous };
}

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** «30 nov» */
export function shortDay(isoDate: string): string {
  const [, month = 1, day = 1] = isoDate.split("-").map(Number);
  return `${day} ${MONTHS[(month - 1) % 12]}`;
}

/** «30 nov – 6 dic» para la semana que empieza en `weekStart` (lunes a domingo). */
export function weekLabel(weekStart: string): string {
  const end = new Date(Date.parse(`${weekStart}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10);
  return `${shortDay(weekStart)} – ${shortDay(end)}`;
}

/** Texto de la variación: «+12 %», «−8 %», «igual», «nuevo» o «sin datos». */
export function changeText(comparison: Comparison): string {
  if (comparison.trend === "none") return "sin datos para comparar";
  if (comparison.trend === "new") return "nuevo esta semana";
  if (comparison.trend === "flat") return "igual que de costumbre";
  const rounded = Math.round(Math.abs(comparison.pct ?? 0));
  return `${comparison.trend === "up" ? "+" : "−"}${rounded} % sobre la media`;
}
