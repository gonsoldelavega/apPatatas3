import { addDays, mondayOf } from "../finance/live-stats.js";

export interface VolumeRow {
  date: string;
  client: string;
  product: string;
  unit: string | null;
  qty: number | null;
}

export interface WeeklyKg {
  weekStart: string;
  /** La semana en curso (de lunes a hoy) aún no está completa. */
  current: boolean;
  kg: number;
  byProduct: Array<{ product: string; kg: number }>;
  byClient: Array<{ client: string; kg: number }>;
}

const round = (value: number) => Math.round(value * 10) / 10;
const top = (map: Map<string, number>, key: "product" | "client", limit: number) =>
  [...map].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([name, kg]) => ({ [key]: name, kg: round(kg) }) as never);

/** Kilos vendidos por semana (lunes a domingo), las últimas `weeks`, con desglose por producto y cliente. Solo cuenta productos en kg. */
export function buildWeeklyKg(today: string, rows: VolumeRow[], weeks: number): WeeklyKg[] {
  const currentMonday = mondayOf(today);
  const result: WeeklyKg[] = [];
  for (let w = weeks - 1; w >= 0; w -= 1) {
    const start = addDays(currentMonday, -7 * w);
    const end = addDays(start, 6);
    const products = new Map<string, number>();
    const clients = new Map<string, number>();
    let kg = 0;
    for (const row of rows) {
      if (row.unit !== "kg" || row.qty === null || row.date < start || row.date > end) continue;
      kg += row.qty;
      products.set(row.product, (products.get(row.product) ?? 0) + row.qty);
      clients.set(row.client, (clients.get(row.client) ?? 0) + row.qty);
    }
    result.push({ weekStart: start, current: w === 0, kg: round(kg), byProduct: top(products, "product", 5), byClient: top(clients, "client", 8) });
  }
  return result;
}
