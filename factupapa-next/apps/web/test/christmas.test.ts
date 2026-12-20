import { describe, expect, it } from "vitest";
import { isChristmasSeason } from "../src/seasonal/christmas";

describe("temporada navideña", () => {
  it("empieza el 1 de diciembre y termina el 6 de enero", () => {
    expect(isChristmasSeason(new Date(2026, 10, 30))).toBe(false);
    expect(isChristmasSeason(new Date(2026, 11, 1))).toBe(true);
    expect(isChristmasSeason(new Date(2026, 11, 25))).toBe(true);
    expect(isChristmasSeason(new Date(2027, 0, 6))).toBe(true);
    expect(isChristmasSeason(new Date(2027, 0, 7))).toBe(false);
    expect(isChristmasSeason(new Date(2027, 5, 15))).toBe(false);
  });
});
