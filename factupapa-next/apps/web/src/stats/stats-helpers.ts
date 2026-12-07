export interface DayTotals {
  date: string;
  orders: number;
  ordersKg: number;
  ordersBags: number;
  salesKg: number;
  salesBase: number;
  margin: number;
  marginBase: number;
}

export interface ProductDay {
  qty: number;
  base: number;
  margin: number | null;
}

export interface ProductLive {
  key: string;
  productId: string | null;
  name: string;
  unit: string | null;
  bagKg: number | null;
  costPerUnit: number | null;
  /** [semana anterior, esta semana] × 7 días (lunes a domingo). */
  days: [ProductDay[], ProductDay[]];
}

export interface LiveStats {
  today: string;
  /** Día de la semana de hoy: 0 = lunes … 6 = domingo. */
  dayIndex: number;
  weekStarts: [string, string];
  days: [DayTotals[], DayTotals[]];
  products: ProductLive[];
  generatedAt: string;
}

export interface InsightPeriod {
  base: number;
  kg: number;
  margin: number;
  marginBase: number;
}

export interface CustomerForecast {
  weeks: Array<{ weekStart: string; orders: number; kg: number }>;
  avgOrdersPerWeek: number;
  avgKgPerWeek: number;
  minKg: number;
  maxKg: number;
  estimatedKgNextWeek: number;
  confidence: "alta" | "media" | "baja";
  lastOrderDate: string | null;
  daysSinceLastOrder: number | null;
  usualGapDays: number | null;
  lateToOrder: boolean;
  thisWeekKg: number;
  thisWeekOrders: number;
}

export interface CustomerInsights {
  contactId: string;
  name: string;
  today: string;
  thisMonth: InsightPeriod;
  previousMonth: InsightPeriod;
  previousMonthSamePoint: InsightPeriod;
  forecast: CustomerForecast;
  products: Array<{ key: string; name: string; kg: number; base: number }>;
}

export type Metric = "orders" | "kg" | "sales" | "margin";

export function metricValue(day: DayTotals, metric: Metric): number {
  return metric === "orders" ? day.orders : metric === "kg" ? day.salesKg : metric === "sales" ? day.salesBase : day.margin;
}

/** Suma de los días 0..last (ambos incluidos). */
export function sumUpTo<T>(days: T[], last: number, pick: (day: T) => number): number {
  return days.slice(0, Math.max(0, last + 1)).reduce((sum, day) => sum + pick(day), 0);
}

/** Acumulado día a día: [1, 2, 3] → [1, 3, 6]. */
export function cumulative(values: number[]): number[] {
  let total = 0;
  return values.map((value) => (total += value));
}

export type Trend = "up" | "down" | "flat" | "new" | "none";

export interface Comparison {
  /** Variación respecto a la referencia, en %; null si no hay con qué comparar. */
  pct: number | null;
  diff: number;
  trend: Trend;
}

/** Compara un valor con una referencia. Menos de 2 % de diferencia se considera igual. */
export function compare(value: number, reference: number): Comparison {
  const diff = value - reference;
  if (reference === 0) return { pct: null, diff, trend: value > 0 ? "new" : "flat" };
  const pct = (diff / Math.abs(reference)) * 100;
  return { pct, diff, trend: Math.abs(pct) < 2 ? "flat" : pct > 0 ? "up" : "down" };
}

/** «+12 %», «−8 %», «igual», «nuevo» (no hubo nada con lo que comparar). */
export function changeText(comparison: Comparison): string {
  if (comparison.trend === "new") return "nuevo";
  if (comparison.trend === "flat") return "igual";
  return `${comparison.trend === "up" ? "+" : "−"}${Math.round(Math.abs(comparison.pct ?? 0))} %`;
}

/** Porcentaje de la semana pasada completa que ya llevamos esta semana (0 si la semana pasada fue 0). */
export function reachedPct(value: number, lastWeekTotal: number): number | null {
  return lastWeekTotal > 0 ? Math.round((value / lastWeekTotal) * 100) : null;
}

export const WEEKDAYS_SHORT = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;
export const WEEKDAYS_LONG = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"] as const;
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** «9 dic» */
export function shortDay(isoDate: string): string {
  const [, month = 1, day = 1] = isoDate.split("-").map(Number);
  return `${day} ${MONTHS[(month - 1) % 12]}`;
}

/** «miércoles 9 dic» */
export function todayLabel(isoDate: string, dayIndex: number): string {
  return `${WEEKDAYS_LONG[dayIndex]} ${shortDay(isoDate)}`;
}
