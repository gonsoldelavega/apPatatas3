import { describe, expect, it } from "vitest";
import { estimate, euro, type PortalProduct } from "./portalApi";

const patata: PortalProduct = { productId: "a", name: "Patata", orderUnit: "bolsa", unitLabel: "bolsa de 2,5 kg", price: "3.625", taxRate: "4" };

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
  it("formatea euros con coma", () => {
    expect(euro(37.7)).toBe("37,70 €");
  });
});
