/** Lógica pura del explorador de estadísticas: periodos, filtros y agrupaciones en el navegador. */
export interface ExploreSale {
  date: string;
  clientId: string | null;
  client: string;
  productKey: string;
  product: string;
  unit: string | null;
  qty: number | null;
  base: number;
  cost: number | null;
}
export interface ExploreOrder {
  date: string;
  clientId: string | null;
  client: string;
  orders: number;
}
export interface ExplorePurchase {
  date: string;
  supplier: string;
  base: number;
}
export interface ExploreData {
  from: string;
  to: string;
  sales: ExploreSale[];
  orders: ExploreOrder[];
  purchases: ExplorePurchase[];
}

export type PeriodId = "week" | "d30" | "month" | "lastMonth" | "quarter" | "year" | "all";
export type Granularity = "day" | "week" | "month";
export type ExploreMetric = "sales" | "kg" | "orders" | "margin";
export interface Filters {
  period: PeriodId;
  client: string;
  product: string;
}

export const PERIODS: Array<{ id: PeriodId; label: string }> = [
  { id: "week", label: "Esta semana" },
  { id: "d30", label: "30 días" },
  { id: "month", label: "Este mes" },
  { id: "lastMonth", label: "Mes pasado" },
  { id: "quarter", label: "Trimestre" },
  { id: "year", label: "Este año" },
  { id: "all", label: "Todo" },
];

const DAY = 86_400_000;
const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => fromMs(toMs(d) + n * DAY);
export const daysBetween = (a: string, b: string) => Math.round((toMs(b) - toMs(a)) / DAY);
export const mondayOf = (d: string) => addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));
const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
function addMonths(d: string, n: number) {
  const dt = new Date(`${monthStart(d)}T00:00:00Z`);
  dt.setUTCMonth(dt.getUTCMonth() + n);
  return dt.toISOString().slice(0, 10);
}

export interface Range {
  from: string;
  to: string;
}

/** Rango del periodo elegido y rango anterior equivalente (misma duración, justo antes). */
export function periodRange(period: PeriodId, today: string, dataFrom: string): { range: Range; previous: Range | null } {
  let range: Range;
  switch (period) {
    case "week":
      range = { from: mondayOf(today), to: today };
      break;
    case "d30":
      range = { from: addDays(today, -29), to: today };
      break;
    case "month":
      range = { from: monthStart(today), to: today };
      break;
    case "lastMonth": {
      const start = addMonths(today, -1);
      range = { from: start, to: addDays(monthStart(today), -1) };
      break;
    }
    case "quarter": {
      const m = Number(today.slice(5, 7)) - 1;
      range = { from: `${today.slice(0, 4)}-${String(m - (m % 3) + 1).padStart(2, "0")}-01`, to: today };
      break;
    }
    case "year":
      range = { from: `${today.slice(0, 4)}-01-01`, to: today };
      break;
    default:
      range = { from: dataFrom, to: today };
  }
  if (period === "all") return { range, previous: null };
  const len = daysBetween(range.from, range.to) + 1;
  let previous: Range = { from: addDays(range.from, -len), to: addDays(range.from, -1) };
  if (period === "week") previous = { from: addDays(range.from, -7), to: addDays(range.to, -7) };
  if (period === "lastMonth") previous = { from: addMonths(range.from, -1), to: addDays(range.from, -1) };
  if (period === "month") previous = { from: addMonths(range.from, -1), to: addDays(addMonths(range.from, -1), daysBetween(range.from, range.to)) };
  if (previous.from < dataFrom) return { range, previous: null };
  return { range, previous };
}

export function defaultGranularity(range: Range): Granularity {
  const len = daysBetween(range.from, range.to) + 1;
  return len <= 31 ? "day" : len <= 120 ? "week" : "month";
}

const inRange = (d: string, r: Range) => d >= r.from && d <= r.to;

export interface Totals {
  sales: number;
  kg: number;
  orders: number;
  margin: number;
  marginBase: number;
}
export const emptyTotals = (): Totals => ({ sales: 0, kg: 0, orders: 0, margin: 0, marginBase: 0 });

function addSale(t: Totals, s: ExploreSale) {
  t.sales += s.base;
  if (s.unit === "kg" && s.qty != null) t.kg += s.qty;
  if (s.cost != null && s.qty != null) {
    t.margin += s.base - s.cost * s.qty;
    t.marginBase += s.base;
  }
}

export function filterSales(data: ExploreData, f: Pick<Filters, "client" | "product">, r: Range) {
  return data.sales.filter((s) => inRange(s.date, r) && (!f.client || s.clientId === f.client) && (!f.product || s.productKey === f.product));
}
export function filterOrders(data: ExploreData, f: Pick<Filters, "client">, r: Range) {
  return data.orders.filter((o) => inRange(o.date, r) && (!f.client || o.clientId === f.client));
}

export function totalsFor(data: ExploreData, f: Filters, r: Range): Totals {
  const t = emptyTotals();
  for (const s of filterSales(data, f, r)) addSale(t, s);
  // Los pedidos no tienen producto: solo cuentan sin filtro de producto.
  if (!f.product) for (const o of filterOrders(data, f, r)) t.orders += o.orders;
  return t;
}

export function metricOf(t: Totals, m: ExploreMetric): number {
  return m === "sales" ? t.sales : m === "kg" ? t.kg : m === "orders" ? t.orders : t.margin;
}

export function bucketKey(date: string, g: Granularity): string {
  return g === "day" ? date : g === "week" ? mondayOf(date) : monthStart(date);
}

function nextBucket(key: string, g: Granularity) {
  return g === "day" ? addDays(key, 1) : g === "week" ? addDays(key, 7) : addMonths(key, 1);
}

/** Serie continua (con ceros) del periodo, agrupada por día, semana o mes. */
export function series(data: ExploreData, f: Filters, r: Range, g: Granularity): Array<{ key: string; totals: Totals }> {
  const map = new Map<string, Totals>();
  for (let k = bucketKey(r.from, g); k <= r.to; k = nextBucket(k, g)) map.set(k, emptyTotals());
  for (const s of filterSales(data, f, r)) addSale(map.get(bucketKey(s.date, g)) ?? emptyTotals(), s);
  if (!f.product) for (const o of filterOrders(data, f, r)) {
    const t = map.get(bucketKey(o.date, g));
    if (t) t.orders += o.orders;
  }
  return [...map.entries()].map(([key, totals]) => ({ key, totals }));
}

export interface Ranked {
  key: string;
  label: string;
  value: number;
  pct: number | null;
}

/** Ranking por cliente o producto según la métrica (los pedidos solo se cuentan por cliente). */
export function ranking(data: ExploreData, f: Filters, r: Range, by: "client" | "product", m: ExploreMetric, limit: number): Ranked[] {
  const groups = new Map<string, { label: string; t: Totals }>();
  for (const s of filterSales(data, f, r)) {
    const key = by === "client" ? (s.clientId ?? "none") : s.productKey;
    const g = groups.get(key) ?? { label: by === "client" ? s.client : s.product, t: emptyTotals() };
    addSale(g.t, s);
    groups.set(key, g);
  }
  if (by === "client" && m === "orders" && !f.product)
    for (const o of filterOrders(data, f, r)) {
      const key = o.clientId ?? "none";
      const g = groups.get(key) ?? { label: o.client, t: emptyTotals() };
      g.t.orders += o.orders;
      groups.set(key, g);
    }
  return [...groups.entries()]
    .map(([key, g]) => ({ key, label: g.label, value: metricOf(g.t, m), pct: g.t.marginBase > 0 ? (g.t.margin / g.t.marginBase) * 100 : null }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
}

/** Patrón por día de la semana (lunes=0): media por semana del periodo. */
export function weekdayPattern(data: ExploreData, f: Filters, r: Range, m: ExploreMetric): number[] {
  const sums = Array<number>(7).fill(0);
  const dayCounts = Array<number>(7).fill(0);
  for (let d = r.from; d <= r.to; d = addDays(d, 1)) dayCounts[(new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7]++;
  const per = new Map<string, Totals>();
  for (const s of filterSales(data, f, r)) addSale(per.get(s.date) ?? per.set(s.date, emptyTotals()).get(s.date)!, s);
  if (!f.product) for (const o of filterOrders(data, f, r)) (per.get(o.date) ?? per.set(o.date, emptyTotals()).get(o.date)!).orders += o.orders;
  for (const [d, t] of per) sums[(new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7] += metricOf(t, m);
  return sums.map((v, i) => (dayCounts[i] > 0 ? v / dayCounts[i] : 0));
}

/** Ventas frente a compras por mes (las compras no se pueden filtrar por cliente ni producto). */
export function monthlyFlow(data: ExploreData): Array<{ key: string; sales: number; purchases: number; balance: number }> {
  const map = new Map<string, { sales: number; purchases: number }>();
  const get = (k: string) => map.get(k) ?? map.set(k, { sales: 0, purchases: 0 }).get(k)!;
  for (const s of data.sales) get(monthStart(s.date)).sales += s.base;
  for (const p of data.purchases) get(monthStart(p.date)).purchases += p.base;
  return [...map.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, v]) => ({ key, ...v, balance: v.sales - v.purchases }));
}

export function purchasesBySupplier(data: ExploreData, r: Range, limit: number): Ranked[] {
  const map = new Map<string, number>();
  for (const p of data.purchases) if (inRange(p.date, r)) map.set(p.supplier, (map.get(p.supplier) ?? 0) + p.base);
  return [...map.entries()]
    .map(([label, value]) => ({ key: label, label, value, pct: null }))
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
}

/** Porcentaje de cambio, o null si no hay base de comparación. */
export function deltaPct(now: number, before: number): number | null {
  return before > 0 ? ((now - before) / before) * 100 : null;
}

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export function bucketLabel(key: string, g: Granularity): string {
  const [y, m, d] = key.split("-");
  if (g === "month") return `${MONTHS[Number(m) - 1]} ${y.slice(2)}`;
  return `${Number(d)} ${MONTHS[Number(m) - 1]}`;
}
