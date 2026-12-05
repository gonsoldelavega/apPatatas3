/** Esta semana en directo frente a la anterior, día a día (semanas de lunes a domingo). */
const DAY_MS = 86_400_000;

export function addDays(isoDate: string, days: number): string {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Lunes de la semana de una fecha AAAA-MM-DD. */
export function mondayOf(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  return addDays(isoDate, -((date.getUTCDay() + 6) % 7));
}

/** 0 = lunes … 6 = domingo. */
export function dayIndexOf(isoDate: string): number {
  return (new Date(`${isoDate}T00:00:00Z`).getUTCDay() + 6) % 7;
}

export interface SaleDayRow {
  /** Fecha de emisión (AAAA-MM-DD). */
  date: string;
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

export interface OrderDayRow {
  date: string;
  orders: number;
  kg: number;
  bags: number;
}

export interface DayTotals {
  date: string;
  orders: number;
  ordersKg: number;
  ordersBags: number;
  salesKg: number;
  salesBase: number;
  /** Margen estimado: ventas de los productos con coste conocido menos lo que cuestan. */
  margin: number;
  /** Ventas (sin IVA en albaranes) de las líneas con coste conocido: sobre esto se calcula el margen. */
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
  /** [semana anterior, esta semana] × 7 días. */
  days: [ProductDay[], ProductDay[]];
}

export interface LiveStats {
  today: string;
  /** Día de la semana de hoy: 0 = lunes … 6 = domingo. */
  dayIndex: number;
  weekStarts: [string, string];
  /** [semana anterior, esta semana] × 7 días. */
  days: [DayTotals[], DayTotals[]];
  products: ProductLive[];
}

const round = (value: number, decimals = 2) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

const emptyDay = (date: string): DayTotals => ({ date, orders: 0, ordersKg: 0, ordersBags: 0, salesKg: 0, salesBase: 0, margin: 0, marginBase: 0 });

/** Ventana de datos que hace falta pedir: desde el lunes de la semana anterior hasta hoy. */
export function liveWindow(today: string): { from: string; to: string } {
  return { from: addDays(mondayOf(today), -7), to: today };
}

export function buildLiveStats(today: string, sales: SaleDayRow[], orders: OrderDayRow[]): LiveStats {
  const current = mondayOf(today);
  const previous = addDays(current, -7);
  const starts: [string, string] = [previous, current];
  const days: [DayTotals[], DayTotals[]] = [
    Array.from({ length: 7 }, (_, d) => emptyDay(addDays(previous, d))),
    Array.from({ length: 7 }, (_, d) => emptyDay(addDays(current, d))),
  ];
  const locate = (date: string): [number, number] | null => {
    for (const w of [0, 1] as const) {
      const offset = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${starts[w]}T00:00:00Z`)) / DAY_MS);
      if (offset >= 0 && offset <= 6) return [w, offset];
    }
    return null;
  };

  for (const row of orders) {
    const at = locate(row.date);
    if (!at) continue;
    const day = days[at[0]]![at[1]]!;
    day.orders += row.orders;
    day.ordersKg += row.kg;
    day.ordersBags += row.bags;
  }

  const byKey = new Map<string, ProductLive & { raw: Array<Array<{ qty: number; base: number; margin: number | null }>> }>();
  for (const row of sales) {
    const at = locate(row.date);
    if (!at) continue;
    let product = byKey.get(row.key);
    if (!product) {
      const blank = () => Array.from({ length: 7 }, () => ({ qty: 0, base: 0, margin: null as number | null }));
      product = {
        key: row.key,
        productId: row.productId,
        name: row.name,
        unit: row.unit,
        bagKg: row.unit === "kg" && row.unitsPerPackage ? row.unitsPerPackage : null,
        costPerUnit: row.cost,
        days: [[], []],
        raw: [blank(), blank()],
      };
      byKey.set(row.key, product);
    }
    const cell = product.raw[at[0]]![at[1]]!;
    cell.qty += row.qty ?? 0;
    cell.base += row.base;
    const day = days[at[0]]![at[1]]!;
    day.salesBase += row.base;
    if (row.unit === "kg") day.salesKg += row.qty ?? 0;
    if (row.cost !== null && row.qty !== null) {
      const margin = row.base - row.qty * row.cost;
      cell.margin = (cell.margin ?? 0) + margin;
      day.margin += margin;
      day.marginBase += row.base;
    }
  }

  const products: ProductLive[] = [...byKey.values()]
    .map(({ raw, ...product }) => ({
      ...product,
      days: raw.map((week) => week.map((cell) => ({ qty: round(cell.qty, 3), base: round(cell.base), margin: cell.margin === null ? null : round(cell.margin) }))) as [ProductDay[], ProductDay[]],
    }))
    .sort((a, b) => total(b) - total(a));

  const rounded = days.map((week) =>
    week.map((day) => ({
      ...day,
      ordersKg: round(day.ordersKg, 3),
      ordersBags: round(day.ordersBags, 3),
      salesKg: round(day.salesKg, 3),
      salesBase: round(day.salesBase),
      margin: round(day.margin),
      marginBase: round(day.marginBase),
    })),
  ) as [DayTotals[], DayTotals[]];
  return { today, dayIndex: dayIndexOf(today), weekStarts: starts, days: rounded, products };
}

function total(product: ProductLive): number {
  return product.days.flat().reduce((sum, day) => sum + day.base, 0);
}
