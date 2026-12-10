import { describe, expect, it } from "vitest";
import { defaultGranularity, deltaPct, monthlyFlow, periodRange, ranking, series, totalsFor, weekdayPattern, type ExploreData } from "./explore";

const data: ExploreData = {
  from: "2026-01-01",
  to: "2026-12-10",
  sales: [
    { date: "2026-12-07", clientId: "a", client: "Bar A", productKey: "p1", product: "Patata 2,5kg", unit: "kg", qty: 10, base: 15, cost: 0.7 },
    { date: "2026-12-08", clientId: "b", client: "Bar B", productKey: "p1", product: "Patata 2,5kg", unit: "kg", qty: 20, base: 30, cost: 0.7 },
    { date: "2026-12-08", clientId: "b", client: "Bar B", productKey: "p2", product: "Cebolla", unit: "kg", qty: 5, base: 10, cost: null },
    { date: "2026-11-30", clientId: "a", client: "Bar A", productKey: "p1", product: "Patata 2,5kg", unit: "kg", qty: 4, base: 6, cost: 0.7 },
  ],
  orders: [{ date: "2026-12-08", clientId: "b", client: "Bar B", orders: 2 }],
  purchases: [{ date: "2026-12-02", supplier: "GAYCA", base: 40 }],
};
const all = { period: "week" as const, client: "", product: "" };

describe("explore", () => {
  it("calcula el rango y el periodo anterior", () => {
    const { range, previous } = periodRange("week", "2026-12-10", "2026-01-01");
    expect(range).toEqual({ from: "2026-12-07", to: "2026-12-10" });
    expect(previous).toEqual({ from: "2026-11-30", to: "2026-12-03" });
    expect(periodRange("all", "2026-12-10", "2026-01-01").previous).toBeNull();
    expect(periodRange("lastMonth", "2026-12-10", "2026-01-01").range).toEqual({ from: "2026-11-01", to: "2026-11-30" });
  });
  it("totales con filtros y margen solo con coste conocido", () => {
    const { range } = periodRange("week", "2026-12-10", "2026-01-01");
    const t = totalsFor(data, all, range);
    expect(t.sales).toBe(55);
    expect(t.kg).toBe(35);
    expect(t.orders).toBe(2);
    expect(t.margin).toBeCloseTo(45 - 30 * 0.7, 5);
    expect(totalsFor(data, { ...all, client: "a" }, range).sales).toBe(15);
    expect(totalsFor(data, { ...all, product: "p1" }, range).orders).toBe(0);
  });
  it("serie continua con ceros y ranking", () => {
    const { range } = periodRange("week", "2026-12-10", "2026-01-01");
    const s = series(data, all, range, "day");
    expect(s.map((x) => x.key)).toEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"]);
    expect(s[2].totals.sales).toBe(0);
    expect(ranking(data, all, range, "client", "sales", 5).map((x) => x.label)).toEqual(["Bar B", "Bar A"]);
    expect(ranking(data, all, range, "client", "orders", 5).map((x) => x.label)).toEqual(["Bar B"]);
  });
  it("patrón semanal, flujo mensual, deltas y granularidad", () => {
    const { range } = periodRange("week", "2026-12-10", "2026-01-01");
    expect(weekdayPattern(data, all, range, "sales")[1]).toBe(40);
    expect(monthlyFlow(data).find((m) => m.key === "2026-12-01")).toMatchObject({ sales: 55, purchases: 40, balance: 15 });
    expect(deltaPct(110, 100)).toBeCloseTo(10);
    expect(deltaPct(5, 0)).toBeNull();
    expect(defaultGranularity({ from: "2026-12-01", to: "2026-12-10" })).toBe("day");
    expect(defaultGranularity({ from: "2026-01-01", to: "2026-12-10" })).toBe("month");
  });
});
