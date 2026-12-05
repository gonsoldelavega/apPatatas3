import { describe, expect, it } from "vitest";
import { changeText, compare, cumulative, metricValue, reachedPct, shortDay, sumUpTo, todayLabel, type DayTotals } from "../src/stats/stats-helpers";

const day = (patch: Partial<DayTotals>): DayTotals => ({ date: "2026-12-07", orders: 0, ordersKg: 0, ordersBags: 0, salesKg: 0, salesBase: 0, margin: 0, marginBase: 0, ...patch });

describe("estadísticas en directo", () => {
  it("suma hasta el mismo día de la semana y acumula día a día", () => {
    const week = [10, 20, 30, 40, 50, 60, 70].map((value) => day({ salesBase: value }));
    expect(sumUpTo(week, 2, (item) => item.salesBase)).toBe(60); // lunes a miércoles
    expect(sumUpTo(week, 6, (item) => item.salesBase)).toBe(280);
    expect(sumUpTo(week, -1, (item) => item.salesBase)).toBe(0);
    expect(cumulative([1, 2, 3])).toEqual([1, 3, 6]);
    expect(metricValue(day({ orders: 3, salesKg: 12, salesBase: 99, margin: 40 }), "kg")).toBe(12);
    expect(metricValue(day({ margin: 40 }), "margin")).toBe(40);
  });

  it("compara con la semana pasada a la misma altura", () => {
    expect(compare(120, 100)).toMatchObject({ trend: "up", diff: 20 });
    expect(compare(120, 100).pct).toBeCloseTo(20);
    expect(compare(80, 100).trend).toBe("down");
    expect(compare(101, 100).trend).toBe("flat");
    expect(compare(5, 0).trend).toBe("new");
    expect(compare(0, 0).trend).toBe("flat");
  });

  it("escribe la variación en claro", () => {
    expect(changeText(compare(120, 100))).toBe("+20 %");
    expect(changeText(compare(75, 100))).toBe("−25 %");
    expect(changeText(compare(100, 100))).toBe("igual");
    expect(changeText(compare(3, 0))).toBe("nuevo");
  });

  it("dice qué parte de la semana pasada entera llevamos", () => {
    expect(reachedPct(60, 200)).toBe(30);
    expect(reachedPct(60, 0)).toBeNull();
  });

  it("escribe el día de hoy", () => {
    expect(shortDay("2026-12-09")).toBe("9 dic");
    expect(todayLabel("2026-12-09", 2)).toBe("miércoles 9 dic");
  });
});
