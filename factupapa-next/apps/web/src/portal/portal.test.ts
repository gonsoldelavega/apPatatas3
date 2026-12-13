import { describe, expect, it } from "vitest";
import { estimate, euro, everyWeekday, isoWeekday, quantityText, type PortalProduct } from "./portalApi";

const patata: PortalProduct = { productId: "a", name: "Patata", orderUnit: "bolsa", unitLabel: "bolsa de 2,5 kg", price: "3.625", pricePerKg: "1.45", kgPerUnit: 2.5, priceOnRequest: false, unavailable: false, imageVersion: null, leadDays: 1, taxRate: "4" };
const zanahoria: PortalProduct = { productId: "z", name: "Zanahoria", orderUnit: "kg", unitLabel: "kg", price: null, pricePerKg: null, kgPerUnit: 1, priceOnRequest: true, unavailable: false, imageVersion: null, leadDays: 1, taxRate: "4" };
const ajo: PortalProduct = { ...patata, productId: "j", name: "Ajo pelado", leadDays: 2 };

describe("estimate", () => {
  it("calcula subtotal, IVA y total como el servidor (por línea, redondeando)", () => {
    const result = estimate([patata], { a: 10 });
    expect(result.subtotal).toBe(36.25);
    expect(result.tax).toBe(1.45);
    expect(result.total).toBe(37.7);
  });
  it("ignora cantidades vacías o negativas", () => {
    expect(estimate([patata], { a: 0 }).lines).toHaveLength(0);
    expect(estimate([patata], { a: -2 }).total).toBe(0);
  });
  it("la verdura a consultar no suma y se marca; la antelación es la mayor del pedido", () => {
    const result = estimate([patata, zanahoria, ajo], { a: 10, z: 5, j: 1 });
    expect(result.lines.find((line) => line.product.productId === "z")?.onRequest).toBe(true);
    expect(result.hasOnRequest).toBe(true);
    expect(result.lead).toBe(2);
    expect(estimate([patata], { a: 1 }).lead).toBe(1);
    expect(result.subtotal).toBe(36.25 + 3.63);
  });
  it("un producto agotado no entra en el cálculo aunque tenga cantidad", () => {
    expect(estimate([{ ...patata, unavailable: true }], { a: 10 }).lines).toHaveLength(0);
  });
  it("plural del día", () => {
    expect(everyWeekday(1)).toBe("los lunes");
    expect(everyWeekday(3)).toBe("los miércoles");
    expect(everyWeekday(6)).toBe("los sábados");
  });
  it("día de la semana ISO", () => {
    expect(isoWeekday("2026-12-14")).toBe(1);
    expect(isoWeekday("2026-12-20")).toBe(7);
  });
  it("textos de cantidad", () => {
    expect(quantityText(4, "bolsa", 2.5)).toBe("4 bolsas (10 kg)");
    expect(quantityText(1, "bolsa", 2.5)).toBe("1 bolsa (2,5 kg)");
    expect(quantityText(12.5, "kg", 1)).toBe("12,5 kg");
  });
  it("formatea euros con coma", () => {
    expect(euro(37.7)).toBe("37,70 €");
  });
});
