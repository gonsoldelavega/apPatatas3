import { addDays, dayIndexOf, mondayOf, type SaleDayRow } from "./live-stats.js";

/** Pedido de un cliente: día en que se recibió y kilos (bolsas convertidas con los kg de la bolsa). */
export interface CustomerOrderRow {
  date: string;
  kg: number;
}

export interface Period {
  base: number;
  kg: number;
  /** Margen estimado solo de las líneas con coste conocido. */
  margin: number;
  marginBase: number;
}

export interface WeekOrders {
  weekStart: string;
  orders: number;
  kg: number;
}

export type Confidence = "alta" | "media" | "baja";

export interface OrderForecast {
  /** Semanas completas observadas (las últimas 4 se usan para la media). */
  weeks: WeekOrders[];
  avgOrdersPerWeek: number;
  avgKgPerWeek: number;
  minKg: number;
  maxKg: number;
  /** Estimación de kilos de la próxima semana: media de las últimas 4 semanas completas. */
  estimatedKgNextWeek: number;
  confidence: Confidence;
  lastOrderDate: string | null;
  daysSinceLastOrder: number | null;
  /** Días típicos entre pedidos (mediana); null si hay menos de 3 pedidos. */
  usualGapDays: number | null;
  /** Lleva más de 1,5 veces su intervalo habitual sin pedir. */
  lateToOrder: boolean;
  /** Kilos pedidos esta semana hasta hoy. */
  thisWeekKg: number;
  thisWeekOrders: number;
}

export interface CustomerProduct {
  key: string;
  name: string;
  kg: number;
  base: number;
}

export interface CustomerInsights {
  today: string;
  monthStart: string;
  previousMonthStart: string;
  /** Este mes hasta hoy. */
  thisMonth: Period;
  /** Mes anterior completo. */
  previousMonth: Period;
  /** Mes anterior hasta el mismo día del mes (comparación a la misma altura). */
  previousMonthSamePoint: Period;
  forecast: OrderForecast;
  /** Productos de los últimos 90 días por ventas. */
  products: CustomerProduct[];
}

const round = (value: number, decimals = 2) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

const emptyPeriod = (): Period => ({ base: 0, kg: 0, margin: 0, marginBase: 0 });

export function firstOfMonth(isoDate: string): string {
  return `${isoDate.slice(0, 8)}01`;
}

export function previousMonthStart(isoDate: string): string {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  return month === 1 ? `${year - 1}-12-01` : `${year}-${String(month - 1).padStart(2, "0")}-01`;
}

/** Fecha a la misma altura del mes anterior (el día se recorta si ese mes es más corto). */
export function samePointPreviousMonth(isoDate: string): string {
  const start = previousMonthStart(isoDate);
  const last = new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)), 0)).getUTCDate();
  const day = Math.min(Number(isoDate.slice(8, 10)), last);
  return `${start.slice(0, 8)}${String(day).padStart(2, "0")}`;
}

/** Ventana de ventas que hay que pedir: el mes anterior entero y, si es más atrás, los últimos 90 días. */
export function salesWindow(today: string): { from: string; to: string } {
  const monthly = previousMonthStart(today);
  const ninety = addDays(today, -90);
  return { from: monthly < ninety ? monthly : ninety, to: today };
}

export function ordersWindowFrom(today: string): string {
  return addDays(mondayOf(today), -7 * 8);
}

function addToPeriod(period: Period, row: SaleDayRow) {
  period.base += row.base;
  if (row.unit === "kg") period.kg += row.qty ?? 0;
  if (row.cost !== null && row.qty !== null) {
    period.margin += row.base - row.qty * row.cost;
    period.marginBase += row.base;
  }
}

const roundPeriod = (period: Period): Period => ({
  base: round(period.base),
  kg: round(period.kg, 1),
  margin: round(period.margin),
  marginBase: round(period.marginBase),
});

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Estimación de pedidos a partir del historial (media de las últimas 4 semanas completas), con su fiabilidad. */
export function buildForecast(today: string, orders: CustomerOrderRow[]): OrderForecast {
  const currentMonday = mondayOf(today);
  const weeks: WeekOrders[] = Array.from({ length: 8 }, (_, index) => ({ weekStart: addDays(currentMonday, -7 * (8 - index)), orders: 0, kg: 0 }));
  let thisWeekKg = 0;
  let thisWeekOrders = 0;
  for (const order of orders) {
    if (order.date >= currentMonday && order.date <= today) {
      thisWeekKg += order.kg;
      thisWeekOrders += 1;
      continue;
    }
    const week = weeks.find((item) => order.date >= item.weekStart && order.date < addDays(item.weekStart, 7));
    if (week) {
      week.orders += 1;
      week.kg += order.kg;
    }
  }
  const last4 = weeks.slice(-4);
  const kgs = last4.map((week) => week.kg);
  const avgKg = kgs.reduce((sum, value) => sum + value, 0) / 4;
  const avgOrders = last4.reduce((sum, week) => sum + week.orders, 0) / 4;
  const activeWeeks = last4.filter((week) => week.orders > 0).length;
  const variation = avgKg > 0 ? Math.sqrt(kgs.reduce((sum, value) => sum + (value - avgKg) ** 2, 0) / 4) / avgKg : 1;
  const history = weeks.filter((week) => week.orders > 0).length;
  const confidence: Confidence = history < 3 ? "baja" : activeWeeks >= 3 && variation <= 0.35 ? "alta" : "media";

  const dates = [...new Set(orders.map((order) => order.date))].sort();
  const lastOrderDate = dates.at(-1) ?? null;
  const gaps = dates.slice(1).map((date, index) => daysBetween(dates[index]!, date));
  const usualGapDays = dates.length >= 3 ? round(median(gaps), 1) : null;
  const daysSince = lastOrderDate ? daysBetween(lastOrderDate, today) : null;
  return {
    weeks: weeks.map((week) => ({ ...week, kg: round(week.kg, 1) })),
    avgOrdersPerWeek: round(avgOrders, 1),
    avgKgPerWeek: round(avgKg, 1),
    minKg: round(Math.min(...kgs), 1),
    maxKg: round(Math.max(...kgs), 1),
    estimatedKgNextWeek: round(avgKg, 1),
    confidence,
    lastOrderDate,
    daysSinceLastOrder: daysSince,
    usualGapDays,
    lateToOrder: usualGapDays !== null && daysSince !== null && daysSince > usualGapDays * 1.5 && daysSince >= 3,
    thisWeekKg: round(thisWeekKg, 1),
    thisWeekOrders,
  };
}

export function buildCustomerInsights(today: string, sales: SaleDayRow[], orders: CustomerOrderRow[]): CustomerInsights {
  const monthStart = firstOfMonth(today);
  const prevStart = previousMonthStart(today);
  const samePoint = samePointPreviousMonth(today);
  const thisMonth = emptyPeriod();
  const previousMonth = emptyPeriod();
  const previousMonthSamePoint = emptyPeriod();
  const byProduct = new Map<string, CustomerProduct>();
  const ninetyFrom = addDays(today, -90);
  for (const row of sales) {
    if (row.date >= monthStart && row.date <= today) addToPeriod(thisMonth, row);
    else if (row.date >= prevStart && row.date < monthStart) {
      addToPeriod(previousMonth, row);
      if (row.date <= samePoint) addToPeriod(previousMonthSamePoint, row);
    }
    if (row.date >= ninetyFrom && row.date <= today) {
      const product = byProduct.get(row.key) ?? { key: row.key, name: row.name, kg: 0, base: 0 };
      product.base += row.base;
      if (row.unit === "kg") product.kg += row.qty ?? 0;
      byProduct.set(row.key, product);
    }
  }
  return {
    today,
    monthStart,
    previousMonthStart: prevStart,
    thisMonth: roundPeriod(thisMonth),
    previousMonth: roundPeriod(previousMonth),
    previousMonthSamePoint: roundPeriod(previousMonthSamePoint),
    forecast: buildForecast(today, orders),
    products: [...byProduct.values()].map((item) => ({ ...item, kg: round(item.kg, 1), base: round(item.base) })).sort((a, b) => b.base - a.base).slice(0, 6),
  };
}

export { dayIndexOf };
