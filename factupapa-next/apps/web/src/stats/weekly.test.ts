import { describe, expect, it } from "vitest";
import { clientAverages, kgPerBag, volumeOf, weeklyVolume, type WeeklyData, type WeeklySale } from "./weekly";

const sale = (over: Partial<WeeklySale>): WeeklySale => ({
  date: "2026-12-01", clientId: "a", client: "Cabaresca", productKey: "baston", product: "Agria bastón 2,5 kg", unit: "kg", qty: 125, ...over,
});
const data = (sales: WeeklySale[]): WeeklyData => ({ to: "2026-12-17", sales });
// Hoy: jueves 17-dic-2026. Lunes de la semana en curso: 14-dic. Semana anterior: 7-dic. Antes: 30-nov, 23-nov.
const today = "2026-12-17";

describe("consumo semanal", () => {
  it("calcula los kilos por bolsa: catálogo, nombre o 2,5 por defecto", () => {
    expect(kgPerBag({ perBag: 5, product: "Patata" })).toBe(5);
    expect(kgPerBag({ perBag: null, product: "Agria 10 kg" })).toBe(10);
    expect(kgPerBag({ perBag: null, product: "Bravas" })).toBe(2.5);
  });

  it("convierte kilos a bolsas y no cuenta lo que no se vende al peso", () => {
    expect(volumeOf(sale({ qty: 125 }), "bags")).toBe(50);
    expect(volumeOf(sale({ qty: 125 }), "kg")).toBe(125);
    expect(volumeOf(sale({ unit: "unit" }), "bags")).toBe(0);
    expect(volumeOf(sale({ qty: null }), "bags")).toBe(0);
  });

  it("agrupa por semana y producto, y hace la media de semanas completas con pedido", () => {
    const view = weeklyVolume(
      data([
        sale({ date: "2026-12-01", qty: 125 }), // sem 30-nov: 50 bolsas bastón
        sale({ date: "2026-12-02", productKey: "bravas", product: "Bravas", qty: 25 }), // +10 bolsas bravas
        sale({ date: "2026-12-08", qty: 150 }), // sem 7-dic: 60 bolsas
        sale({ date: "2026-12-15", qty: 500 }), // semana en curso: no entra en la media
      ]),
      { client: "a", unit: "bags", weeks: 4, includeEmpty: false },
      today,
    );
    expect(view.bars.map((bar) => bar.key)).toEqual(["2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"]);
    expect(view.bars.map((bar) => bar.total)).toEqual([0, 60, 60, 200]);
    expect(view.bars[1].byProduct).toEqual({ baston: 50, bravas: 10 });
    expect(view.bars[3].current).toBe(true);
    expect(view.average).toBe(60);
    expect(view.averageWeeks).toBe(2);
  });

  it("la media cuenta desde la primera semana con pedido, incluidas las vacías de en medio", () => {
    const rows = [sale({ date: "2026-12-01", qty: 125 }), sale({ date: "2026-12-15", qty: 100 })];
    // semanas: 23-nov (0, antes de empezar), 30-nov (50), 7-dic (0 vacía), 14-dic (en curso, no cuenta)
    const view = weeklyVolume(data(rows), { client: "", unit: "bags", weeks: 4, includeEmpty: true }, today);
    expect(view.average).toBe(25);
    expect(view.averageWeeks).toBe(2);
    expect(weeklyVolume(data(rows), { client: "", unit: "bags", weeks: 4, includeEmpty: false }, today).average).toBe(50);
  });

  it("filtra por cliente y permite kilos", () => {
    const rows = [sale({ date: "2026-12-01", qty: 100 }), sale({ date: "2026-12-01", clientId: "b", client: "Bar B", qty: 40 })];
    expect(weeklyVolume(data(rows), { client: "b", unit: "kg", weeks: 3, includeEmpty: false }, today).bars[0].total).toBe(40);
    expect(weeklyVolume(data(rows), { client: "", unit: "kg", weeks: 3, includeEmpty: false }, today).bars[0].total).toBe(140);
  });

  it("resume la media por cliente", () => {
    const rows = [sale({ date: "2026-12-01", qty: 125 }), sale({ date: "2026-12-08", qty: 175 }), sale({ date: "2026-12-08", clientId: "b", client: "Bar B", qty: 25 })];
    const list = clientAverages(data(rows), { unit: "bags", weeks: 4, includeEmpty: false }, today);
    expect(list.map((row) => [row.client, row.average, row.lastWeek])).toEqual([["Cabaresca", 60, 70], ["Bar B", 10, 10]]);
    expect(list[0].deltaPct).toBeCloseTo(16.7, 0);
  });
});
