/** Estadísticas semanales: fechas de las semanas (lunes a domingo) y reparto de los datos en ellas. */
const DAY_MS = 86_400_000;

export function addDays(isoDate: string, days: number): string {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Lunes de la semana de una fecha AAAA-MM-DD. */
export function mondayOf(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  return addDays(isoDate, -((date.getUTCDay() + 6) % 7));
}

/** Los lunes de las últimas `weeks` semanas, de la más antigua a la actual. */
export function weekStarts(today: string, weeks: number): string[] {
  const monday = mondayOf(today);
  return Array.from({ length: weeks }, (_, k) => addDays(monday, -7 * (weeks - 1 - k)));
}

export interface SaleRow {
  weekStart: string;
  key: string;
  productId: string | null;
  name: string;
  unit: string | null;
  unitsPerPackage: number | null;
  qty: number | null;
  base: number;
  /** Coste por unidad del producto (media de compras o coste estimado); null si no se conoce. */
  cost: number | null;
}

export interface OrderRow {
  weekStart: string;
  orders: number;
  kg: number;
  bags: number;
}

export interface WeekSummary {
  weekStart: string;
  orders: number;
  ordersKg: number;
  ordersBags: number;
  salesKg: number;
  salesBase: number;
  /** Margen estimado: ventas de los productos con coste conocido menos lo que cuestan. */
  margin: number;
  /** Ventas (sin IVA) de las líneas con coste conocido: sobre esto se calcula el margen. */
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

const round = (value: number, decimals = 2) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

/** Junta pedidos y ventas en una fila por semana y una serie por producto (alineadas con `starts`). */
export function buildWeeklyStats(starts: string[], sales: SaleRow[], orders: OrderRow[]): { weeks: WeekSummary[]; products: ProductSeries[] } {
  const index = new Map(starts.map((start, i) => [start, i]));
  const weeks: WeekSummary[] = starts.map((weekStart) => ({
    weekStart,
    orders: 0,
    ordersKg: 0,
    ordersBags: 0,
    salesKg: 0,
    salesBase: 0,
    margin: 0,
    marginBase: 0,
  }));
  for (const row of orders) {
    const i = index.get(row.weekStart);
    if (i === undefined) continue;
    weeks[i]!.orders += row.orders;
    weeks[i]!.ordersKg += row.kg;
    weeks[i]!.ordersBags += row.bags;
  }
  const byKey = new Map<string, ProductSeries>();
  for (const row of sales) {
    const i = index.get(row.weekStart);
    if (i === undefined) continue;
    let series = byKey.get(row.key);
    if (!series) {
      series = {
        key: row.key,
        productId: row.productId,
        name: row.name,
        unit: row.unit,
        bagKg: row.unit === "kg" && row.unitsPerPackage ? row.unitsPerPackage : null,
        costPerUnit: row.cost,
        weeks: starts.map(() => ({ qty: 0, base: 0, margin: null as number | null })),
      };
      byKey.set(row.key, series);
    }
    const cell = series.weeks[i]!;
    cell.qty += row.qty ?? 0;
    cell.base += row.base;
    const week = weeks[i]!;
    week.salesBase += row.base;
    if (row.unit === "kg") week.salesKg += row.qty ?? 0;
    if (row.cost !== null && row.qty !== null) {
      const margin = row.base - row.qty * row.cost;
      cell.margin = (cell.margin ?? 0) + margin;
      week.margin += margin;
      week.marginBase += row.base;
    }
  }
  const products = [...byKey.values()]
    .map((series) => ({
      ...series,
      weeks: series.weeks.map((cell) => ({ qty: round(cell.qty, 3), base: round(cell.base), margin: cell.margin === null ? null : round(cell.margin) })),
    }))
    .sort((a, b) => b.weeks.reduce((s, w) => s + w.base, 0) - a.weeks.reduce((s, w) => s + w.base, 0));
  return {
    weeks: weeks.map((week) => ({
      ...week,
      ordersKg: round(week.ordersKg, 3),
      ordersBags: round(week.ordersBags, 3),
      salesKg: round(week.salesKg, 3),
      salesBase: round(week.salesBase),
      margin: round(week.margin),
      marginBase: round(week.marginBase),
    })),
    products,
  };
}
