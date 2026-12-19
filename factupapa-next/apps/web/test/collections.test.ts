import { describe, expect, it } from "vitest";
import type { Invoice } from "../src/api/types";
import { groupOverdueByClient } from "../src/utils/collections";

const invoice = (id: string, contactId: string, name: string, balanceDue: string, dueDate: string | null, total = balanceDue) =>
  ({ id, contactId, contactLegalName: name, balanceDue, total, dueDate, series: "FAC_2026", number: 1 }) as unknown as Invoice;

describe("cobros vencidos por cliente", () => {
  it("agrupa por cliente, suma lo pendiente y ordena por importe", () => {
    const groups = groupOverdueByClient(
      [
        invoice("1", "a", "Bar A", "100.00", "2026-12-01"),
        invoice("2", "b", "Bar B", "500.00", "2026-12-10"),
        invoice("3", "a", "Bar A", "50.25", "2026-11-20"),
      ],
      "2026-12-19",
    );
    expect(groups.map((group) => group.name)).toEqual(["Bar B", "Bar A"]);
    expect(groups[1]!.total).toBe(150.25);
    expect(groups[1]!.oldestDueDate).toBe("2026-11-20");
    expect(groups[1]!.daysLate).toBe(29);
    expect(groups[1]!.invoices.map((item) => item.id)).toEqual(["3", "1"]);
  });
  it("ignora facturas sin saldo o sin vencimiento", () => {
    expect(
      groupOverdueByClient(
        [invoice("1", "a", "Bar A", "0.00", "2026-12-01"), invoice("2", "a", "Bar A", "10.00", null)],
        "2026-12-19",
      ),
    ).toEqual([]);
  });
  it("usa el total si no hay saldo calculado", () => {
    const item = { ...invoice("1", "a", "Bar A", "", "2026-12-18"), balanceDue: undefined, total: "80.00" } as unknown as Invoice;
    expect(groupOverdueByClient([item], "2026-12-19")[0]!.total).toBe(80);
  });
});
