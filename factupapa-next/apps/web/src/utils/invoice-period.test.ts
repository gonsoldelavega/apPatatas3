import { describe, expect, it } from "vitest";
import { addCalendarDays, fortnightFor, inferPeriodKind, periodFor, periodKindForContact } from "./invoice-period";

describe("fortnightFor", () => {
  it("calcula la primera quincena", () => {
    expect(fortnightFor("2026-07-10")).toEqual({
      start: "2026-07-01",
      end: "2026-07-15",
    });
  });

  it("calcula la segunda quincena y respeta febrero bisiesto", () => {
    expect(fortnightFor("2028-02-16")).toEqual({
      start: "2028-02-16",
      end: "2028-02-29",
    });
  });
});

describe("addCalendarDays", () => {
  it("suma días naturales sin depender del huso horario", () => {
    expect(addCalendarDays("2026-07-19", 3)).toBe("2026-07-22");
    expect(addCalendarDays("2028-02-28", 2)).toBe("2028-03-01");
  });
});

describe("tipos de factura", () => {
  it("calcula el periodo de cada tipo a partir de la fecha de emisión", () => {
    expect(periodFor("single", "2026-12-02")).toEqual({ start: "", end: "" });
    expect(periodFor("weekly", "2026-12-02")).toEqual({ start: "2026-11-30", end: "2026-12-06" });
    expect(periodFor("weekly", "2026-12-06")).toEqual({ start: "2026-11-30", end: "2026-12-06" });
    expect(periodFor("fortnightly", "2026-12-02")).toEqual({ start: "2026-12-01", end: "2026-12-15" });
    expect(periodFor("monthly", "2028-02-10")).toEqual({ start: "2028-02-01", end: "2028-02-29" });
  });

  it("traduce el periodo habitual del cliente y deduce el tipo de un grupo de albaranes", () => {
    expect(periodKindForContact("manual")).toBe("single");
    expect(periodKindForContact("weekly")).toBe("weekly");
    expect(periodKindForContact(undefined)).toBe("single");
    expect(inferPeriodKind("2026-12-02", "2026-12-02", 1)).toBe("single");
    expect(inferPeriodKind("2026-11-25", "2026-12-02", 3)).toBe("weekly");
    expect(inferPeriodKind("2026-12-01", "2026-12-15", 4)).toBe("fortnightly");
    expect(inferPeriodKind("2026-12-01", "2026-12-31", 9)).toBe("monthly");
  });
});
