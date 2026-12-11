import { describe, expect, it } from "vitest";
import {
  DEFAULT_STATE,
  costPerKg,
  normalizeState,
  priceForMargin,
  quote,
  roundCents,
  tripBreakdown,
  tripCost,
  transportPerKg,
  type CalcState,
} from "../src/calculator/cost-calc";

const state = (patch: Partial<CalcState> = {}): CalcState => ({ ...structuredClone(DEFAULT_STATE), ...patch });

describe("calculadora de costes", () => {
  it("suma patata con merma, bolsa y luz y agua con los valores del Excel", () => {
    // 0,52 / 0,85 + 0,1045 / 2,5 + 0,043
    expect(costPerKg(state())).toBeCloseTo(0.52 / 0.85 + 0.1045 / 2.5 + 0.043, 6);
  });

  it("ignora lo que está desmarcado y suma la caja de cartón al marcarla", () => {
    const without = costPerKg(state());
    const withBox = costPerKg(state({ enabled: { ...DEFAULT_STATE.enabled, caja: true } }));
    expect(withBox - without).toBeCloseTo(0.6 / (4 * 2.5), 6);
  });

  it("calcula el margen por kilo, por bolsa y lo que ganas a la semana y al mes", () => {
    const q = quote(state());
    expect(q.marginPerKg).toBeCloseTo(1.45 - q.costPerKg, 6);
    expect(q.marginPerBag).toBeCloseTo(q.marginPerKg * 2.5, 6);
    expect(q.profitWeek).toBeCloseTo(q.marginPerKg * 200, 6);
    expect(q.profitMonth).toBeCloseTo(q.profitWeek * (52 / 12), 6);
    expect(q.partner1Week + q.partner2Week).toBeCloseTo(q.profitWeek, 6);
  });

  it("reparte la ganancia según el porcentaje del socio 1", () => {
    const q = quote(state({ share1: 60 }));
    expect(q.partner1Week).toBeCloseTo(q.profitWeek * 0.6, 6);
    expect(q.partner2Week).toBeCloseTo(q.profitWeek * 0.4, 6);
  });

  it("el viaje con vehículo propio suma combustible, desgaste, peajes y tiempo, ida y vuelta", () => {
    const trip = { ...DEFAULT_STATE.trip, km: 100, consumption: 10, fuelPrice: 1.5, wear: 0.1, tolls: 8, hours: 2, hourValue: 10 };
    // 200 km * (0,10 L/km * 1,5 + 0,1) + 8 + 20
    expect(tripCost(trip)).toBeCloseTo(200 * (0.15 + 0.1) + 8 + 20, 6);
    const b = tripBreakdown(trip);
    expect(b.km).toBe(200);
    expect(b.liters).toBeCloseTo(20, 6);
    expect(b.total).toBeCloseTo(tripCost(trip), 6);
  });

  it("con transportista el viaje cuesta lo que cobra", () => {
    expect(tripCost({ ...DEFAULT_STATE.trip, carrier: true, carrierCost: 75 })).toBe(75);
  });

  it("el transporte desmarcado cuesta 0 y marcado reparte el viaje entre los kilos y los clientes", () => {
    expect(transportPerKg(state())).toBe(0);
    const trip = { ...DEFAULT_STATE.trip, carrier: true, carrierCost: 60, tripsPerWeek: 2, sharedWith: 2 };
    const withTrip = state({ kg: 200, trip, transportMode: "trip", enabled: { ...DEFAULT_STATE.enabled, transporte: true } });
    expect(transportPerKg(withTrip)).toBeCloseTo((60 * 2) / 2 / 200, 6);
    expect(transportPerKg({ ...withTrip, transportMode: "zone" })).toBe(0.05);
  });

  it("no divide por cero con 0 kg", () => {
    const empty = state({ kg: 0, transportMode: "trip", enabled: { ...DEFAULT_STATE.enabled, transporte: true } });
    expect(transportPerKg(empty)).toBe(0);
    expect(quote(empty).profitWeek).toBe(0);
  });

  it("las filas propias pueden ser por kilo, por bolsa o por semana", () => {
    const base = state({ kg: 100 });
    const kg = costPerKg({ ...base, custom: [{ id: "a", label: "x", on: true, amount: 0.02, unit: "kg" }] }) - costPerKg(base);
    const bag = costPerKg({ ...base, custom: [{ id: "a", label: "x", on: true, amount: 0.25, unit: "bag" }] }) - costPerKg(base);
    const week = costPerKg({ ...base, custom: [{ id: "a", label: "x", on: true, amount: 10, unit: "week" }] }) - costPerKg(base);
    expect(kg).toBeCloseTo(0.02, 6);
    expect(bag).toBeCloseTo(0.1, 6);
    expect(week).toBeCloseTo(0.1, 6);
    expect(costPerKg({ ...base, custom: [{ id: "a", label: "x", on: false, amount: 9, unit: "kg" }] })).toBeCloseTo(costPerKg(base), 6);
  });

  it("el precio para un margen es el coste más ese margen", () => {
    const s = state();
    expect(priceForMargin(s, 0.3)).toBeCloseTo(costPerKg(s) + 0.3, 6);
    expect(quote(s, priceForMargin(s, 0.3)).marginPerKg).toBeCloseTo(0.3, 6);
    expect(roundCents(1.4567)).toBe(1.46);
  });

  it("normalizeState recupera datos guardados incompletos o corruptos", () => {
    expect(normalizeState(null)).toEqual(DEFAULT_STATE);
    expect(normalizeState({ kg: -5, bagKg: 0, wastePct: 120 }).kg).toBe(DEFAULT_STATE.kg);
    expect(normalizeState({ bagKg: 0 }).bagKg).toBe(DEFAULT_STATE.bagKg);
    expect(normalizeState({ wastePct: 120 }).wastePct).toBe(DEFAULT_STATE.wastePct);
    const ok = normalizeState({ kg: 350, enabled: { caja: true }, trip: { km: 190, vehicle: "frigo" }, custom: [{ id: "z", label: "Etiqueta", on: true, amount: 0.01, unit: "bag" }] });
    expect(ok.kg).toBe(350);
    expect(ok.enabled.caja).toBe(true);
    expect(ok.enabled.patata).toBe(true);
    expect(ok.trip.km).toBe(190);
    expect(ok.trip.vehicle).toBe("frigo");
    expect(ok.custom).toHaveLength(1);
    expect(normalizeState({ qtyUnit: "bag" }).qtyUnit).toBe("bag");
    expect(normalizeState({ qtyUnit: "xx" }).qtyUnit).toBe("kg");
  });
});

describe("mano de obra y comparativa para el cliente", () => {
  it("la mano de obra propia solo cuenta si se marca", async () => {
    const { DEFAULT_STATE, costPerKg, builtinPerKg } = await import("../src/calculator/cost-calc");
    const base = costPerKg(DEFAULT_STATE);
    const withLabor = structuredClone(DEFAULT_STATE);
    withLabor.enabled.mano = true;
    withLabor.labor = { ...withLabor.labor, hourCost: 12, ourMinPerKg: 1.5 };
    expect(builtinPerKg(withLabor, "mano")).toBeCloseTo(0.3, 5);
    expect(costPerKg(withLabor)).toBeCloseTo(base + 0.3, 5);
  });

  it("calcula lo que le cuesta al cliente hacerlo en casa y lo que ahorra", async () => {
    const { DEFAULT_STATE, homeComparison } = await import("../src/calculator/cost-calc");
    const state = structuredClone(DEFAULT_STATE);
    state.labor = { hourCost: 12, ourMinPerKg: 1.5, homeMinPerKg: 6, homePurchasePerKg: 0.7, homeWastePct: 20 };
    state.price = 1.45;
    state.kg = 100;
    const home = homeComparison(state);
    expect(home.potato).toBeCloseTo(0.875, 5);
    expect(home.waste).toBeCloseTo(0.175, 5);
    expect(home.labor).toBeCloseTo(1.2, 5);
    expect(home.total).toBeCloseTo(2.075, 5);
    expect(home.savingPerKg).toBeCloseTo(0.625, 5);
    expect(home.savingPerBag).toBeCloseTo(0.625 * state.bagKg, 5);
    expect(home.savingWeek).toBeCloseTo(62.5, 5);
  });

  it("estados guardados antiguos se completan con valores de mano de obra", async () => {
    const { normalizeState, DEFAULT_STATE } = await import("../src/calculator/cost-calc");
    const old = { kg: 50, enabled: { patata: true } };
    const state = normalizeState(old);
    expect(state.enabled.mano).toBe(false);
    expect(state.labor).toEqual(DEFAULT_STATE.labor);
    expect(normalizeState({ labor: { homeWastePct: 150, hourCost: 15 } }).labor.homeWastePct).toBe(DEFAULT_STATE.labor.homeWastePct);
  });
});
