import { describe, expect, it } from "vitest";
import { sameWeekIds, sumMoney, weekStart } from "../src/sales/convert-helpers";

describe("agrupar albaranes en una factura", () => {
  it("la semana va de lunes a domingo", () => {
    expect(weekStart("2026-12-01")).toBe("2026-11-30"); // martes
    expect(weekStart("2026-11-30")).toBe("2026-11-30"); // lunes
    expect(weekStart("2026-12-06")).toBe("2026-11-30"); // domingo
    expect(weekStart("2026-12-07")).toBe("2026-12-07"); // lunes siguiente
  });

  it("agrupa por semana aunque cruce de mes", () => {
    const notes = [
      { id: "a", issueDate: "2026-11-30" },
      { id: "b", issueDate: "2026-12-02" },
      { id: "c", issueDate: "2026-12-05" },
      { id: "d", issueDate: "2026-12-08" },
      { id: "e", issueDate: "2026-11-27" },
    ];
    expect(sameWeekIds("2026-12-02", notes)).toEqual(["a", "b", "c"]);
  });

  it("suma importes sin errores de coma flotante", () => {
    expect(sumMoney(["0.10", "0.20"])).toBe("0.30");
    expect(sumMoney(["34.50", "35.25", "12.05"])).toBe("81.80");
    expect(sumMoney([])).toBe("0.00");
  });
});
