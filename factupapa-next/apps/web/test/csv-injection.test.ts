import { describe, expect, it } from "vitest";
import { safeCsvCell } from "../src/utils/csv";

describe("exportación CSV: inyección de fórmulas", () => {
  it.each(["=1+1", "+cmd", "-2+3", "@SUMA(A1)", "\t=1+1", "\r=1+1"])(
    "neutraliza %j al empezar por un carácter de fórmula",
    (value) => {
      const cell = safeCsvCell(value);
      const visible = cell.startsWith('"') ? cell.slice(1) : cell;
      expect(visible.startsWith("'")).toBe(true);
    },
  );
  it("no toca texto normal", () => {
    expect(safeCsvCell("Bar Pepe")).toBe("Bar Pepe");
  });
});
