import { describe, expect, it } from "vitest";
import { groupOrders, longDayLabel } from "../src/workspace/helpers";

const order = (id: string, dueDate: string | null, contactId: string, contactName: string) => ({ id, dueDate, contactId, contactName });

describe("pedidos agrupados por fecha de entrega y cliente", () => {
  it("la fecha más próxima primero, sin fecha al final, y a igual fecha por cliente", () => {
    const groups = groupOrders([
      order("a", "2026-12-05", "c2", "Cafetería Mar"),
      order("b", null, "c1", "Bar Royal"),
      order("c", "2026-12-04", "c3", "Zurriola"),
      order("d", "2026-12-04", "c1", "Bar Royal"),
      order("e", "2026-12-04", "c1", "Bar Royal"),
    ]);
    expect(groups.map((group) => group.date)).toEqual(["2026-12-04", "2026-12-05", null]);
    expect(groups[0]!.clients.map((client) => client.name)).toEqual(["Bar Royal", "Zurriola"]);
    expect(groups[0]!.clients[0]!.orders.map((item) => item.id)).toEqual(["d", "e"]);
  });

  it("ordena los nombres con acentos y mayúsculas de forma natural", () => {
    const [group] = groupOrders([order("1", "2026-12-04", "x", "árbol"), order("2", "2026-12-04", "y", "Bar"), order("3", "2026-12-04", "z", "Álamo")]);
    expect(group!.clients.map((client) => client.name)).toEqual(["Álamo", "árbol", "Bar"]);
  });

  it("escribe el día de la semana", () => {
    expect(longDayLabel("2026-12-04")).toBe("Viernes 4 dic");
    expect(longDayLabel("2026-12-06")).toBe("Domingo 6 dic");
  });
});
