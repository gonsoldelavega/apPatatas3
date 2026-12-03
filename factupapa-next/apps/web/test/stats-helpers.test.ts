import { describe, expect, it } from "vitest";
import { changeText, compare, shortDay, splitWeeks, weekLabel } from "../src/stats/stats-helpers";

describe("estadísticas semanales", () => {
  it("reparte las semanas: la actual, la última completa y hasta 4 anteriores", () => {
    const weeks = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(splitWeeks(weeks)).toEqual({ current: 8, last: 7, previous: [3, 4, 5, 6] });
    expect(splitWeeks([1, 2, 3])).toEqual({ current: 3, last: 2, previous: [1] });
    expect(splitWeeks([1, 2])).toEqual({ current: 2, last: 1, previous: [] });
    expect(splitWeeks([])).toEqual({ current: undefined, last: undefined, previous: [] });
  });

  it("compara con la media de las semanas anteriores", () => {
    expect(compare(120, [100, 100, 100, 100])).toMatchObject({ trend: "up", average: 100 });
    expect(compare(120, [100, 100, 100, 100]).pct).toBeCloseTo(20);
    expect(compare(80, [100, 100]).trend).toBe("down");
    expect(compare(101, [100, 100]).trend).toBe("flat");
    expect(compare(5, [0, 0]).trend).toBe("new");
    expect(compare(0, [0, 0]).trend).toBe("flat");
    expect(compare(10, []).trend).toBe("none");
  });

  it("escribe la variación en claro", () => {
    expect(changeText(compare(120, [100]))).toBe("+20 % sobre la media");
    expect(changeText(compare(75, [100]))).toBe("−25 % sobre la media");
    expect(changeText(compare(100, [100]))).toBe("igual que de costumbre");
    expect(changeText(compare(3, [0]))).toBe("nuevo esta semana");
    expect(changeText(compare(3, []))).toBe("sin datos para comparar");
  });

  it("etiqueta las semanas de lunes a domingo", () => {
    expect(shortDay("2026-11-30")).toBe("30 nov");
    expect(weekLabel("2026-11-30")).toBe("30 nov – 6 dic");
  });
});
