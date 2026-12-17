/** Consumo semanal por cliente (bolsas o kilos), desglosado por producto. Lógica pura y testeable. */
import { addDays, mondayOf } from "./explore";

export interface WeeklySale {
  date: string;
  clientId: string | null;
  client: string;
  productKey: string;
  product: string;
  unit: string | null;
  qty: number | null;
  /** Kilos por bolsa del producto (si está definido como «bolsa» en el catálogo). */
  perBag?: number | null;
}
export interface WeeklyData {
  to: string;
  sales: WeeklySale[];
}

export type VolumeUnit = "bags" | "kg";
/** Bolsa habitual del negocio cuando el producto no define sus kilos por bolsa. */
export const DEFAULT_BAG_KG = 2.5;

/** Kilos de una bolsa: los del catálogo, o los que dice el nombre («… 2,5 kg»), o la bolsa habitual de 2,5 kg. */
export function kgPerBag(sale: Pick<WeeklySale, "perBag" | "product">): number {
  if (sale.perBag && sale.perBag > 0) return sale.perBag;
  const fromName = /(\d+(?:[.,]\d+)?)\s*kg/i.exec(sale.product);
  const parsed = fromName ? Number(fromName[1].replace(",", ".")) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_BAG_KG;
}

/** Cantidad de una línea de venta en la unidad elegida; las líneas que no se venden al peso no cuentan. */
export function volumeOf(sale: WeeklySale, unit: VolumeUnit): number {
  if (sale.unit !== "kg" || sale.qty == null) return 0;
  return unit === "kg" ? sale.qty : sale.qty / kgPerBag(sale);
}

export interface WeeklyOptions {
  /** Id de cliente; vacío = todos. */
  client: string;
  unit: VolumeUnit;
  /** Número de semanas hacia atrás (incluida la actual). */
  weeks: number;
  /** true: media desde su primera semana con pedido (cuenta las vacías); false: solo semanas con pedido. */
  includeEmpty: boolean;
}
export interface WeeklyBar {
  /** Lunes de la semana (AAAA-MM-DD). */
  key: string;
  total: number;
  byProduct: Record<string, number>;
  /** Semana en curso: incompleta, no entra en la media. */
  current: boolean;
}
export interface WeeklyProduct {
  key: string;
  label: string;
  total: number;
}
export interface WeeklyView {
  bars: WeeklyBar[];
  products: WeeklyProduct[];
  average: number;
  /** Semanas que entran en la media. */
  averageWeeks: number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Media semanal. Por defecto (`includeEmpty`) cuenta desde la primera semana con pedido hasta la última completa,
 * incluidas las semanas intermedias sin pedido: así un cliente que pide a ratos no sale inflado. Sin `includeEmpty`
 * solo cuenta las semanas en las que pidió.
 */
export function averageOf(bars: WeeklyBar[], includeEmpty: boolean): { average: number; weeks: number } {
  const done = bars.filter((bar) => !bar.current);
  const first = bars.findIndex((bar) => bar.total > 0);
  const since = first < 0 ? [] : done.filter((_, index) => index >= first);
  const counted = includeEmpty ? since : done.filter((bar) => bar.total > 0);
  // Sin ninguna semana completa con datos se usa la semana en curso para no dejar la media vacía.
  const pool = counted.length > 0 ? counted : bars.filter((bar) => bar.total > 0);
  if (pool.length === 0) return { average: 0, weeks: 0 };
  return { average: pool.reduce((sum, bar) => sum + bar.total, 0) / pool.length, weeks: pool.length };
}

export function weeklyVolume(data: WeeklyData, options: WeeklyOptions, today: string): WeeklyView {
  const thisMonday = mondayOf(today);
  const firstMonday = addDays(thisMonday, -7 * (Math.max(1, options.weeks) - 1));
  const bars = new Map<string, WeeklyBar>();
  for (let key = firstMonday; key <= thisMonday; key = addDays(key, 7)) {
    bars.set(key, { key, total: 0, byProduct: {}, current: key === thisMonday });
  }
  const names = new Map<string, WeeklyProduct>();
  for (const sale of data.sales) {
    if (options.client && sale.clientId !== options.client) continue;
    const bar = bars.get(mondayOf(sale.date));
    if (!bar) continue;
    const value = volumeOf(sale, options.unit);
    if (value <= 0) continue;
    bar.total += value;
    bar.byProduct[sale.productKey] = (bar.byProduct[sale.productKey] ?? 0) + value;
    const product = names.get(sale.productKey) ?? { key: sale.productKey, label: sale.product, total: 0 };
    product.total += value;
    names.set(sale.productKey, product);
  }
  const list = [...bars.values()].map((bar) => ({
    ...bar,
    total: round1(bar.total),
    byProduct: Object.fromEntries(Object.entries(bar.byProduct).map(([key, value]) => [key, round1(value)])),
  }));
  const { average, weeks } = averageOf(list, options.includeEmpty);
  return {
    bars: list,
    products: [...names.values()].sort((a, b) => b.total - a.total),
    average: round1(average),
    averageWeeks: weeks,
  };
}

export interface ClientWeekly {
  clientId: string;
  client: string;
  average: number;
  lastWeek: number;
  total: number;
  /** Variación de la última semana completa frente a la media (en %). */
  deltaPct: number | null;
}

/** Media semanal de cada cliente en el periodo, de mayor a menor. */
export function clientAverages(data: WeeklyData, options: Omit<WeeklyOptions, "client">, today: string): ClientWeekly[] {
  const names = new Map<string, string>();
  for (const sale of data.sales) if (sale.clientId) names.set(sale.clientId, sale.client);
  const lastMonday = addDays(mondayOf(today), -7);
  const rows: ClientWeekly[] = [];
  for (const [clientId, client] of names) {
    const view = weeklyVolume(data, { ...options, client: clientId }, today);
    const total = view.bars.reduce((sum, bar) => sum + bar.total, 0);
    if (total <= 0) continue;
    const last = view.bars.find((bar) => bar.key === lastMonday)?.total ?? 0;
    rows.push({
      clientId,
      client,
      average: view.average,
      lastWeek: last,
      total: round1(total),
      deltaPct: view.average > 0 ? ((last - view.average) / view.average) * 100 : null,
    });
  }
  return rows.sort((a, b) => b.average - a.average);
}
